import { getRuntimeConfig } from '@/appconfig/runtime';
import {
  EulerAccountPortfolio,
  EulerChain,
  EulerEarnVault,
  EulerEarnVaultLabel,
  EulerEarnTotals,
  EulerEntities,
  EulerIntrinsicApy,
  EulerPrice,
  EulerProducts,
  EulerProductVaultOverride,
  EulerTokenList,
  EulerVaultRewards,
  EulerVaultsResponse,
  V3EntityLabel,
  V3ProductLabel,
  V3VaultDetail,
  V3VaultLabel,
  V3VaultListItem
} from 'types/euler';

// Fetchers reproducing the data sources of the Euler app:
// - v3.euler.finance — the official public API (CORS-open) for vault data, APYs, prices and,
//   since the euler-labels repository/CDN were retired, the curation labels too (/v3/labels/*);
//   called directly from the browser (v3BaseUrl in runtime config).
// - app.euler.finance internal endpoints — used only for chain/token metadata through
//   the same-origin dev proxy (baseUrl = /euler-api).

function apiBase(): string {
  return getRuntimeConfig().eulerApi.baseUrl;
}

function v3Base(): string {
  return getRuntimeConfig().eulerApi.v3BaseUrl;
}

async function requestJson<T>(url: string, init?: RequestInit, missingValue?: T): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    // A configured chain the labels service does not know (404 CHAIN_NOT_SUPPORTED) is valid and
    // simply has no curated products yet; genuine server/network failures still propagate.
    if (missingValue !== undefined && res.status === 404) return missingValue;
    throw new Error(`Euler API ${url.replace(apiBase(), '').replace(v3Base(), '')} failed: ${res.status} ${res.statusText}`);
  }
  return res.json() as Promise<T>;
}

const getJson = <T>(path: string) => requestJson<T>(`${apiBase()}${path}`, { headers: { Accept: 'application/json' } });
const getV3Json = <T>(path: string, missingValue?: T) =>
  requestJson<T>(`${v3Base()}${path}`, { headers: { Accept: 'application/json' } }, missingValue);
const postV3Json = <T>(path: string, body: unknown) =>
  requestJson<T>(`${v3Base()}${path}`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

// GET /api/internal/euler-chains
export const fetchEulerChains = () => getJson<EulerChain[]>('/internal/euler-chains');

// GET /api/internal/token-list?chainId=N
export const fetchTokenList = (chainId: number) => getJson<EulerTokenList>(`/internal/token-list?chainId=${chainId}`);

// ---- Curation labels: https://v3.euler.finance/v3/labels/* -----------------------------------
// The euler-labels GitHub repository and its CDN (labels.euler.finance) were retired in late 2026;
// the same curation now lives in the v3 API. Products no longer embed their vault list: the
// vault → product link is the `productId` of each /v3/labels/vaults row, so the fetchers below
// rebuild the product-keyed shape the pages were written against.

interface V3LabelPage<T> {
  data: T[];
  meta: { total: number; offset: number; limit: number };
}

const LABELS_PAGE_SIZE = 100; // the endpoint cap; larger values are clamped

// Walks every page of a /v3/labels/* list (the limit is capped at 100 rows per call).
// `path` must already carry its query string (or end with `?`).
async function fetchAllLabelRows<T>(path: string): Promise<T[]> {
  const rows: T[] = [];
  const separator = path.endsWith('?') ? '' : '&';
  for (let offset = 0; ; offset += LABELS_PAGE_SIZE) {
    const page = await getV3Json<V3LabelPage<T> | null>(`${path}${separator}limit=${LABELS_PAGE_SIZE}&offset=${offset}`, null);
    if (!page) return rows; // chain not supported by the labels service — no curation yet
    rows.push(...page.data);
    if (page.data.length === 0 || rows.length >= page.meta.total) return rows;
  }
}

// Several pages (and several react-query keys) need the same label rows at once — Lend, Borrow
// and Explore all derive from the vault rows, Earn too, and entities are chain-agnostic. Share one
// in-flight/recent fetch per key so a cold load does not repeat the paged walk per consumer.
const LABELS_MEMO_TTL_MS = 60_000; // matches the react-query staleTime
const labelsMemo = new Map<string, { ts: number; promise: Promise<unknown> }>();

function memoizeLabels<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = labelsMemo.get(key);
  if (hit && Date.now() - hit.ts < LABELS_MEMO_TTL_MS) return hit.promise as Promise<T>;
  const promise = load();
  labelsMemo.set(key, { ts: Date.now(), promise });
  promise.catch(() => {
    if (labelsMemo.get(key)?.promise === promise) labelsMemo.delete(key);
  });
  return promise;
}

/** Drops the shared label memo (tests). */
export function clearLabelsMemo() {
  labelsMemo.clear();
}

// GET /v3/labels/vaults?chainId=N — every curated vault row on a chain (EVK, Earn, securitize).
export const fetchVaultLabels = (chainId: number) =>
  memoizeLabels(`vaults:${chainId}`, () => fetchAllLabelRows<V3VaultLabel>(`/v3/labels/vaults?chainId=${chainId}`));

const orUndefined = <T>(value: T | null | undefined): T | undefined => (value == null ? undefined : value);

// GET /v3/labels/products?chainId=N + /v3/labels/vaults?chainId=N → product-keyed markets with
// their vault lists and per-vault overrides. Earn vaults carry no product and are left out.
export const fetchProducts = async (chainId: number): Promise<EulerProducts> => {
  const [productRows, vaultRows] = await Promise.all([
    memoizeLabels(`products:${chainId}`, () => fetchAllLabelRows<V3ProductLabel>(`/v3/labels/products?chainId=${chainId}`)),
    fetchVaultLabels(chainId)
  ]);

  const products: EulerProducts = {};
  for (const row of productRows) {
    products[row.id] = {
      name: row.name,
      description: row.description ?? '',
      entity: [row.entityId, ...(row.coBrandEntityIds ?? [])].filter((id): id is string => !!id),
      url: row.url ?? '',
      vaults: [],
      notExplorable: orUndefined(row.notExplorable),
      deprecated: orUndefined(row.isDeprecated),
      deprecationReason: orUndefined(row.deprecationReason)
    };
  }

  for (const row of vaultRows) {
    if (row.vaultType === 'earn' || !row.productId) continue;
    const product = products[row.productId];
    if (!product) continue;
    if (product.vaults.some((address) => address.toLowerCase() === row.address.toLowerCase())) continue;
    product.vaults.push(row.address);

    const override: EulerProductVaultOverride = {
      name: orUndefined(row.name),
      description: orUndefined(row.description),
      tags: row.tags && row.tags.length > 0 ? row.tags : undefined,
      notExplorableLend: orUndefined(row.notExplorableLend),
      notExplorableBorrow: orUndefined(row.notExplorableBorrow),
      deprecated: orUndefined(row.isDeprecated),
      deprecationReason: orUndefined(row.deprecationReason)
    };
    if (Object.values(override).some((value) => value !== undefined)) {
      (product.vaultOverrides ??= {})[row.address] = override;
    }
  }

  return products;
};

// GET /v3/labels/entities — curator profiles keyed by id. Entities are chain-agnostic, so the
// chainId only keeps the call sites (and their react-query keys) unchanged.
export const fetchEntities = async (_chainId?: number): Promise<EulerEntities> => {
  const rows = await memoizeLabels('entities', () => fetchAllLabelRows<V3EntityLabel>('/v3/labels/entities?'));
  const entities: EulerEntities = {};
  for (const row of rows) {
    entities[row.id] = {
      name: row.name,
      logo: orUndefined(row.logo),
      description: orUndefined(row.description),
      url: orUndefined(row.url)
    };
  }
  return entities;
};

// GET /v3/labels/vaults?chainId=N, rows with vaultType = earn — the curated Earn vault list.
// Collapse repeated (or differently-cased) addresses so a vault never renders as two cards.
export const fetchEarnVaultLabels = async (chainId: number): Promise<EulerEarnVaultLabel[]> => {
  const rows = await fetchVaultLabels(chainId);

  const labels = new Map<string, EulerEarnVaultLabel>();
  for (const row of rows) {
    if (row.vaultType !== 'earn' || typeof row.address !== 'string') continue;
    const key = row.address.toLowerCase();
    if (labels.has(key)) continue;
    labels.set(key, {
      address: row.address,
      entityId: orUndefined(row.entityId ?? row.resolved?.entityId),
      name: orUndefined(row.name ?? row.resolved?.name),
      description: orUndefined(row.description ?? row.resolved?.description),
      tags: row.tags ?? [],
      deprecated: row.isDeprecated || row.resolved?.deprecated ? true : undefined,
      deprecationReason: orUndefined(row.deprecationReason ?? row.resolved?.deprecationReason),
      notExplorable: orUndefined(row.notExplorableLend)
    });
  }

  return Array.from(labels.values());
};

// GET /api/internal/vaults?chainId=N — the snapshot the Euler app itself uses; kept for
// reference, but it sits behind strict bot protection — prefer the public v3 endpoints.
export const fetchInternalVaults = (chainId: number) => getJson<EulerVaultsResponse>(`/internal/vaults?chainId=${chainId}`);

// GET https://v3.euler.finance/v3/evk/vaults?chainId=N — public flat vault list (paged, limit<=100)
export const fetchVaultList = (chainId: number, offset = 0, limit = 100) =>
  getV3Json<{ data: V3VaultListItem[]; meta: { total: number; offset: number; limit: number } }>(
    `/v3/evk/vaults?chainId=${chainId}&offset=${offset}&limit=${limit}`
  );

// POST https://v3.euler.finance/v3/evk/vaults/batch — vault details incl. collaterals
export const fetchVaultsBatch = (chainId: number, addresses: string[], include: string[] = ['collaterals']) =>
  postV3Json<{ data: V3VaultDetail[]; meta: { count: number; notFound: string[] } }>('/v3/evk/vaults/batch', {
    chainId,
    addresses,
    include
  });

// POST https://v3.euler.finance/v3/earn/vaults/batch — verified Earn vault
// summaries plus their allocation strategies.
export const fetchEarnVaultsBatch = (chainId: number, addresses: string[]) =>
  postV3Json<{
    data: EulerEarnVault[];
    meta: { count: number; requested: number; notFound: string[]; timestamp: string; chainId: string };
  }>('/v3/earn/vaults/batch', {
    chainId,
    addresses,
    include: ['strategies']
  });

// GET https://v3.euler.finance/v3/earn/vaults/{chainId}/{address} — complete
// Earn vault details including strategies and governance/management metadata.
export const fetchEarnVault = (chainId: number, address: string) =>
  getV3Json<{ data: EulerEarnVault; meta: { timestamp: string } }>(`/v3/earn/vaults/${chainId}/${address}`);

// GET https://v3.euler.finance/v3/earn/vaults/{chainId}/{address}/totals
export const fetchEarnVaultTotals = (chainId: number, address: string, from: number, to: number) =>
  getV3Json<{
    data: EulerEarnTotals;
    meta: { chainId: string; vault: string; resolution: '1d'; startTimestamp: string; endTimestamp: string; timestamp: string };
  }>(`/v3/earn/vaults/${chainId}/${address}/totals?resolution=1d&from=${from}&to=${to}`);

// GET https://v3.euler.finance/v3/prices?chainId=N&assets=0x..,0x..&limit=K
export const fetchPrices = (chainId: number, assets: string[]) =>
  getV3Json<{ data: EulerPrice[] }>(`/v3/prices?chainId=${chainId}&assets=${encodeURIComponent(assets.join(','))}&limit=${assets.length}`);

// GET https://v3.euler.finance/v3/apys/intrinsic?chainId=N&offset=0&limit=100
// A chain the API does not serve (404 CHAIN_NOT_SUPPORTED, e.g. Polygon) simply has no APYs; a
// configured-but-unsupported chain must not flag the whole network as failed on the list pages.
export const fetchIntrinsicApys = (chainId: number, offset = 0, limit = 100) =>
  getV3Json<{ data: EulerIntrinsicApy[] }>(`/v3/apys/intrinsic?chainId=${chainId}&offset=${offset}&limit=${limit}`, { data: [] });

// GET https://v3.euler.finance/v3/apys/rewards?chainId=N&offset=0&limit=100
export const fetchRewardApys = (chainId: number, offset = 0, limit = 100) =>
  getV3Json<{ data: EulerVaultRewards[] }>(`/v3/apys/rewards?chainId=${chainId}&offset=${offset}&limit=${limit}`, { data: [] });

// GET https://v3.euler.finance/v3/accounts/{address}/portfolio?chainId=N — the connected
// account's holdings: borrow positions, Earn/Lend deposits and portfolio totals in one call.
// Without `forceFresh` the endpoint answers from a snapshot cache that can be hours old
// (`data.freshness.mode = 'cached'`), which makes balances and the net asset value drift away from
// the official app. Asking for a fresh snapshot is cheap: the backend recomputes at most once per
// short interval and falls back to the cache when rate-limited.
export const fetchAccountPortfolio = (chainId: number, address: string, forceFresh = true) =>
  getV3Json<{ data: EulerAccountPortfolio; meta: { timestamp: string; chainId: string } }>(
    `/v3/accounts/${address}/portfolio?chainId=${chainId}${forceFresh ? '&forceFresh=true' : ''}`
  );

// JSON-RPC against the chain RPC from runtime config (the Euler app proxies
// this through /api/internal/rpc/{chainId}; we hit the configured RPC directly).
export async function rpcCall<T = unknown>(chainId: number, method: string, params: unknown[]): Promise<T> {
  const chain = getRuntimeConfig().chains.find((c) => c.chainId === chainId);
  if (!chain) throw new Error(`No RPC configured for chain ${chainId}`);
  const res = await fetch(chain.rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  });
  if (!res.ok) throw new Error(`RPC ${method} failed: ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(`RPC ${method} error: ${json.error.message}`);
  return json.result as T;
}

// Token icon URL served by Euler's token image CDN
export function tokenImageUrl(chainId: number, address: string): string {
  return `${getRuntimeConfig().eulerApi.tokenImagesBaseUrl}/${chainId}/${address}`;
}

// v3 entities carry absolute logo URLs (v3 image service). Bare file names (legacy
// euler-labels data) are resolved against the raw public euler-labels repository.
export function entityLogoUrl(logo?: string): string | undefined {
  if (!logo) return undefined;
  if (/^https?:\/\//i.test(logo)) return logo;
  return `${getRuntimeConfig().eulerApi.labelsImagesBaseUrl}/logo/${logo}`;
}

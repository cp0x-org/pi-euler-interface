import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadRuntimeConfig } from '@/appconfig/runtime';

import { clearLabelsMemo, fetchEarnVaultLabels, fetchEntities, fetchProducts } from './euler';

const V3_BASE = 'https://v3.example';

const jsonResponse = (payload: unknown, status = 200) =>
  ({ ok: status < 400, status, statusText: status === 200 ? 'OK' : 'Error', json: async () => payload }) as unknown as Response;

const page = <T>(data: T[]) => ({ data, meta: { total: data.length, offset: 0, limit: 100 } });

/** Serves /config.json plus the given v3 label routes; every other URL fails the test loudly. */
function stubFetch(routes: Record<string, unknown>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/config.json')) {
      return jsonResponse({
        appName: 'test',
        defaultChainId: 1,
        eulerApi: {
          baseUrl: '/euler-api',
          v3BaseUrl: V3_BASE,
          tokenImagesBaseUrl: 'https://images.example',
          labelsImagesBaseUrl: 'https://raw.example'
        },
        walletConnectProjectId: '',
        chains: []
      });
    }
    for (const [route, payload] of Object.entries(routes)) {
      if (url === `${V3_BASE}${route}`) {
        // Prebuilt (error) responses are plain objects here, so detect them by their json() method.
        return typeof (payload as Response).json === 'function' ? (payload as Response) : jsonResponse(payload);
      }
    }
    throw new Error(`unexpected request: ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const earnRow = (address: string, extra: Record<string, unknown> = {}) => ({
  chainId: 999,
  address,
  vaultType: 'earn',
  productId: null,
  entityId: 'curator-a',
  name: null,
  description: 'first',
  isDeprecated: false,
  tags: [],
  resolved: { name: 'Resolved name', description: 'resolved description', deprecated: false, entityId: 'curator-a' },
  ...extra
});

describe('labels via /v3/labels', () => {
  beforeEach(() => {
    clearLabelsMemo();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('collapses repeated earn vault addresses regardless of casing and keeps only earn rows', async () => {
    stubFetch({
      '/v3/labels/vaults?chainId=999&limit=100&offset=0': page([
        earnRow('0xF868A2B30854FE13e26F7AB7a92609cCb6b9c0e1'),
        earnRow('0xf868a2b30854fe13e26f7ab7a92609ccb6b9c0e1', { description: 'duplicate' }),
        { chainId: 999, address: '0x0000000000000000000000000000000000000001', vaultType: 'evk', productId: 'p', entityId: 'curator-a' },
        earnRow('0xEbbb1e5Dd7E9C4DCa7B7fD4442571cAE5Fb37629', { description: null, isDeprecated: true, notExplorableLend: true })
      ])
    });
    await loadRuntimeConfig();

    const labels = await fetchEarnVaultLabels(999);

    expect(labels.map((label) => label.address)).toEqual([
      '0xF868A2B30854FE13e26F7AB7a92609cCb6b9c0e1',
      '0xEbbb1e5Dd7E9C4DCa7B7fD4442571cAE5Fb37629'
    ]);
    // The first entry wins, so its metadata is not lost to a duplicate.
    expect(labels[0]).toMatchObject({ description: 'first', entityId: 'curator-a', name: 'Resolved name', deprecated: undefined });
    // Missing own fields fall back to the resolved cascade; deprecation and explorability carry over.
    expect(labels[1]).toMatchObject({ description: 'resolved description', deprecated: true, notExplorable: true });
  });

  it('walks every page of the vault list once and shares the rows between products and earn labels', async () => {
    const first = Array.from({ length: 100 }, (_, i) => ({
      chainId: 999,
      address: `0x${(i + 1).toString(16).padStart(40, '0')}`,
      vaultType: 'evk',
      productId: 'market',
      entityId: 'curator-a',
      tags: i === 0 ? ['keyring'] : [],
      notExplorableLend: i === 1 ? true : null,
      notExplorableBorrow: null
    }));
    const second = [earnRow('0xF868A2B30854FE13e26F7AB7a92609cCb6b9c0e1')];
    const fetchMock = stubFetch({
      '/v3/labels/vaults?chainId=999&limit=100&offset=0': { data: first, meta: { total: 101, offset: 0, limit: 100 } },
      '/v3/labels/vaults?chainId=999&limit=100&offset=100': { data: second, meta: { total: 101, offset: 100, limit: 100 } },
      '/v3/labels/products?chainId=999&limit=100&offset=0': page([
        {
          id: 'market',
          chainId: 999,
          entityId: 'curator-a',
          coBrandEntityIds: ['curator-b'],
          name: 'Market',
          description: null,
          url: null,
          isDeprecated: false,
          notExplorable: null
        },
        {
          id: 'retired',
          chainId: 999,
          entityId: 'curator-a',
          name: 'Retired',
          isDeprecated: true,
          deprecationReason: 'low activity',
          notExplorable: true
        }
      ])
    });
    await loadRuntimeConfig();

    const [products, earn] = await Promise.all([fetchProducts(999), fetchEarnVaultLabels(999)]);

    expect(Object.keys(products)).toEqual(['market', 'retired']);
    expect(products.market).toMatchObject({
      name: 'Market',
      description: '',
      url: '',
      entity: ['curator-a', 'curator-b'],
      notExplorable: undefined
    });
    expect(products.market.vaults).toHaveLength(100);
    expect(products.market.vaultOverrides).toEqual({
      [first[0].address]: { tags: ['keyring'] },
      [first[1].address]: { notExplorableLend: true }
    });
    expect(products.retired).toMatchObject({ vaults: [], notExplorable: true, deprecated: true, deprecationReason: 'low activity' });
    expect(earn.map((label) => label.address)).toEqual(['0xF868A2B30854FE13e26F7AB7a92609cCb6b9c0e1']);
    // Two vault pages + one product page, with the vault walk shared by both fetchers.
    expect(fetchMock.mock.calls.map(([input]) => String(input)).filter((url) => url.includes('/v3/labels/'))).toHaveLength(3);
  });

  it('treats a chain the labels service does not know as having no curation', async () => {
    const notSupported = jsonResponse({ error: { code: 'CHAIN_NOT_SUPPORTED', message: 'Chain(s) not supported: 137' } }, 404);
    stubFetch({
      '/v3/labels/vaults?chainId=137&limit=100&offset=0': notSupported,
      '/v3/labels/products?chainId=137&limit=100&offset=0': notSupported
    });
    await loadRuntimeConfig();

    await expect(fetchProducts(137)).resolves.toEqual({});
    await expect(fetchEarnVaultLabels(137)).resolves.toEqual([]);
  });

  it('keys entities by id and fetches them once for every chain', async () => {
    const fetchMock = stubFetch({
      '/v3/labels/entities?limit=100&offset=0': page([
        {
          id: 'curator-a',
          name: 'Curator A',
          logo: 'https://v3.example/v3/images/labels/curator-a',
          description: null,
          url: 'https://a.example'
        }
      ])
    });
    await loadRuntimeConfig();

    const [first, second] = await Promise.all([fetchEntities(1), fetchEntities(8453)]);

    expect(first).toEqual({
      'curator-a': {
        name: 'Curator A',
        logo: 'https://v3.example/v3/images/labels/curator-a',
        description: undefined,
        url: 'https://a.example'
      }
    });
    expect(second).toEqual(first);
    expect(fetchMock.mock.calls.map(([input]) => String(input)).filter((url) => url.includes('/v3/labels/entities'))).toHaveLength(1);
  });
});

import { useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { Alert, Box, Button, Chip, CircularProgress, Grid, Paper, Stack, Tab, Tabs, Typography, useTheme } from '@mui/material';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { formatUnits } from 'viem';

import { fetchAccountPortfolio, tokenImageUrl } from '@/api/euler';
import { getRuntimeConfig } from '@/appconfig/runtime';
import ChainFilter, { ChainFilterValue } from 'components/ChainFilter';
import { ChainBadge } from 'components/ChainIcon';
import ConnectButtonCustom from 'components/ConnectButtonCustom';
import { TokenIcon } from 'components/TokenIcon';
import { AccountLookup } from 'components/ViewedAccount';
import YieldBreakdownInfo from 'components/YieldBreakdownInfo';
import { useCopyToClipboard } from 'hooks/useCopyToClipboard';
import useTranslate from 'hooks/useTranslate';
import useViewedAccount from 'hooks/useViewedAccount';
import { EulerApyBreakdown, EulerBorrowPosition, EulerDepositPosition } from 'types/euler';
import { formatShortUSDS } from 'utils/formatters';
import { withViewedAccount } from 'utils/viewedAccount';

type ChainedBorrowPosition = EulerBorrowPosition & { chainId: number };
type ChainedDepositPosition = EulerDepositPosition & { chainId: number };

function fmtUsd(value: number): string {
  if (!Number.isFinite(value)) return '—';
  if (value > 0 && value < 0.01) return '<$0.01';
  return `$${formatShortUSDS(value)}`;
}
function fmtPct(value: number | undefined): string {
  return Number.isFinite(value) ? `${(value as number).toFixed(2)}%` : '—';
}
const BREAKDOWN_COMPONENTS = ['lending', 'borrowing', 'rewards', 'intrinsicApy', 'total'] as const;
const emptyBreakdown = (): EulerApyBreakdown => ({ lending: 0, borrowing: 0, rewards: 0, intrinsicApy: 0, total: 0 });
// Component-wise weighted sum, so the tooltip breakdown adds up to the aggregated headline figure.
function addWeightedBreakdown(target: EulerApyBreakdown, breakdown: EulerApyBreakdown | undefined, weight: number): EulerApyBreakdown {
  if (!breakdown) return target;
  const sum = { ...target };
  for (const key of BREAKDOWN_COMPONENTS) sum[key] += (Number.isFinite(breakdown[key]) ? breakdown[key] : 0) * weight;
  return sum;
}
function divideBreakdown(breakdown: EulerApyBreakdown, weight: number): EulerApyBreakdown | undefined {
  if (!(weight > 0)) return undefined;
  const scaled = { ...breakdown };
  for (const key of BREAKDOWN_COMPONENTS) scaled[key] /= weight;
  return scaled;
}
function rawAmount(raw: string, decimals: number): number {
  try {
    return Number(formatUnits(BigInt(raw), decimals));
  } catch {
    return 0;
  }
}
function shortAddress(address?: string): string {
  return address ? `${address.slice(0, 6)}...${address.slice(-4)}` : '-';
}
function fixed1e18(value: string, fallback = 0): number {
  try {
    return Number(formatUnits(BigInt(value), 18));
  } catch {
    return fallback;
  }
}

export default function PortfolioPage() {
  const theme = useTheme();
  const t = useTranslate();
  const navigate = useNavigate();
  const copy = useCopyToClipboard();
  const viewed = useViewedAccount();
  const { account, rawAccount, requestedAccount, isOther } = viewed;
  const lookup = <AccountLookup key={rawAccount ?? undefined} {...viewed} />;
  const viewedBanner = isOther && account && (
    <Alert severity="info" sx={{ mb: 2 }} title={account}>
      {t('portfolio.viewingAccount', 'Viewing {address} — repay and add collateral from your wallet. Borrow and withdraw need the owner.', {
        address: shortAddress(account)
      })}
    </Alert>
  );
  const { chains } = getRuntimeConfig();
  const [tab, setTab] = useState(0);
  const [chainFilter, setChainFilter] = useState<ChainFilterValue>('all');

  // The cache entry for this key is shared with the position manager, so the query function must
  // return the fetcher's payload as-is — wrapping it here made whichever page rendered second read
  // the other one's shape (blank position / crash on back navigation).
  const portfolioQueries = useQueries({
    queries: chains.map((chain) => ({
      queryKey: ['euler', 'portfolio', chain.chainId, account],
      enabled: Boolean(account),
      queryFn: () => fetchAccountPortfolio(chain.chainId, account as string),
      refetchInterval: 30_000
    }))
  });

  const healthColor = (hf: number) =>
    hf >= 2 ? theme.palette.success.main : hf >= 1.25 ? theme.palette.warning.main : theme.palette.error.main;

  if (viewed.invalidAccount)
    return (
      <Box>
        {lookup}
        <Alert severity="error">
          {t('position.invalidAccount', 'The account address in this link is invalid. Correct it to continue.')}
        </Alert>
      </Box>
    );

  if (!account)
    return (
      <Box>
        {lookup}
        <Box sx={{ display: 'grid', placeItems: 'center', minHeight: 360, textAlign: 'center', gap: 2 }}>
          <Typography variant="h2">{t('portfolio.yourPortfolio', 'Your portfolio')}</Typography>
          <Typography color="text.secondary" sx={{ maxWidth: 420 }}>
            {t('portfolio.connectPrompt', 'Connect your wallet to view your Euler borrow positions and deposits, and to manage them.')}
          </Typography>
          <ConnectButtonCustom />
        </Box>
      </Box>
    );

  if (portfolioQueries.some((query) => query.isPending))
    return (
      <Box sx={{ width: '100%', maxWidth: 1200, mx: 'auto' }}>
        {lookup}
        {viewedBanner}
        <Box role="status" aria-live="polite" sx={{ display: 'grid', placeItems: 'center', minHeight: 420 }}>
          <CircularProgress aria-label={t('portfolio.loading', 'Loading portfolio')} />
        </Box>
      </Box>
    );

  const selectedChainQueries = chains
    .map((chain, index) => ({ chainId: chain.chainId, query: portfolioQueries[index] }))
    .filter(({ chainId, query }) => query && (chainFilter === 'all' || chainId === chainFilter));
  const successfulPortfolios = selectedChainQueries.flatMap(({ chainId, query }) => {
    const portfolio = query?.data?.data?.portfolio;
    return portfolio ? [{ chainId, portfolio }] : [];
  });
  const failedQueryCount = selectedChainQueries.filter(({ query }) => query?.isError).length;

  const totals = successfulPortfolios.reduce(
    (aggregate, { portfolio }) => {
      const suppliedValueUsd = portfolio.totals?.suppliedValueUsd ?? 0;
      const netAssetValueUsd = portfolio.totals?.netAssetValueUsd ?? 0;
      const netApy = portfolio.totals?.netApy ?? 0;
      // The API reports both: `netApy` on the gross supplied value, `roe` on the equity
      // (supplied - borrowed). Each is averaged over the base it is earned on.
      const roe = portfolio.totals?.roe ?? netApy;
      return {
        suppliedValueUsd: aggregate.suppliedValueUsd + suppliedValueUsd,
        borrowedValueUsd: aggregate.borrowedValueUsd + (portfolio.totals?.borrowedValueUsd ?? 0),
        netAssetValueUsd: aggregate.netAssetValueUsd + netAssetValueUsd,
        weightedNetApy: aggregate.weightedNetApy + suppliedValueUsd * netApy,
        weightedRoe: aggregate.weightedRoe + netAssetValueUsd * roe,
        weightedApyBreakdown: addWeightedBreakdown(aggregate.weightedApyBreakdown, portfolio.totals?.apyBreakdown, suppliedValueUsd),
        weightedRoeBreakdown: addWeightedBreakdown(aggregate.weightedRoeBreakdown, portfolio.totals?.roeBreakdown, netAssetValueUsd)
      };
    },
    {
      suppliedValueUsd: 0,
      borrowedValueUsd: 0,
      netAssetValueUsd: 0,
      weightedNetApy: 0,
      weightedRoe: 0,
      weightedApyBreakdown: emptyBreakdown(),
      weightedRoeBreakdown: emptyBreakdown()
    }
  );
  const aggregateNetApy = totals.suppliedValueUsd > 0 ? totals.weightedNetApy / totals.suppliedValueUsd : 0;
  const aggregateRoe = totals.netAssetValueUsd > 0 ? totals.weightedRoe / totals.netAssetValueUsd : aggregateNetApy;
  const aggregateApyBreakdown = divideBreakdown(totals.weightedApyBreakdown, totals.suppliedValueUsd);
  const aggregateRoeBreakdown = divideBreakdown(totals.weightedRoeBreakdown, totals.netAssetValueUsd);
  const borrows: ChainedBorrowPosition[] = successfulPortfolios.flatMap(({ chainId, portfolio }) =>
    (portfolio.borrows ?? []).map((position) => ({ ...position, chainId }))
  );
  if (isOther) {
    borrows.sort((left, right) => fixed1e18(left.healthFactor, Number.MAX_VALUE) - fixed1e18(right.healthFactor, Number.MAX_VALUE));
  }
  const deposits: ChainedDepositPosition[] = successfulPortfolios.flatMap(({ chainId, portfolio }) =>
    (portfolio.savings ?? []).map((deposit) => ({ ...deposit, chainId }))
  );
  const emptyScope =
    chainFilter === 'all' ? t('portfolio.scope.allNetworks', 'across all networks') : t('portfolio.scope.thisNetwork', 'on this network');

  return (
    <Box sx={{ width: '100%', maxWidth: 1200, margin: '0 auto' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, marginBottom: 2.5, flexWrap: 'wrap' }}>
        <Typography variant="h2">{t('portfolio.title', 'Portfolio')}</Typography>
        {!isOther && (
          <Chip
            size="small"
            variant="outlined"
            label={<span style={{ textTransform: 'none' }}>{shortAddress(account)}</span>}
            aria-label={t('portfolio.copyAddress', 'Copy connected wallet address {address}', { address: shortAddress(account) })}
            onDelete={() => copy.copyToClipboard(account)}
            deleteIcon={<ContentCopyIcon sx={{ fontSize: 15 }} />}
          />
        )}
        <Box sx={{ width: { xs: '100%', sm: 200 }, maxWidth: 220, marginLeft: { sm: 'auto' } }}>
          <ChainFilter value={chainFilter} onChange={setChainFilter} />
        </Box>
      </Box>
      {lookup}
      {viewedBanner}

      {failedQueryCount > 0 && (
        <Alert severity="warning" sx={{ marginBottom: 2 }}>
          {failedQueryCount === 1
            ? t('portfolio.networkFailedOne', 'One network could not be loaded.')
            : t('portfolio.networkFailedMany', '{count} networks could not be loaded.', { count: failedQueryCount })}
          {successfulPortfolios.length > 0
            ? ` ${t('portfolio.showingResponded', 'Showing portfolio data from the selected networks that responded.')}`
            : ` ${t('portfolio.noDataForScope', 'No portfolio data is available for the selected network scope.')}`}
        </Alert>
      )}

      {/* Summary — performance (Net APY + ROE) and value, like the official app */}
      <Grid container spacing={2} sx={{ marginBottom: 3 }}>
        <Grid size={{ xs: 12, md: 5 }}>
          <SummaryPanel title={t('portfolio.performance', 'Portfolio performance')}>
            <SummaryStat
              label={t('common.netApy', 'Net APY')}
              value={fmtPct(aggregateNetApy)}
              valueColor={aggregateNetApy >= 0 ? theme.palette.success.main : theme.palette.error.main}
              info={<YieldBreakdownInfo kind="apy" breakdown={aggregateApyBreakdown} total={aggregateNetApy} />}
            />
            <SummaryStat
              label={t('common.roe', 'ROE')}
              value={fmtPct(aggregateRoe)}
              valueColor={aggregateRoe >= 0 ? theme.palette.success.main : theme.palette.error.main}
              info={<YieldBreakdownInfo kind="roe" breakdown={aggregateRoeBreakdown} total={aggregateRoe} />}
            />
          </SummaryPanel>
        </Grid>
        <Grid size={{ xs: 12, md: 7 }}>
          <SummaryPanel title={t('portfolio.value', 'Portfolio value')}>
            <SummaryStat label={t('portfolio.totalSupplied', 'Total supplied')} value={fmtUsd(totals.suppliedValueUsd)} />
            <SummaryStat label={t('portfolio.totalBorrowed', 'Total borrowed')} value={fmtUsd(totals.borrowedValueUsd)} />
            <SummaryStat label={t('portfolio.netAssetValue', 'Net asset value')} value={fmtUsd(totals.netAssetValueUsd)} />
          </SummaryPanel>
        </Grid>
      </Grid>

      <Paper sx={{ overflow: 'hidden' }}>
        <Tabs
          value={tab}
          onChange={(_, value) => setTab(value)}
          aria-label={t('portfolio.tabsLabel', 'Portfolio sections')}
          sx={{ px: 1, pt: 0.5 }}
        >
          <Tab label={`${t('portfolio.positions', 'Positions')}${borrows.length ? ` (${borrows.length})` : ''}`} />
          <Tab label={`${t('portfolio.deposits', 'Deposits')}${deposits.length ? ` (${deposits.length})` : ''}`} />
        </Tabs>
        <Box sx={{ padding: { xs: 1.5, sm: 2.5 } }}>
          {tab === 0 ? (
            borrows.length === 0 ? (
              <EmptyState
                text={
                  isOther
                    ? t('portfolio.viewedEmptyPositions', 'This address has no open borrow positions {scope}.', { scope: emptyScope })
                    : t('portfolio.emptyPositions', 'You have no open borrow positions {scope}.', { scope: emptyScope })
                }
              />
            ) : (
              <Stack spacing={1.5}>
                {borrows.map((position) => (
                  <PositionRow
                    key={`${position.chainId}-${position.collateralVault.address}-${position.borrowVault.address}-${position.subAccount}`}
                    position={position}
                    healthColor={healthColor}
                    href={withViewedAccount(positionHref(position), requestedAccount, isOther ? 'repay' : undefined)}
                    repayHref={isOther ? withViewedAccount(positionHref(position), requestedAccount, 'repay') : undefined}
                    addHref={isOther ? withViewedAccount(positionHref(position), requestedAccount, 'add') : undefined}
                  />
                ))}
              </Stack>
            )
          ) : deposits.length === 0 ? (
            <EmptyState
              text={
                isOther
                  ? t('portfolio.viewedEmptyDeposits', 'This address has no deposits {scope}.', { scope: emptyScope })
                  : t('portfolio.emptyDeposits', 'You have no deposits {scope}.', { scope: emptyScope })
              }
            />
          ) : (
            <Stack spacing={1.5}>
              {deposits.map((deposit) => (
                <DepositRow
                  key={`${deposit.chainId}-${deposit.vault.address}-${deposit.subAccount}`}
                  deposit={deposit}
                  onSupply={isOther ? undefined : () => navigate(depositHref(deposit, deposit.chainId, 'supply'))}
                  onWithdraw={isOther ? undefined : () => navigate(depositHref(deposit, deposit.chainId, 'withdraw'))}
                />
              ))}
            </Stack>
          )}
        </Box>
      </Paper>
    </Box>
  );
}

function positionHref(position: ChainedBorrowPosition): string {
  const params = new URLSearchParams({ network: String(position.chainId) });
  if (position.subAccount) params.set('sub', position.subAccount);
  return `/portfolio/position/${position.collateralVault.address}/${position.borrowVault.address}?${params}`;
}

function depositHref(deposit: EulerDepositPosition, chainId: number, action: 'supply' | 'withdraw'): string {
  const isEarn = deposit.vault.type === 'EulerEarn';
  const base = isEarn ? `/earn/vault/${deposit.vault.address}` : `/lend/${deposit.vault.address}`;
  return `${base}?network=${chainId}&action=${action}`;
}

function SummaryPanel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Paper sx={{ padding: 2, height: '100%' }}>
      <Typography variant="overline" component="h3" color="text.secondary" sx={{ mb: 1.5 }}>
        {title}
      </Typography>
      <Stack direction="row" spacing={{ xs: 3, sm: 5 }} flexWrap="wrap" useFlexGap>
        {children}
      </Stack>
    </Paper>
  );
}

function SummaryStat({ label, value, valueColor, info }: { label: string; value: string; valueColor?: string; info?: React.ReactNode }) {
  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <Typography variant="body2" color="text.secondary">
          {label}
        </Typography>
        {info}
      </Box>
      <Typography variant="h2" component="div" sx={{ marginTop: 0.5, color: valueColor }}>
        {value}
      </Typography>
    </Box>
  );
}

function PositionRow({
  position,
  healthColor,
  href,
  repayHref,
  addHref
}: {
  position: ChainedBorrowPosition;
  healthColor: (hf: number) => string;
  href: string;
  repayHref?: string;
  addHref?: string;
}) {
  const theme = useTheme();
  const t = useTranslate();
  const navigate = useNavigate();
  const onManage = () => navigate(href);
  const collateral = position.collateralVault;
  const borrow = position.borrowVault;
  const hf = fixed1e18(position.healthFactor, repayHref ? NaN : 0);
  const ltv = fixed1e18(position.currentLTV) * 100;
  const netValue = (position.totalCollateralValueUsd ?? 0) - (position.liabilityValueUsd ?? 0);
  // `roe` is the API's return on equity (netApy x leverage); fall back to the gross net APY when absent.
  const roe = Number.isFinite(position.roe) ? position.roe : (position.netApy ?? 0);
  const leverage = Number.isFinite(position.multiplier) ? `${position.multiplier.toFixed(2)}x` : '—';
  return (
    <Paper
      variant="outlined"
      onClick={onManage}
      sx={{
        padding: 2,
        bgcolor: 'var(--surface3)',
        boxShadow: 'none',
        cursor: 'pointer',
        transition: 'background-color .15s',
        '&:hover': { bgcolor: 'var(--menu-hover)' }
      }}
    >
      <Grid container spacing={2} alignItems="center">
        <Grid size={{ xs: 12, md: 3.4 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <TokenIcon
              symbol={collateral.asset.symbol}
              logoUrl={tokenImageUrl(position.chainId, collateral.asset.address)}
              avatarProps={{ sx: { width: 32, height: 32, fontSize: 11 } }}
            />
            <ArrowForwardIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
            <TokenIcon
              symbol={borrow.asset.symbol}
              logoUrl={tokenImageUrl(position.chainId, borrow.asset.address)}
              avatarProps={{ sx: { width: 32, height: 32, fontSize: 11 } }}
            />
            <Box sx={{ minWidth: 0 }}>
              {/* Let the full pair label fit in narrow portfolio columns. */}
              <Typography variant="h5" sx={{ overflowWrap: 'anywhere' }}>
                {collateral.asset.symbol} → {borrow.asset.symbol}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                {t('portfolio.borrowPosition', 'Borrow position')}
              </Typography>
              <ChainBadge
                chainId={position.chainId}
                sx={{ height: 20, marginTop: 0.5, '& .MuiChip-label': { px: 0.75, fontSize: '0.7rem' } }}
              />
            </Box>
          </Box>
        </Grid>
        <Metric label={t('portfolio.netValue', 'Net value')} value={fmtUsd(netValue)} />
        <Metric label={t('common.debt', 'Debt')} value={fmtUsd(position.liabilityValueUsd ?? 0)} />
        <Metric
          label={repayHref ? t('common.healthFactor', 'Health factor') : t('common.health', 'Health')}
          value={repayHref ? (Number.isFinite(hf) ? hf.toFixed(2) : '—') : hf > 0 ? hf.toFixed(2) : '∞'}
          valueColor={Number.isFinite(hf) ? healthColor(hf) : undefined}
        />
        <Metric
          label={t('common.netApy', 'Net APY')}
          value={fmtPct(position.netApy)}
          valueColor={(position.netApy ?? 0) >= 0 ? theme.palette.success.main : theme.palette.error.main}
          info={<YieldBreakdownInfo kind="apy" breakdown={position.apyBreakdown} total={position.netApy} />}
          extra={t('common.ltvValue', 'LTV {value}%', { value: ltv.toFixed(1) })}
        />
        <Metric
          label={t('common.roe', 'ROE')}
          value={fmtPct(roe)}
          valueColor={roe >= 0 ? theme.palette.success.main : theme.palette.error.main}
          info={
            <YieldBreakdownInfo
              kind="roe"
              breakdown={position.roeBreakdown}
              total={roe}
              leadRows={[
                {
                  label: t('yield.yourLtv', 'Your LTV'),
                  caption: t('yield.yourLtvCaption', 'Current loan-to-value ratio'),
                  value: `${ltv.toFixed(2)}%`
                },
                {
                  label: t('yield.multiplier', 'Multiplier'),
                  caption: t('yield.multiplierCaption', 'Effective multiplier at your LTV'),
                  value: leverage
                }
              ]}
            />
          }
          extra={t('portfolio.leverageShort', '{value} leverage', { value: leverage })}
        />
        {repayHref && addHref ? (
          <Grid size={12}>
            <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" justifyContent={{ md: 'flex-end' }}>
              <Button
                component={RouterLink}
                to={repayHref}
                size="small"
                variant="outlined"
                color="secondary"
                onClick={(event) => event.stopPropagation()}
              >
                {t('common.repay', 'Repay')}
              </Button>
              <Button
                component={RouterLink}
                to={addHref}
                size="small"
                variant="outlined"
                color="secondary"
                onClick={(event) => event.stopPropagation()}
              >
                {t('position.addCollateral', 'Add collateral')}
              </Button>
            </Stack>
          </Grid>
        ) : (
          <Grid size={{ xs: 12, md: 1.1 }} sx={{ textAlign: { md: 'right' } }}>
            <Button
              size="small"
              variant="outlined"
              color="secondary"
              onClick={(event) => {
                event.stopPropagation();
                onManage();
              }}
              aria-label={t('portfolio.managePosition', 'Manage {collateral} to {borrow} borrow position', {
                collateral: collateral.asset.symbol,
                borrow: borrow.asset.symbol
              })}
            >
              {t('portfolio.manage', 'Manage')}
            </Button>
          </Grid>
        )}
      </Grid>
    </Paper>
  );
}

function DepositRow({
  deposit,
  onSupply,
  onWithdraw
}: {
  deposit: ChainedDepositPosition;
  onSupply?: () => void;
  onWithdraw?: () => void;
}) {
  const theme = useTheme();
  const t = useTranslate();
  const isEarn = deposit.vault.type === 'EulerEarn';
  const assets = rawAmount(deposit.assets, deposit.vault.asset.decimals);
  return (
    <Paper variant="outlined" sx={{ padding: 2, bgcolor: 'var(--surface3)', boxShadow: 'none' }}>
      <Grid container spacing={2} alignItems="center">
        <Grid size={{ xs: 12, md: 4 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <TokenIcon
              symbol={deposit.vault.asset.symbol}
              logoUrl={tokenImageUrl(deposit.chainId, deposit.vault.asset.address)}
              avatarProps={{ sx: { width: 32, height: 32, fontSize: 11 } }}
            />
            <Box sx={{ minWidth: 0 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                {/* Let long vault symbols wrap beside the deposit type. */}
                <Typography variant="h5" sx={{ overflowWrap: 'anywhere' }}>
                  {deposit.vault.shares.symbol}
                </Typography>
                <Chip
                  label={isEarn ? t('nav.earn', 'Earn') : t('nav.lend', 'Lend')}
                  size="small"
                  color={isEarn ? 'secondary' : 'default'}
                  variant="outlined"
                />
              </Box>
              <Typography variant="caption" color="text.secondary">
                {deposit.vault.asset.symbol}
              </Typography>
              <ChainBadge
                chainId={deposit.chainId}
                sx={{ height: 20, marginTop: 0.5, '& .MuiChip-label': { px: 0.75, fontSize: '0.7rem' } }}
              />
            </Box>
          </Box>
        </Grid>
        <Metric
          label={t('common.balance', 'Balance')}
          value={fmtUsd(deposit.suppliedValueUsd ?? 0)}
          extra={`${assets.toLocaleString('en-US', { maximumFractionDigits: 4 })} ${deposit.vault.asset.symbol}`}
        />
        <Metric label={t('common.apy', 'APY')} value={`${(deposit.apy ?? 0).toFixed(2)}%`} valueColor={theme.palette.success.main} />
        {onSupply && onWithdraw && (
          <Grid size={{ xs: 12, md: 4 }} sx={{ textAlign: { md: 'right' } }}>
            <Stack direction="row" spacing={1} justifyContent={{ xs: 'flex-start', md: 'flex-end' }}>
              <Button
                size="small"
                variant="contained"
                color="secondary"
                onClick={onSupply}
                aria-label={t('portfolio.supplyTo', 'Supply {symbol} to {vault}', {
                  symbol: deposit.vault.asset.symbol,
                  vault: deposit.vault.shares.symbol
                })}
              >
                {t('common.supply', 'Supply')}
              </Button>
              <Button
                size="small"
                variant="outlined"
                color="secondary"
                onClick={onWithdraw}
                aria-label={t('portfolio.withdrawFrom', 'Withdraw {symbol} from {vault}', {
                  symbol: deposit.vault.asset.symbol,
                  vault: deposit.vault.shares.symbol
                })}
              >
                {t('common.withdraw', 'Withdraw')}
              </Button>
            </Stack>
          </Grid>
        )}
      </Grid>
    </Paper>
  );
}

function Metric({
  label,
  value,
  valueColor,
  extra,
  info
}: {
  label: string;
  value: string;
  valueColor?: string;
  extra?: string;
  info?: React.ReactNode;
}) {
  return (
    <Grid size={{ xs: 6, sm: 4, md: 3, lg: 1.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <Typography variant="body2" color="text.secondary" noWrap>
          {label}
        </Typography>
        {info}
      </Box>
      <Typography variant="h5" sx={{ color: valueColor, minWidth: 0, overflowWrap: 'anywhere' }}>
        {value}
      </Typography>
      {extra && (
        <Typography variant="caption" color="text.secondary">
          {extra}
        </Typography>
      )}
    </Grid>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <Box sx={{ display: 'grid', placeItems: 'center', minHeight: 160, textAlign: 'center' }}>
      <Typography color="text.secondary">{text}</Typography>
    </Box>
  );
}

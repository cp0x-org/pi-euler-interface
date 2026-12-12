import { useParams, useSearchParams } from 'react-router-dom';
import Box from '@mui/material/Box';
import { Typography, Paper, Tooltip, IconButton, Stack, Card, Divider } from '@mui/material';
import Grid from '@mui/material/Grid';

import { formatLLTV, formatShortUSDS } from '@/utils/formatters';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { formatUnits, parseUnits } from 'viem';
import ActionFormsSecondary from 'views/home/market/ActionFormsSecondary';
import { useCopyToClipboard } from 'hooks/useCopyToClipboard';
import { useAccount, useSwitchChain } from 'wagmi';
import { dispatchInfo, dispatchSuccess, dispatchError } from 'utils/snackbar';
import { getChainName } from 'utils/chains';
import { TokenIcon } from 'components/TokenIcon';
import useTranslate from 'hooks/useTranslate';
import { ArrowRightAlt } from '@mui/icons-material';
import ActionFormsMain from 'views/home/market/ActionFormsMain';
import { mockMarkets } from 'mocks/markets';

// Mock user position rendered on this page; future values are recomputed
// locally from form input so the before/after arrows still animate.
interface MockPosition {
  borrowAssets: bigint;
  collateral: bigint;
  ltv: bigint; // 1e18-scaled
}

const positionMetricSx = { p: 2.5, bgcolor: 'var(--surface3)', boxShadow: 'none', height: '100%' };

export default function MarketDetailPage() {
  const t = useTranslate();

  const { marketId } = useParams<{ marketId: string }>();
  const [searchParams] = useSearchParams();
  const targetChainId = Number(searchParams.get('chainId')) || undefined;
  const { copySuccessMsg, copyToClipboard } = useCopyToClipboard();
  const { chainId: currentChainId } = useAccount();
  const { switchChain } = useSwitchChain();

  useEffect(() => {
    if (targetChainId && currentChainId && currentChainId !== targetChainId) {
      const networkName = getChainName(targetChainId);
      dispatchInfo(`Switching network to ${networkName}...`);
      switchChain(
        { chainId: targetChainId },
        {
          onSuccess: () => dispatchSuccess(`Switched to ${networkName}`),
          onError: (err) => dispatchError(`Failed to switch to ${networkName}: ${err.message}`)
        }
      );
    }
  }, [targetChainId, currentChainId, switchChain]);

  const [diffBorrowAmount, setDiffBorrowAmount] = useState<bigint>(0n);
  const [diffCollateralAmount, setDiffCollateralAmount] = useState<bigint>(0n);

  // Mock data (see src/mocks) — replace with real API calls when wiring a protocol
  const marketData = mockMarkets.find((m) => m.marketId === marketId);

  const accrualPosition: MockPosition | null = useMemo(() => {
    if (!marketData) return null;
    return {
      borrowAssets: parseUnits('4200', marketData.loanAsset.decimals),
      collateral: parseUnits('2.5', marketData.collateralAsset.decimals),
      ltv: parseUnits('0.35', 18)
    };
  }, [marketData]);

  const isChanged = diffBorrowAmount !== 0n || diffCollateralAmount !== 0n;

  const futurePosition: MockPosition | null = useMemo(() => {
    if (!marketData || !accrualPosition || !isChanged) return null;
    const borrowAssets = accrualPosition.borrowAssets + diffBorrowAmount;
    const collateral = accrualPosition.collateral + diffCollateralAmount;
    const borrowRatio = accrualPosition.borrowAssets > 0n ? Number(borrowAssets) / Number(accrualPosition.borrowAssets) : 0;
    const collateralRatio = collateral > 0n ? Number(accrualPosition.collateral) / Number(collateral) : 0;
    const ltv = BigInt(Math.max(Math.round(Number(accrualPosition.ltv) * borrowRatio * collateralRatio), 0));
    return { borrowAssets, collateral, ltv };
  }, [marketData, accrualPosition, isChanged, diffBorrowAmount, diffCollateralAmount]);

  const onBorrowAmountChange = useCallback((amount: bigint) => {
    setDiffBorrowAmount(amount);
  }, []);

  const onCollateralAmountChange = useCallback((amount: bigint) => {
    setDiffCollateralAmount(amount);
  }, []);

  if (!marketData) {
    return (
      <Box sx={{ padding: 2 }}>
        <Typography variant="h5" color="error">
          {t('market.notFound', 'Market not found')}
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ padding: '16px 0px' }}>
      {/* Market header — compact top bar */}
      <Paper sx={{ padding: '20px 24px', marginBottom: 3 }}>
        <Grid container alignItems="center" spacing={3}>
          {/* Token pair */}
          <Grid size={{ xs: 12, md: 4 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                {marketData.collateralAsset?.symbol && (
                  <TokenIcon
                    sx={{ width: '40px', height: '40px', display: 'flex', alignItems: 'center', zIndex: 1 }}
                    avatarProps={{ sx: { width: 38, height: 38 } }}
                    symbol={marketData.collateralAsset?.symbol}
                  />
                )}
                {marketData.loanAsset?.symbol && (
                  <TokenIcon
                    sx={{ width: '40px', height: '40px', display: 'flex', alignItems: 'center', ml: '-18px', zIndex: 2 }}
                    avatarProps={{ sx: { width: 38, height: 38 } }}
                    symbol={marketData.loanAsset?.symbol}
                  />
                )}
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', minWidth: 0, gap: 0.5 }}>
                <Typography variant="h3" component="span" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                  {marketData.collateralAsset?.symbol || 'N/A'}
                </Typography>
                {marketData.collateralAsset?.address && (
                  <Tooltip title={copySuccessMsg || t('common.copyAddress', 'Copy address')} placement="top">
                    <IconButton onClick={() => copyToClipboard(marketData.collateralAsset?.address || '')} sx={{ padding: '3px', flexShrink: 0 }}>
                      <ContentCopyIcon sx={{ fontSize: '16px', color: 'text.secondary' }} />
                    </IconButton>
                  </Tooltip>
                )}
                <Typography variant="h3" sx={{ display: 'inline', mx: 1, color: 'text.secondary' }}>
                  /
                </Typography>
                <Typography variant="h3" component="span" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                  {marketData.loanAsset?.symbol || 'N/A'}
                </Typography>
                {marketData.loanAsset?.address && (
                  <Tooltip title={copySuccessMsg || t('common.copyAddress', 'Copy address')} placement="top">
                    <IconButton onClick={() => copyToClipboard(marketData.loanAsset?.address || '')} sx={{ padding: '3px', flexShrink: 0 }}>
                      <ContentCopyIcon sx={{ fontSize: '16px', color: 'text.secondary' }} />
                    </IconButton>
                  </Tooltip>
                )}
              </Box>
            </Box>
          </Grid>

          {/* Market stats */}
          <Grid size={{ xs: 12, md: 8 }}>
            <Grid container spacing={1}>
              <Grid size={{ xs: 6, sm: 3 }}>
                <Stack spacing={0.5}>
                  <Typography variant="h4">{`${((marketData.state?.utilization || 0) * 100).toFixed(2)}%`}</Typography>
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {t('common.utilization', 'Utilization')}
                  </Typography>
                </Stack>
              </Grid>
              <Grid size={{ xs: 6, sm: 3 }}>
                <Stack spacing={0.5}>
                  <Typography variant="h4">{marketData.state.sizeUsd ? formatShortUSDS(marketData.state.sizeUsd) : 'n/a'}</Typography>
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {t('market.size', 'Market Size')}
                  </Typography>
                </Stack>
              </Grid>
              <Grid size={{ xs: 6, sm: 3 }}>
                <Stack spacing={0.5}>
                  <Typography variant="h4">
                    {marketData.state.totalLiquidityUsd ? formatShortUSDS(marketData.state.totalLiquidityUsd) : 'n/a'}
                  </Typography>
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {t('common.liquidity', 'Liquidity')}
                  </Typography>
                </Stack>
              </Grid>
              <Grid size={{ xs: 6, sm: 3 }}>
                <Stack spacing={0.5}>
                  <Typography variant="h4">
                    {marketData.state.dailyNetBorrowApy ? `${(marketData.state.dailyNetBorrowApy * 100).toFixed(2)}%` : 'n/a'}
                  </Typography>
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {t('market.borrowRate', 'Borrow Rate')}
                  </Typography>
                </Stack>
              </Grid>
            </Grid>
          </Grid>
        </Grid>
      </Paper>

      {/* Main content: forms left, position right (sticky) */}
      <Grid container spacing={3} alignItems="flex-start">
        {/* Left: action forms stacked */}
        <Grid size={{ xs: 12, md: 7 }}>
          <ActionFormsMain
            market={marketData}
            marketId={marketId}
            onBorrowAmountChange={onBorrowAmountChange}
            onCollateralAmountChange={onCollateralAmountChange}
          />
          <ActionFormsSecondary market={marketData} marketId={marketId} onBorrowAmountChange={() => {}} onLoanAmountChange={() => {}} />
        </Grid>

        {/* Right: position summary, sticky */}
        <Grid size={{ xs: 12, md: 5 }}>
          <Box sx={{ position: 'sticky', top: 'calc(var(--app-header-h, 64px) + 16px)' }}>
            {accrualPosition ? (
              <Paper sx={{ p: 3 }}>
                <Typography variant="overline" component="h3" color="text.secondary" sx={{ mb: 2.5 }}>
                  {t('market.yourPosition', 'Your Position')}
                </Typography>
                <Grid container spacing={2}>
                  {/* Stack metrics from md up so before/after values fit. */}
                  <Grid size={{ xs: 12, sm: 6, md: 12 }}>
                    <Card sx={positionMetricSx}>
                      <Stack spacing={'20px'}>
                        <Typography variant="h5" sx={{ fontWeight: 400, color: 'text.secondary' }}>
                          {t('market.loanOf', 'Loan ({symbol})', { symbol: marketData.loanAsset?.symbol ?? '' })}
                        </Typography>
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <Typography variant="h3" sx={{ color: isChanged ? 'text.secondary' : 'inherit' }}>
                            {accrualPosition.borrowAssets
                              ? parseFloat(formatUnits(accrualPosition.borrowAssets, marketData.loanAsset?.decimals || 18)).toFixed(4)
                              : '0'}
                          </Typography>
                          {isChanged && futurePosition && (
                            <>
                              <ArrowRightAlt sx={{ color: 'text.secondary' }} />
                              <Typography variant="h3">
                                {futurePosition?.borrowAssets
                                  ? futurePosition?.borrowAssets <= 0
                                    ? '0'
                                    : parseFloat(formatUnits(futurePosition?.borrowAssets, marketData.loanAsset?.decimals || 18)).toFixed(4)
                                  : '0'}
                              </Typography>
                            </>
                          )}
                        </Box>
                      </Stack>
                    </Card>
                  </Grid>

                  <Grid size={{ xs: 12, sm: 6, md: 12 }}>
                    <Card sx={positionMetricSx}>
                      <Stack spacing={'20px'}>
                        <Typography variant="h5" sx={{ fontWeight: 400, color: 'text.secondary' }}>
                          {t('market.collateralOf', 'Collateral ({symbol})', { symbol: marketData.collateralAsset?.symbol ?? '' })}
                        </Typography>
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <Typography variant="h3" sx={{ color: isChanged ? 'text.secondary' : 'inherit' }}>
                            {accrualPosition.collateral
                              ? parseFloat(formatUnits(accrualPosition.collateral, marketData.collateralAsset?.decimals || 18)).toFixed(4)
                              : '0'}
                          </Typography>
                          {isChanged && futurePosition && (
                            <>
                              <ArrowRightAlt sx={{ color: 'text.secondary' }} />
                              <Typography variant="h3">
                                {futurePosition?.collateral
                                  ? futurePosition?.collateral <= 0
                                    ? '0'
                                    : parseFloat(
                                        formatUnits(futurePosition?.collateral, marketData.collateralAsset?.decimals || 18)
                                      ).toFixed(4)
                                  : '0'}
                              </Typography>
                            </>
                          )}
                        </Box>
                      </Stack>
                    </Card>
                  </Grid>

                  <Grid size={{ xs: 12, sm: 6, md: 12 }}>
                    <Card sx={positionMetricSx}>
                      <Stack spacing={'20px'}>
                        <Typography variant="h5" sx={{ fontWeight: 400, color: 'text.secondary' }}>
                          {t('market.ltvPercent', 'LTV (%)')}
                        </Typography>
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <Typography variant="h3" sx={{ color: isChanged ? 'text.secondary' : 'inherit' }}>
                            {accrualPosition.ltv ? (parseFloat(formatUnits(accrualPosition?.ltv, 18)) * 100).toFixed(2) : '0'}
                          </Typography>
                          {isChanged && futurePosition && (
                            <>
                              <ArrowRightAlt sx={{ color: 'text.secondary' }} />
                              <Typography variant="h3">
                                {futurePosition?.ltv
                                  ? futurePosition?.ltv <= 0
                                    ? '0'
                                    : (parseFloat(formatUnits(futurePosition?.ltv, 18)) * 100).toFixed(2)
                                  : '0'}
                              </Typography>
                            </>
                          )}
                        </Box>
                      </Stack>
                    </Card>
                  </Grid>

                  <Grid size={{ xs: 12, sm: 6, md: 12 }}>
                    <Card sx={positionMetricSx}>
                      <Stack spacing={'20px'}>
                        <Typography variant="h5" sx={{ fontWeight: 400, color: 'text.secondary' }}>
                          LLTV
                        </Typography>
                        <Typography variant="h3">
                          {formatLLTV(marketData.lltv) ? formatLLTV(marketData.lltv)?.toFixed(2) + '%' : 'n/a'}
                        </Typography>
                      </Stack>
                    </Card>
                  </Grid>
                </Grid>
              </Paper>
            ) : (
              <Paper sx={{ p: 3 }}>
                <Typography variant="overline" component="h3" color="text.secondary" sx={{ mb: 2 }}>
                  {t('market.yourPosition', 'Your Position')}
                </Typography>
                <Divider sx={{ mb: 2 }} />
                <Typography variant="body1" sx={{ color: 'text.secondary' }}>
                  {t('market.noPosition', 'You have no open position in this market.')}
                </Typography>
              </Paper>
            )}
          </Box>
        </Grid>
      </Grid>
    </Box>
  );
}

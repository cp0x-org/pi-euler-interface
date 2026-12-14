import Box from '@mui/material/Box';
import { Typography, Paper, Tabs, Tab } from '@mui/material';
import React, { useState } from 'react';
import { MarketInterface } from 'types/market';
import { TabPanel, AddTab, BorrowTab, RepayTab, WithdrawCollateralTab } from './components';
import useTranslate from 'hooks/useTranslate';

interface MarketProps {
  market?: MarketInterface;
  marketId?: string;
  onPositionUpdate?: () => void;
  onBorrowAmountChange: (amount: bigint) => void;
  onCollateralAmountChange: (amount: bigint) => void;
}

export default function ActionFormsMain(props: MarketProps) {
  const t = useTranslate();
  const marketId = props.marketId;
  const market = props.market;
  const [tabValue, setTabValue] = useState(0);

  const handleTabChange = (event: React.SyntheticEvent, newValue: number) => {
    setTabValue(newValue);
    props.onBorrowAmountChange(0n);
    props.onCollateralAmountChange(0n);
  };

  if (!marketId || !market) {
    return (
      <Box sx={{ padding: 2 }}>
        <Typography variant="h5" color="error">
          {t('market.notFound', 'Market not found')}
        </Typography>
      </Box>
    );
  }

  return (
    <Paper sx={{ mb: 3, p: { xs: 1.5, sm: 2 } }}>
      <Tabs
        value={tabValue}
        onChange={handleTabChange}
        variant="fullWidth"
        sx={{
          '& .MuiTab-root': {
            minWidth: 0,
            px: 1.5,
            fontSize: 'var(--t-body-size)'
          }
        }}
      >
        <Tab label={t('market.tab.addCollateral', 'Add Collateral')} />
        <Tab label={t('common.borrow', 'Borrow')} />
        <Tab label={t('common.repay', 'Repay')} />
        <Tab label={t('market.tab.withdrawCollateral', 'Withdraw Collateral')} />
      </Tabs>

      <TabPanel value={tabValue} index={0} sx={{ mt: 1 }}>
        <AddTab
          market={market}
          marketId={marketId}
          onSuccess={props.onPositionUpdate}
          onBorrowAmountChange={props.onBorrowAmountChange}
          onCollateralAmountChange={props.onCollateralAmountChange}
        />
      </TabPanel>

      {/* Borrow Tab */}
      <TabPanel value={tabValue} index={1} sx={{ mt: 1 }}>
        <BorrowTab
          market={market}
          onSuccess={props.onPositionUpdate}
          onBorrowAmountChange={props.onBorrowAmountChange}
          onCollateralAmountChange={props.onCollateralAmountChange}
        />
      </TabPanel>

      {/* Repay Tab */}
      <TabPanel value={tabValue} index={2} sx={{ mt: 1 }}>
        <RepayTab
          market={market}
          marketId={marketId}
          onSuccess={props.onPositionUpdate}
          onBorrowAmountChange={props.onBorrowAmountChange}
          onCollateralAmountChange={props.onCollateralAmountChange}
        />
      </TabPanel>

      {/* Withdraw Tab */}
      <TabPanel value={tabValue} index={3} sx={{ mt: 1 }}>
        <WithdrawCollateralTab
          market={market}
          marketId={marketId}
          onSuccess={props.onPositionUpdate}
          onBorrowAmountChange={props.onBorrowAmountChange}
          onCollateralAmountChange={props.onCollateralAmountChange}
        />
      </TabPanel>
    </Paper>
  );
}

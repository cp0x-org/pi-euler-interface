import { Box, styled } from '@mui/material';

export const StyledCard = styled(Box)(({ theme }) => ({
  padding: theme.spacing(4),
  minHeight: 64,
  overflow: 'hidden',
  borderRadius: 'var(--r-card)',
  maxWidth: 400,
  width: '100%',
  margin: '0 auto',
  backgroundColor: 'var(--surface1)',
  boxShadow: 'var(--sh-card)'
}));

import { Button, styled } from '@mui/material';

export const PercentButton = styled(Button)({
  flex: '1 1 0%',
  minWidth: 0,
  paddingInline: 4,
  fontSize: 'var(--t-small-size)',
  backgroundColor: 'var(--surface2)',
  '&[aria-pressed="true"], &[aria-pressed="true"]:hover': {
    color: 'var(--ink)',
    backgroundColor: 'var(--accent-bg)',
    boxShadow: 'inset 0 0 0 1px var(--accent-border)'
  }
});

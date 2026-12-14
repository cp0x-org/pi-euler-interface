import { styled } from '@mui/material/styles';
import { TextField } from '@mui/material';

export const CustomInput = styled(TextField)({
  '& .MuiInputBase-root': {
    fontSize: 'var(--t-amount-size)',
    fontWeight: 'var(--t-amount-weight)',
    letterSpacing: 'var(--t-amount-tracking)'
  },
  '& .MuiInputBase-input::placeholder': { color: 'var(--dim)', fontWeight: 400 }
});

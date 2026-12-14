import { useContext } from 'react';
import { IntlContext } from 'react-intl';

// material-ui
import LinearProgress from '@mui/material/LinearProgress';
import Box from '@mui/material/Box';

// ==============================|| LOADER ||============================== //

export default function Loader() {
  const intl = useContext(IntlContext);

  return (
    <Box sx={{ position: 'fixed', top: 0, left: 0, zIndex: 1301, width: '100%' }}>
      <LinearProgress
        color="primary"
        aria-label={intl?.formatMessage({ id: 'loading' }) ?? 'Loading'}
        sx={{ bgcolor: 'var(--ring-track)', '& .MuiLinearProgress-bar': { bgcolor: 'var(--muted)' } }}
      />
    </Box>
  );
}

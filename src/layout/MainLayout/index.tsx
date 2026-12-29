import { useEffect, useLayoutEffect, useRef, type MouseEvent } from 'react';
import { matchPath, Outlet, useHref, useLocation, useNavigate } from 'react-router-dom';
import { AppShell } from '@cp0x/pi-ui';
// The top menu of cp0x.com, the same in every cp0x interface: registers <cp0x-site-menu>.
import '@cp0x/site-menu';
import type {} from '@cp0x/site-menu/react';

import { styled, useTheme } from '@mui/material/styles';
import useMediaQuery from '@mui/material/useMediaQuery';
import Container from '@mui/material/Container';
import Box from '@mui/material/Box';
import Tabs from '@mui/material/Tabs';
import Tab from '@mui/material/Tab';

import { donate, footerLinks, socials } from './Footer';
import ConnectButtonCustom from 'components/ConnectButtonCustom';
import LanguageSwitcher from 'components/LanguageSwitcher';
import Loader from 'ui-component/Loader';
import Breadcrumbs from 'ui-component/extended/Breadcrumbs';
import useConfig from 'hooks/useConfig';
import useTranslate from 'hooks/useTranslate';
import { handlerDrawerOpen, useGetMenuMaster } from 'api/menu';
import './MainLayout.css';

const SectionTab = styled(Tab)({
  fontSize: 'var(--t-nav-size)',
  fontWeight: 600,
  whiteSpace: 'nowrap',
  textTransform: 'none',
  minWidth: 0,
  maxWidth: 'none',
  paddingInline: 'clamp(12px, 3vw, 24px)',
  color: 'var(--muted)',
  '@media (max-width: 599.95px)': {
    fontSize: 'var(--t-body-size)',
    paddingInline: 'clamp(8px, 2.5vw, 24px)'
  },
  '&.Mui-selected, &.Mui-selected:hover': {
    color: 'var(--ink)',
    backgroundColor: 'var(--accent-bg)'
  }
});

const MAIN_CONTENT_ID = 'main-content';

export default function MainLayout() {
  const theme = useTheme();
  const t = useTranslate();
  const downMD = useMediaQuery(theme.breakpoints.down('md'));

  const { miniDrawer, i18n } = useConfig();
  const { menuMasterLoading } = useGetMenuMaster();
  const shellRef = useRef<HTMLDivElement>(null);

  const tabs = [
    { label: t('nav.portfolio', 'Portfolio'), path: 'portfolio', iconPosition: 'top' },
    { label: t('nav.explore', 'Explore'), path: 'explore', iconPosition: 'top' },
    { label: t('nav.earn', 'Earn'), path: 'earn', iconPosition: 'top' },
    { label: t('nav.lend', 'Lend'), path: 'lend', iconPosition: 'top' },
    { label: t('nav.borrow', 'Borrow'), path: 'borrow', iconPosition: 'top' }
  ];

  const navigate = useNavigate();
  const location = useLocation();
  const isHome = location.pathname === '/' || matchPath('/explore', location.pathname) !== null;
  const homeHref = useHref('/');
  const currentTabIndex = tabs.findIndex((tab) => location.pathname.includes(tab.path));

  const localizedFooterLinks = footerLinks.map(({ href, label, labelId }) => ({
    href,
    label: labelId === undefined ? label : t(labelId, label),
    newTab: /^https?:/.test(href)
  }));
  const socialLinks = socials.map(({ labelId, label, ...social }) => ({ ...social, label: t(labelId, label) }));

  const handleShellClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>('a[href]');
    const header = link?.closest('header');
    if (!link || header?.parentElement?.parentElement !== event.currentTarget) return;

    if (
      link.getAttribute('href') !== homeHref ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    event.preventDefault();
    navigate('/', { replace: isHome && location.search === '' && location.hash === '' });
  };

  useEffect(() => {
    window.history.scrollRestoration = 'manual';
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  useEffect(() => {
    handlerDrawerOpen(!miniDrawer);
  }, [miniDrawer]);

  useEffect(() => {
    downMD && handlerDrawerOpen(false);
  }, [downMD]);

  useLayoutEffect(() => {
    if (menuMasterLoading) return;
    const header = shellRef.current?.querySelector<HTMLElement>(':scope > div > header');
    if (!header) return;

    const rootStyle = document.documentElement.style;
    const updateHeaderHeight = () => rootStyle.setProperty('--app-header-h', `${header.offsetHeight}px`);
    updateHeaderHeight();

    const resizeObserver = new ResizeObserver(updateHeaderHeight);
    resizeObserver.observe(header, { box: 'border-box' });

    return () => {
      resizeObserver.disconnect();
      rootStyle.removeProperty('--app-header-h');
    };
  }, [menuMasterLoading]);

  if (menuMasterLoading) return <Loader />;

  return (
    <div ref={shellRef} className="euler-shell" onClick={handleShellClick}>
      <AppShell
        product="Euler"
        homeHref={homeHref}
        // The short header of the site menu: cp0x, Permissionless Interfaces and More.
        menu={<cp0x-site-menu locale={i18n} compact />}
        labels={{
          menu: t('site.openMenu', 'Open site menu'),
          closeMenu: t('site.closeMenu', 'Close site menu'),
          nav: t('site.linksLabel', 'cp0x site links'),
          copied: t('common.copied', 'Copied'),
          copyFailed: t('common.addressCopyFailed', 'Failed to copy address'),
          copyAddress: (label) => t('common.copyLabelAddress', 'Copy {label} address', { label })
        }}
        actions={
          <>
            <LanguageSwitcher />
            <ConnectButtonCustom chainStatus="icon" />
          </>
        }
        donate={donate}
        socials={socialLinks}
        footerLinks={localizedFooterLinks}
      >
        <Container data-ui="page" maxWidth="lg" sx={{ pt: 2, pb: 4 }}>
          <Breadcrumbs card={false} sx={{ boxShadow: 'none' }} />
          <Box component="nav" aria-label={t('nav.sections', 'App sections')}>
            <Tabs
              value={currentTabIndex === -1 ? false : currentTabIndex}
              centered
              sx={{
                width: 'fit-content',
                maxWidth: '100%',
                mx: 'auto',
                // Wrap the tabs so every section stays visible at larger text sizes.
                '& .MuiTabs-list': { flexWrap: 'wrap', justifyContent: 'center' }
              }}
            >
              {tabs.map((tab, index) => (
                <SectionTab
                  key={tab.path}
                  label={tab.label}
                  aria-label={t('nav.sectionLabel', '{section} section', { section: tab.label })}
                  aria-controls={MAIN_CONTENT_ID}
                  onClick={() => {
                    const tabPath = `/${tab.path}`;
                    if (currentTabIndex === index) {
                      navigate(tabPath, { replace: true, state: { refresh: Date.now() } });
                    } else {
                      navigate(tabPath);
                    }
                  }}
                />
              ))}
            </Tabs>
          </Box>
          <Box id={MAIN_CONTENT_ID} sx={{ pt: 3 }}>
            <Outlet />
          </Box>
        </Container>
      </AppShell>
    </div>
  );
}

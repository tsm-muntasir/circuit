import { Suspense, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router';
import { useT } from '../../i18n';
import { useFavoritesStore } from '../../features/favorites/favoritesStore';
import { VerifyEmailBanner } from '../../features/auth/components/VerifyEmailBanner';
import { PageErrorBoundary } from '../common/PageErrorBoundary';
import { useApplyTheme } from '../../hooks/useApplyTheme';
import { useProgressSync } from '../../features/learning/sync';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useAuthStore } from '../../stores/authStore';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import './AppShell.css';

const WIDE_SCREEN = '(min-width: 768px)';

/** Shown while a page's code is fetched on its first visit. */
function PageLoading() {
  const t = useT();
  return (
    <p className="p-4 text-secondary" role="status">
      {t('shell.loading')}
    </p>
  );
}

/** Top bar, sidebar and main workspace. Pages render in the <Outlet />. */
export function AppShell() {
  const t = useT();
  useApplyTheme();
  useProgressSync();
  const location = useLocation();
  const signedIn = useAuthStore((s) => s.status === 'signedIn');
  // The signed-in user's favourites are loaded once, and dropped when they sign out.
  useEffect(() => {
    if (signedIn) void useFavoritesStore.getState().load();
    else useFavoritesStore.getState().clear();
  }, [signedIn]);
  // Ask once whether the refresh cookie still holds a session, so a reload keeps the user signed in.
  useEffect(() => {
    void useAuthStore.getState().bootstrap();
  }, []);
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const wide = useMediaQuery(WIDE_SCREEN);

  const toggleSidebar = (): void => {
    if (wide) setCollapsed((value) => !value);
    else setDrawerOpen((value) => !value);
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        {t('shell.skip')}
      </a>
      <TopBar navExpanded={wide ? !collapsed : drawerOpen} onToggleSidebar={toggleSidebar} />
      <VerifyEmailBanner />
      <div className="app-shell__body">
        <Sidebar collapsed={collapsed} open={drawerOpen} onNavigate={() => setDrawerOpen(false)} />
        <main id="main-content" className="app-shell__main" tabIndex={-1}>
          <PageErrorBoundary resetKey={location.pathname}>
            <Suspense fallback={<PageLoading />}>
              <Outlet />
            </Suspense>
          </PageErrorBoundary>
        </main>
      </div>
    </div>
  );
}

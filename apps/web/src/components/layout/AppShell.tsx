import { useState } from 'react';
import { Outlet } from 'react-router';
import { useApplyTheme } from '../../hooks/useApplyTheme';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import './AppShell.css';

const WIDE_SCREEN = '(min-width: 768px)';

/** Top bar, sidebar and main workspace. Pages render in the <Outlet />. */
export function AppShell() {
  useApplyTheme();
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
        Skip to main content
      </a>
      <TopBar navExpanded={wide ? !collapsed : drawerOpen} onToggleSidebar={toggleSidebar} />
      <div className="app-shell__body">
        <Sidebar collapsed={collapsed} open={drawerOpen} onNavigate={() => setDrawerOpen(false)} />
        <main id="main-content" className="app-shell__main" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}

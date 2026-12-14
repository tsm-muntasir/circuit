import { NavLink } from 'react-router';
import { useT } from '../../i18n';
import { NAV_ITEMS } from './navItems';
import './Sidebar.css';

interface SidebarProps {
  collapsed: boolean;
  /** Mobile drawer state. Ignored on wide screens. */
  open: boolean;
  onNavigate: () => void;
}

export function Sidebar({ collapsed, open, onNavigate }: SidebarProps) {
  const t = useT();
  const className = ['sidebar', collapsed ? 'sidebar--collapsed' : '', open ? 'sidebar--open' : '']
    .filter(Boolean)
    .join(' ');

  return (
    <nav id="main-nav" className={className} aria-label={t('nav.main')}>
      <ul className="sidebar__list">
        {NAV_ITEMS.map((item) => (
          <li key={item.path}>
            <NavLink
              to={item.path}
              end={item.path === '/'}
              className={({ isActive }) =>
                isActive ? 'sidebar__link sidebar__link--active' : 'sidebar__link'
              }
              onClick={onNavigate}
              title={collapsed ? t(item.labelKey) : undefined}
            >
              <i className={`bi bi-${item.icon} sidebar__icon`} aria-hidden="true" />
              <span className="sidebar__label">{t(item.labelKey)}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

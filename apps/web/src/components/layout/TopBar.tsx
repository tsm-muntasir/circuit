import Dropdown from 'react-bootstrap/Dropdown';
import { Link, useNavigate } from 'react-router';
import { useT } from '../../i18n';
import { useCloudProjectStore } from '../../features/projects/store/cloudProjectStore';
import { useAuthStore } from '../../stores/authStore';
import { ThemeSwitcher } from './ThemeSwitcher';
import './TopBar.css';

interface TopBarProps {
  /** Whether the navigation is currently shown in full (wide: not collapsed, narrow: drawer open). */
  navExpanded: boolean;
  onToggleSidebar: () => void;
}

/** The signed-in user's menu, or a sign-in link. */
function UserMenu() {
  const t = useT();
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);
  const navigate = useNavigate();
  if (status !== 'signedIn' || user === null) {
    return status === 'unknown' ? null : (
      <Link to="/signin" className="btn btn-sm btn-outline-primary">
        {t('shell.signIn')}
      </Link>
    );
  }
  return (
    <Dropdown align="end">
      <Dropdown.Toggle
        size="sm"
        variant="outline-secondary"
        id="user-menu"
        aria-label={t('shell.accountMenu', { name: user.displayName })}
      >
        <i className="bi bi-person-circle" aria-hidden="true" />{' '}
        <span className="d-none d-lg-inline">{user.displayName}</span>
      </Dropdown.Toggle>
      <Dropdown.Menu>
        <Dropdown.Header>{user.email}</Dropdown.Header>
        <Dropdown.Item as={Link} to="/projects">
          {t('nav.projects')}
        </Dropdown.Item>
        <Dropdown.Item as={Link} to="/settings">
          {t('nav.settings')}
        </Dropdown.Item>
        <Dropdown.Divider />
        <Dropdown.Item
          as="button"
          onClick={() => {
            void signOut().then(() => navigate('/'));
          }}
        >
          {t('shell.signOut')}
        </Dropdown.Item>
      </Dropdown.Menu>
    </Dropdown>
  );
}

/** Top navigation (docs/06 section 2). Search is a placeholder until its feature exists; it is disabled and says so. */
export function TopBar({ navExpanded, onToggleSidebar }: TopBarProps) {
  const t = useT();
  const project = useCloudProjectStore((s) => s.project);
  return (
    <header className="topbar">
      <button
        type="button"
        className="btn btn-sm btn-outline-secondary topbar__menu"
        onClick={onToggleSidebar}
        aria-controls="main-nav"
        aria-expanded={navExpanded}
        aria-label={t('shell.toggleNav')}
      >
        <i className="bi bi-list" aria-hidden="true" />
      </button>

      <Link to="/" className="topbar__brand">
        <i className="bi bi-lightning-charge-fill" aria-hidden="true" />
        <span>{t('app.name')}</span>
      </Link>

      <div className="topbar__search">
        <label className="visually-hidden" htmlFor="global-search">
          {t('shell.searchLabel')}
        </label>
        <input
          id="global-search"
          type="search"
          className="form-control form-control-sm"
          placeholder={t('shell.searchSoon')}
          disabled
        />
      </div>

      <span className="topbar__project text-secondary">
        {project === null ? (
          t('shell.noProject')
        ) : (
          <>
            <i className="bi bi-cloud" aria-hidden="true" /> {project.name}
          </>
        )}
      </span>

      <ThemeSwitcher />

      <UserMenu />
    </header>
  );
}

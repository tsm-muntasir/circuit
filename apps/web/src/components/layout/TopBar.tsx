import Dropdown from 'react-bootstrap/Dropdown';
import { Link, useNavigate } from 'react-router';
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
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);
  const navigate = useNavigate();
  if (status !== 'signedIn' || user === null) {
    return status === 'unknown' ? null : (
      <Link to="/signin" className="btn btn-sm btn-outline-primary">
        Sign in
      </Link>
    );
  }
  return (
    <Dropdown align="end">
      <Dropdown.Toggle
        size="sm"
        variant="outline-secondary"
        id="user-menu"
        aria-label={`Account menu for ${user.displayName}`}
      >
        <i className="bi bi-person-circle" aria-hidden="true" />{' '}
        <span className="d-none d-lg-inline">{user.displayName}</span>
      </Dropdown.Toggle>
      <Dropdown.Menu>
        <Dropdown.Header>{user.email}</Dropdown.Header>
        <Dropdown.Item as={Link} to="/projects">
          My Projects
        </Dropdown.Item>
        <Dropdown.Item as={Link} to="/settings">
          Settings
        </Dropdown.Item>
        <Dropdown.Divider />
        <Dropdown.Item
          as="button"
          onClick={() => {
            void signOut().then(() => navigate('/'));
          }}
        >
          Sign out
        </Dropdown.Item>
      </Dropdown.Menu>
    </Dropdown>
  );
}

/** Top navigation (docs/06 section 2). Search is a placeholder until its feature exists; it is disabled and says so. */
export function TopBar({ navExpanded, onToggleSidebar }: TopBarProps) {
  const project = useCloudProjectStore((s) => s.project);
  return (
    <header className="topbar">
      <button
        type="button"
        className="btn btn-sm btn-outline-secondary topbar__menu"
        onClick={onToggleSidebar}
        aria-controls="main-nav"
        aria-expanded={navExpanded}
        aria-label="Toggle navigation"
      >
        <i className="bi bi-list" aria-hidden="true" />
      </button>

      <Link to="/" className="topbar__brand">
        <i className="bi bi-lightning-charge-fill" aria-hidden="true" />
        <span>EEE Circuit Studio</span>
      </Link>

      <div className="topbar__search">
        <label className="visually-hidden" htmlFor="global-search">
          Search
        </label>
        <input
          id="global-search"
          type="search"
          className="form-control form-control-sm"
          placeholder="Search (available in a later release)"
          disabled
        />
      </div>

      <span className="topbar__project text-secondary">
        {project === null ? (
          'No project open'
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

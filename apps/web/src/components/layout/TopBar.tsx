import { Link } from 'react-router';
import { ThemeSwitcher } from './ThemeSwitcher';
import './TopBar.css';

interface TopBarProps {
  /** Whether the navigation is currently shown in full (wide: not collapsed, narrow: drawer open). */
  navExpanded: boolean;
  onToggleSidebar: () => void;
}

/**
 * Top navigation (docs/06 section 2). Search, the project name and the profile menu are
 * placeholders until their features exist; they are disabled and say so, not faked.
 */
export function TopBar({ navExpanded, onToggleSidebar }: TopBarProps) {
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

      <span className="topbar__project text-secondary">No project open</span>

      <ThemeSwitcher />

      <button
        type="button"
        className="btn btn-sm btn-outline-secondary"
        disabled
        title="Accounts arrive in Phase 7"
        aria-label="User profile (available after accounts are added)"
      >
        <i className="bi bi-person-circle" aria-hidden="true" />
      </button>
    </header>
  );
}

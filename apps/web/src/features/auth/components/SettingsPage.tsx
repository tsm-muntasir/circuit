import { PASSWORD_MIN_LENGTH, SYMBOL_STANDARDS, THEMES } from '@eee/schemas';
import type { User } from '@eee/schemas';
import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { ApiError, api, errorMessage } from '../../../services/apiClient';
import { useAuthStore } from '../../../stores/authStore';
import { useThemeStore } from '../../../stores/themeStore';
import { downloadText } from '../../designer/services/documentStorage';
import { EmailPanel, SessionsPanel } from './EmailAndSessions';

const THEME_LABELS: Record<(typeof THEMES)[number], string> = {
  system: 'Match the system',
  light: 'Light',
  dark: 'Dark',
};

function Feedback({ error, notice }: { error: string | null; notice: string | null }) {
  return (
    <>
      {error !== null && (
        <div className="alert alert-danger py-1 small" role="alert">
          {error}
        </div>
      )}
      {notice !== null && (
        <div className="alert alert-success py-1 small" role="status">
          {notice}
        </div>
      )}
    </>
  );
}

function Profile({ user }: { user: User }) {
  const id = useId();
  const setUser = useAuthStore((s) => s.setUser);
  const [displayName, setDisplayName] = useState(user.displayName);
  const [institution, setInstitution] = useState(user.institution ?? '');
  const [theme, setTheme] = useState(user.theme);
  const [symbolStandard, setSymbolStandard] = useState(user.symbolStandard);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const updated = await api.updateProfile({
        displayName,
        institution: institution.trim() === '' ? null : institution,
        theme,
        symbolStandard,
      });
      setUser(updated);
      useThemeStore.getState().setPreference(updated.theme);
      setNotice('Saved.');
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? (caught.problem?.errors?.[0]?.message ?? caught.message)
          : errorMessage(caught),
      );
    }
  };

  return (
    <section className="panel mb-3" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="h6">
        Profile
      </h2>
      <p className="small text-secondary">Signed in as {user.email}.</p>
      <form onSubmit={(event) => void save(event)} noValidate>
        <div className="mb-2">
          <label className="form-label small" htmlFor={`${id}-name`}>
            Name
          </label>
          <input
            id={`${id}-name`}
            className="form-control form-control-sm"
            value={displayName}
            autoComplete="name"
            onChange={(e) => setDisplayName(e.target.value)}
          />
        </div>
        <div className="mb-2">
          <label className="form-label small" htmlFor={`${id}-institution`}>
            School or university <span className="text-secondary">(optional)</span>
          </label>
          <input
            id={`${id}-institution`}
            className="form-control form-control-sm"
            value={institution}
            autoComplete="organization"
            onChange={(e) => setInstitution(e.target.value)}
          />
        </div>
        <div className="row g-2 mb-3">
          <div className="col-6">
            <label className="form-label small" htmlFor={`${id}-theme`}>
              Theme
            </label>
            <select
              id={`${id}-theme`}
              className="form-select form-select-sm"
              value={theme}
              onChange={(e) => setTheme(e.target.value as User['theme'])}
            >
              {THEMES.map((t) => (
                <option key={t} value={t}>
                  {THEME_LABELS[t]}
                </option>
              ))}
            </select>
          </div>
          <div className="col-6">
            <label className="form-label small" htmlFor={`${id}-symbols`}>
              Schematic symbols
            </label>
            <select
              id={`${id}-symbols`}
              className="form-select form-select-sm"
              value={symbolStandard}
              onChange={(e) => setSymbolStandard(e.target.value as User['symbolStandard'])}
            >
              {SYMBOL_STANDARDS.map((s) => (
                <option key={s} value={s}>
                  {s === 'ANSI' ? 'ANSI (zig-zag resistor)' : 'IEC (box resistor)'}
                </option>
              ))}
            </select>
          </div>
        </div>
        <Feedback error={error} notice={notice} />
        <button type="submit" className="btn btn-sm btn-primary">
          Save profile
        </button>
      </form>
    </section>
  );
}

function ChangePassword() {
  const id = useId();
  const setUser = useAuthStore((s) => s.setUser);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (next.length < PASSWORD_MIN_LENGTH) {
      setError(`The new password needs at least ${PASSWORD_MIN_LENGTH} characters.`);
      return;
    }
    try {
      const session = await api.changePassword(current, next);
      setUser(session.user);
      setCurrent('');
      setNext('');
      setNotice('Password changed. You have been signed out everywhere else.');
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? (caught.fieldError('currentPassword') ??
              caught.fieldError('newPassword') ??
              caught.message)
          : errorMessage(caught),
      );
    }
  };

  return (
    <section className="panel mb-3" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="h6">
        Password
      </h2>
      <form onSubmit={(event) => void submit(event)} noValidate>
        <div className="mb-2">
          <label className="form-label small" htmlFor={`${id}-current`}>
            Current password
          </label>
          <input
            id={`${id}-current`}
            type="password"
            className="form-control form-control-sm"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        </div>
        <div className="mb-3">
          <label className="form-label small" htmlFor={`${id}-new`}>
            New password
          </label>
          <input
            id={`${id}-new`}
            type="password"
            className="form-control form-control-sm"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
          />
          <div className="form-text">
            At least {PASSWORD_MIN_LENGTH} characters. Changing it signs you out on every other
            device.
          </div>
        </div>
        <Feedback error={error} notice={notice} />
        <button type="submit" className="btn btn-sm btn-primary">
          Change password
        </button>
      </form>
    </section>
  );
}

function YourData() {
  const id = useId();
  const navigate = useNavigate();
  const sessionEnded = useAuthStore((s) => s.sessionEnded);
  const [password, setPassword] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const exportData = async (): Promise<void> => {
    setError(null);
    try {
      const data = await api.exportAccount();
      downloadText(
        'eee-circuit-studio-account.json',
        JSON.stringify(data, null, 2),
        'application/json',
      );
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  const remove = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setError(null);
    try {
      await api.deleteAccount(password);
      sessionEnded();
      void navigate('/', { replace: true });
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? (caught.fieldError('password') ?? caught.message)
          : errorMessage(caught),
      );
    }
  };

  return (
    <section className="panel" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="h6">
        Your data
      </h2>
      <p className="small">
        Download everything stored about you: your profile, projects with their versions, folders,
        learning progress and practice answers.
      </p>
      <button
        type="button"
        className="btn btn-sm btn-outline-secondary mb-3"
        onClick={() => void exportData()}
      >
        <i className="bi bi-download" aria-hidden="true" /> Download my data
      </button>
      <h3 className="h6 text-danger">Delete the account</h3>
      {!confirming ? (
        <button
          type="button"
          className="btn btn-sm btn-outline-danger"
          onClick={() => setConfirming(true)}
        >
          Delete my account…
        </button>
      ) : (
        <form onSubmit={(event) => void remove(event)} noValidate>
          <p className="small">
            You are signed out everywhere and can no longer sign in. Your projects are no longer
            available, and everything is erased after 30 days. Download your data first if you want
            a copy.
          </p>
          <label className="form-label small" htmlFor={`${id}-password`}>
            Enter your password to confirm
          </label>
          <input
            id={`${id}-password`}
            type="password"
            className="form-control form-control-sm mb-2"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <div className="d-flex gap-2">
            <button type="submit" className="btn btn-sm btn-danger">
              Delete my account
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              onClick={() => setConfirming(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      <div className="mt-2">
        <Feedback error={error} notice={null} />
      </div>
    </section>
  );
}

/** Settings (docs/05 section 3.2): profile, password, data export and account deletion. */
export function SettingsPage() {
  const user = useAuthStore((s) => s.user);
  if (user === null) return null;
  return (
    <div style={{ maxWidth: '40rem' }}>
      <h1 className="h4 mb-3">Settings</h1>
      <Profile user={user} />
      <EmailPanel user={user} />
      <ChangePassword />
      <SessionsPanel />
      <YourData />
    </div>
  );
}

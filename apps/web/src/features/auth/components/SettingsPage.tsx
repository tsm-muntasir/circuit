import { PASSWORD_MIN_LENGTH, SYMBOL_STANDARDS, THEMES } from '@eee/schemas';
import type { User } from '@eee/schemas';
import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { CHOOSABLE_LOCALES, LOCALES } from '../../../i18n/locales';
import { useLocaleStore, useT } from '../../../i18n';
import type { MessageKey } from '../../../i18n';
import { ApiError, api, errorMessage } from '../../../services/apiClient';
import { useAuthStore } from '../../../stores/authStore';
import { useThemeStore } from '../../../stores/themeStore';
import { downloadText } from '../../designer/services/documentStorage';
import { EmailPanel, SessionsPanel } from './EmailAndSessions';

const THEME_LABELS: Record<(typeof THEMES)[number], MessageKey> = {
  system: 'settings.theme.system',
  light: 'settings.theme.light',
  dark: 'settings.theme.dark',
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
  const t = useT();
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
      setNotice(t('settings.saved'));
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
        {t('settings.profile')}
      </h2>
      <p className="small text-secondary">{t('settings.signedInAs', { email: user.email })}</p>
      <form onSubmit={(event) => void save(event)} noValidate>
        <div className="mb-2">
          <label className="form-label small" htmlFor={`${id}-name`}>
            {t('settings.name')}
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
            {t('settings.institution')}{' '}
            <span className="text-secondary">{t('designer.props.optional')}</span>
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
              {t('settings.theme')}
            </label>
            <select
              id={`${id}-theme`}
              className="form-select form-select-sm"
              value={theme}
              onChange={(e) => setTheme(e.target.value as User['theme'])}
            >
              {THEMES.map((choice) => (
                <option key={choice} value={choice}>
                  {t(THEME_LABELS[choice])}
                </option>
              ))}
            </select>
          </div>
          <div className="col-6">
            <label className="form-label small" htmlFor={`${id}-symbols`}>
              {t('settings.symbols')}
            </label>
            <select
              id={`${id}-symbols`}
              className="form-select form-select-sm"
              value={symbolStandard}
              onChange={(e) => setSymbolStandard(e.target.value as User['symbolStandard'])}
            >
              {SYMBOL_STANDARDS.map((s) => (
                <option key={s} value={s}>
                  {s === 'ANSI' ? t('settings.symbols.ansi') : t('settings.symbols.iec')}
                </option>
              ))}
            </select>
          </div>
        </div>
        <Feedback error={error} notice={notice} />
        <button type="submit" className="btn btn-sm btn-primary">
          {t('settings.saveProfile')}
        </button>
      </form>
    </section>
  );
}

function ChangePassword() {
  const t = useT();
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
      setError(t('settings.password.short', { min: PASSWORD_MIN_LENGTH }));
      return;
    }
    try {
      const session = await api.changePassword(current, next);
      setUser(session.user);
      setCurrent('');
      setNext('');
      setNotice(t('settings.password.changed'));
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
        {t('settings.password')}
      </h2>
      <form onSubmit={(event) => void submit(event)} noValidate>
        <div className="mb-2">
          <label className="form-label small" htmlFor={`${id}-current`}>
            {t('settings.password.current')}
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
            {t('settings.password.new')}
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
            {t('settings.password.hint', { min: PASSWORD_MIN_LENGTH })}
          </div>
        </div>
        <Feedback error={error} notice={notice} />
        <button type="submit" className="btn btn-sm btn-primary">
          {t('settings.password.submit')}
        </button>
      </form>
    </section>
  );
}

function YourData() {
  const t = useT();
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
        {t('settings.data')}
      </h2>
      <p className="small">{t('settings.data.intro')}</p>
      <button
        type="button"
        className="btn btn-sm btn-outline-secondary mb-3"
        onClick={() => void exportData()}
      >
        <i className="bi bi-download" aria-hidden="true" /> {t('settings.data.download')}
      </button>
      <h3 className="h6 text-danger">{t('settings.delete.title')}</h3>
      {!confirming ? (
        <button
          type="button"
          className="btn btn-sm btn-outline-danger"
          onClick={() => setConfirming(true)}
        >
          {t('settings.delete.start')}
        </button>
      ) : (
        <form onSubmit={(event) => void remove(event)} noValidate>
          <p className="small">{t('settings.delete.warning')}</p>
          <label className="form-label small" htmlFor={`${id}-password`}>
            {t('settings.delete.confirmPassword')}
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
              {t('settings.delete.submit')}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              onClick={() => setConfirming(false)}
            >
              {t('notes.cancel')}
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

/**
 * The language of the screens. It is kept in this browser, not on the account. Only English is offered until a
 * translation is added to `i18n/locales.ts`, and then it appears here by itself.
 */
function LanguagePanel() {
  const t = useT();
  const id = useId();
  const locale = useLocaleStore((s) => s.locale);
  const setLocale = useLocaleStore((s) => s.setLocale);
  return (
    <section className="panel mb-3" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="h6">
        {t('settings.language')}
      </h2>
      <label className="form-label small" htmlFor={`${id}-select`}>
        {t('settings.language.label')}
      </label>
      <select
        id={`${id}-select`}
        className="form-select form-select-sm"
        value={CHOOSABLE_LOCALES.includes(locale) ? locale : 'en'}
        onChange={(event) => setLocale(event.target.value)}
        aria-describedby={`${id}-hint`}
      >
        {CHOOSABLE_LOCALES.map((code) => (
          <option key={code} value={code}>
            {LOCALES[code]!.label}
          </option>
        ))}
      </select>
      <div id={`${id}-hint`} className="form-text">
        {CHOOSABLE_LOCALES.length > 1
          ? t('settings.language.hint')
          : t('settings.language.onlyEnglish')}
      </div>
    </section>
  );
}

/** Settings (docs/05 section 3.2): profile, password, data export and account deletion. */
export function SettingsPage() {
  const t = useT();
  const user = useAuthStore((s) => s.user);
  if (user === null) return null;
  return (
    <div style={{ maxWidth: '40rem' }}>
      <h1 className="h4 mb-3">{t('nav.settings')}</h1>
      <Profile user={user} />
      <LanguagePanel />
      <EmailPanel user={user} />
      <ChangePassword />
      <SessionsPanel />
      <YourData />
    </div>
  );
}

import type { SessionInfo, User } from '@eee/schemas';
import { useEffect, useId, useState } from 'react';
import { useT, useTranslator } from '../../../i18n';
import { api, errorMessage } from '../../../services/apiClient';

/** Settings: whether the address is confirmed, and a way to ask for the link again. */
export function EmailPanel({ user }: { user: User }) {
  const t = useT();
  const baseId = useId();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const send = (): void => {
    setBusy(true);
    setNotice(null);
    setError(null);
    api
      .sendVerification()
      .then(() => setNotice(t('verify.sent', { email: user.email })))
      .catch((caught: unknown) => setError(errorMessage(caught)))
      .finally(() => setBusy(false));
  };

  return (
    <section className="panel mb-3" aria-labelledby={`${baseId}-title`}>
      <h2 id={`${baseId}-title`} className="h6">
        {t('settings.email.title')}
      </h2>
      <p className="mb-2">
        <span className="mono">{user.email}</span>{' '}
        <span className={`badge ${user.emailVerified ? 'text-bg-success' : 'text-bg-warning'}`}>
          {user.emailVerified ? t('settings.email.verified') : t('settings.email.unverified')}
        </span>
      </p>
      {!user.emailVerified && (
        <button
          type="button"
          className="btn btn-sm btn-outline-primary"
          disabled={busy}
          onClick={send}
        >
          {t('verify.send')}
        </button>
      )}
      {notice !== null && (
        <div className="alert alert-success py-1 small mt-2 mb-0" role="status">
          {notice}
        </div>
      )}
      {error !== null && (
        <div className="alert alert-danger py-1 small mt-2 mb-0" role="alert">
          {error}
        </div>
      )}
    </section>
  );
}

/** A short name for a device from its User-Agent text. The text itself is not shown: it is long and means little. */
export function describeDevice(userAgent: string | null): string | null {
  if (userAgent === null || userAgent === '') return null;
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /OPR\/|Opera/.test(userAgent)
      ? 'Opera'
      : /Firefox\//.test(userAgent)
        ? 'Firefox'
        : /Chrome\//.test(userAgent)
          ? 'Chrome'
          : /Safari\//.test(userAgent)
            ? 'Safari'
            : null;
  const system = /Windows/.test(userAgent)
    ? 'Windows'
    : /Android/.test(userAgent)
      ? 'Android'
      : /iPhone|iPad|iOS/.test(userAgent)
        ? 'iOS'
        : /Mac OS X|Macintosh/.test(userAgent)
          ? 'macOS'
          : /Linux/.test(userAgent)
            ? 'Linux'
            : null;
  if (browser === null && system === null) return null;
  return [browser, system].filter(Boolean).join(' · ');
}

/** Settings: the devices signed in to this account, with a button to sign each out, or all the others. */
export function SessionsPanel() {
  const t = useT();
  const { date } = useTranslator();
  const baseId = useId();
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = (): void => {
    api
      .listSessions()
      .then(setSessions)
      .catch(() => setError(t('settings.sessions.loadFailed')));
  };
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  const end = (id: string): void => {
    setNotice(null);
    api
      .endSession(id)
      .then(load)
      .catch((caught: unknown) => setError(errorMessage(caught)));
  };
  const endOthers = (): void => {
    setNotice(null);
    api
      .endOtherSessions()
      .then(({ ended }) => {
        setNotice(t('settings.sessions.endedOthers', { count: ended }));
        load();
      })
      .catch((caught: unknown) => setError(errorMessage(caught)));
  };

  const others = sessions?.filter((s) => !s.current) ?? [];
  return (
    <section className="panel mb-3" aria-labelledby={`${baseId}-title`}>
      <h2 id={`${baseId}-title`} className="h6">
        {t('settings.sessions.title')}
      </h2>
      <p className="small text-secondary">{t('settings.sessions.intro')}</p>
      {error !== null && (
        <div className="alert alert-danger py-1 small" role="alert">
          {error}
        </div>
      )}
      {sessions !== null && (
        <ul className="list-unstyled mb-2">
          {sessions.map((s) => (
            <li key={s.id} className="d-flex align-items-center gap-2 py-1 border-bottom">
              <span className="me-auto">
                {describeDevice(s.userAgent) ?? t('settings.sessions.unknownDevice')}
                {s.current && (
                  <span className="badge text-bg-secondary ms-2">
                    {t('settings.sessions.current')}
                  </span>
                )}
                <br />
                <span className="small text-secondary">
                  {t('settings.sessions.lastActive', { when: date(s.lastActiveAt) })}
                </span>
              </span>
              {!s.current && (
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  onClick={() => end(s.id)}
                >
                  {t('settings.sessions.end')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {sessions !== null && others.length === 0 && (
        <p className="small text-secondary mb-0">{t('settings.sessions.none')}</p>
      )}
      {others.length > 0 && (
        <button type="button" className="btn btn-sm btn-outline-danger" onClick={endOthers}>
          {t('settings.sessions.endOthers')}
        </button>
      )}
      {notice !== null && (
        <div className="alert alert-success py-1 small mt-2 mb-0" role="status">
          {notice}
        </div>
      )}
    </section>
  );
}

import type { LabSessionSummary } from '@eee/schemas';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useT, useTranslator } from '../../../i18n';
import { api, errorMessage } from '../../../services/apiClient';
import { useAuthStore } from '../../../stores/authStore';
import { newBench, useBenchStore } from '../state/benchStore';

/** The signed-in person's saved benches: open one, start a new one, delete one. */
export function SessionsPanel() {
  const t = useT();
  const { date } = useTranslator();
  const navigate = useNavigate();
  const signedIn = useAuthStore((s) => s.status === 'signedIn');
  const currentId = useBenchStore((s) => s.session?.id ?? null);
  const status = useBenchStore((s) => s.accountStatus);
  const [sessions, setSessions] = useState<LabSessionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .listLabSessions({ pageSize: 50 })
      .then((page) => {
        setSessions(page.data);
        setError(null);
      })
      .catch((caught: unknown) => setError(errorMessage(caught)));
  }, []);

  // Reload when the bench that is open gets saved for the first time, or after a save, so the list is not stale.
  useEffect(() => {
    if (signedIn && (status === 'saved' || status === 'none')) load();
  }, [signedIn, status, currentId, load]);

  if (!signedIn) {
    return (
      <section className="vlab-sessions" aria-labelledby="vlab-sessions-title">
        <h2 id="vlab-sessions-title" className="h6 mb-2">
          {t('vlab.sessions.title')}
        </h2>
        <p className="small text-secondary">
          {t('vlab.sessions.signedOut')}{' '}
          <Link to="/signin?next=%2Fvirtual-lab">{t('shell.signIn')}</Link>
        </p>
      </section>
    );
  }

  return (
    <section className="vlab-sessions" aria-labelledby="vlab-sessions-title">
      <div className="d-flex align-items-center mb-2">
        <h2 id="vlab-sessions-title" className="h6 mb-0 me-auto">
          {t('vlab.sessions.title')}
        </h2>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          onClick={() => {
            useBenchStore.getState().load(newBench(t('vlab.sessions.newName')), null);
            void navigate('/virtual-lab', { replace: true });
          }}
        >
          <i className="bi bi-plus-lg" aria-hidden="true" /> {t('vlab.sessions.new')}
        </button>
      </div>
      {error !== null && (
        <div className="alert alert-danger py-1 small" role="alert">
          {error}
        </div>
      )}
      {sessions !== null && sessions.length === 0 && (
        <p className="small text-secondary">{t('vlab.sessions.empty')}</p>
      )}
      <ul className="list-unstyled small mb-0">
        {(sessions ?? []).map((s) => (
          <li key={s.id} className="d-flex align-items-start gap-2 mb-2">
            <div className="me-auto">
              <Link
                to={`/virtual-lab?session=${s.id}`}
                aria-current={s.id === currentId ? 'true' : undefined}
              >
                {s.name}
              </Link>
              <div className="text-secondary">
                {t('vlab.sessions.parts', { count: s.partCount })} ·{' '}
                {date(s.updatedAt, { dateStyle: 'medium', timeStyle: 'short' })}
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-link text-danger p-0"
              aria-label={t('vlab.sessions.delete', { name: s.name })}
              onClick={() => {
                if (!window.confirm(t('vlab.sessions.deleteConfirm', { name: s.name }))) return;
                void api
                  .deleteLabSession(s.id)
                  .then(() => {
                    if (s.id === currentId) {
                      useBenchStore.getState().load(newBench(t('vlab.sessions.newName')), null);
                      void navigate('/virtual-lab', { replace: true });
                    }
                    load();
                  })
                  .catch((caught: unknown) => setError(errorMessage(caught)));
              }}
            >
              <i className="bi bi-trash" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

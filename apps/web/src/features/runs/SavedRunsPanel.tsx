import type { RunComparison, RunSummary } from '@eee/schemas';
import { useEffect, useId, useState } from 'react';
import { useT, useTranslator } from '../../i18n';
import type { MessageKey } from '../../i18n';
import { api, errorMessage } from '../../services/apiClient';
import { useAuthStore } from '../../stores/authStore';
import type { RunRequestBody } from './runRequest';

interface SavedRunsPanelProps {
  /** The open project, or null when none is. */
  projectId: string | null;
  /** What would be saved, or null when there is nothing to save (no result, or not saveable). */
  pending: RunRequestBody | null;
  /** Called with a run to play, for a transient one. Without it the button is not shown. */
  onOpen?: (run: RunSummary) => void;
  /** Bump to reload the list from outside. */
  reloadKey?: number;
}

/**
 * The runs saved for a project, with a way to save the one on screen, solve a saved one again and see how the answer
 * compares (NFR-17), and delete.
 */
export function SavedRunsPanel({ projectId, pending, onOpen, reloadKey = 0 }: SavedRunsPanelProps) {
  const t = useT();
  const { date, number } = useTranslator();
  const baseId = useId();
  const status = useAuthStore((s) => s.status);
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [comparing, setComparing] = useState<string | null>(null);
  const [comparison, setComparison] = useState<RunComparison | null>(null);

  const load = (): void => {
    if (projectId === null) return;
    api
      .listRuns(projectId)
      .then(setRuns)
      .catch(() => setError(t('runs.loadFailed')));
  };
  useEffect(() => {
    setRuns(null);
    setComparison(null);
    setError(null);
    if (status === 'signedIn') load();
  }, [projectId, status, reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (): void => {
    if (projectId === null || pending === null) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    api
      .saveRun(projectId, pending)
      .then(() => {
        setNotice(t('runs.saved'));
        load();
      })
      .catch((caught: unknown) => setError(errorMessage(caught)))
      .finally(() => setBusy(false));
  };

  const compare = (run: RunSummary): void => {
    setComparing(run.id);
    setComparison(null);
    setError(null);
    api
      .compareRun(run.id)
      .then(setComparison)
      .catch((caught: unknown) => setError(errorMessage(caught)))
      .finally(() => setComparing(null));
  };

  const remove = (run: RunSummary): void => {
    if (!window.confirm(t('runs.deleteConfirm'))) return;
    api
      .deleteRun(run.id)
      .then(() => {
        setRuns((current) => (current ?? []).filter((r) => r.id !== run.id));
        if (comparison?.runId === run.id) setComparison(null);
      })
      .catch((caught: unknown) => setError(errorMessage(caught)));
  };

  return (
    <section className="panel mt-3" aria-labelledby={`${baseId}-title`}>
      <div className="d-flex align-items-center gap-2 mb-1">
        <h2 id={`${baseId}-title`} className="h6 mb-0 me-auto">
          {t('runs.title')}
        </h2>
        {status === 'signedIn' && projectId !== null && pending !== null && (
          <button
            type="button"
            className="btn btn-sm btn-outline-primary"
            disabled={busy}
            onClick={save}
          >
            {busy ? t('runs.saving') : t('runs.save')}
          </button>
        )}
      </div>
      <p className="small text-secondary">{t('runs.intro')}</p>
      {status !== 'signedIn' && <p className="small mb-0">{t('runs.signedOut')}</p>}
      {status === 'signedIn' && projectId === null && (
        <p className="small mb-0">{t('runs.needProject')}</p>
      )}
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
      {runs !== null && runs.length === 0 && <p className="small mb-0">{t('runs.empty')}</p>}
      <ul className="list-unstyled mb-0">
        {(runs ?? []).map((run) => (
          <li key={run.id} className="border-top py-2">
            <div className="d-flex flex-wrap align-items-baseline gap-2">
              <span className="fw-semibold">
                {t(`runs.kind.${run.kind}` as MessageKey)}
                {typeof run.config['name'] === 'string' && ` (${run.config['name']})`}
              </span>
              <span
                className={`badge ${
                  run.status === 'failed'
                    ? 'text-bg-danger'
                    : run.verified
                      ? 'text-bg-success'
                      : 'text-bg-warning'
                }`}
              >
                {run.status === 'failed'
                  ? t('runs.failed')
                  : run.verified
                    ? t('runs.verified')
                    : t('runs.unverified')}
              </span>
              <span className="small text-secondary ms-auto">
                {t('runs.when', { when: date(run.createdAt) })} ·{' '}
                {t('runs.engine', { version: run.engineVersion })}
              </span>
            </div>
            <div className="d-flex flex-wrap gap-2 mt-1">
              {onOpen !== undefined && run.kind === 'transient' && run.status === 'completed' && (
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  onClick={() => onOpen(run)}
                >
                  {t('runs.open')}
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                disabled={comparing !== null}
                onClick={() => compare(run)}
              >
                {comparing === run.id ? t('runs.comparing') : t('runs.compare')}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-link text-danger"
                onClick={() => remove(run)}
              >
                {t('runs.delete')}
              </button>
            </div>
            {comparison?.runId === run.id && (
              <div
                className={`alert ${comparison.identical ? 'alert-success' : 'alert-warning'} py-1 small mt-2 mb-0`}
                role="status"
              >
                <p className="mb-1">
                  {comparison.identical
                    ? t('runs.compare.same')
                    : t('runs.compare.differs', {
                        max: number(comparison.maxRelativeDifference, {
                          notation: 'scientific',
                          maximumFractionDigits: 2,
                        }),
                      })}{' '}
                  {comparison.sameEngineVersion
                    ? t('runs.compare.sameEngine')
                    : t('runs.compare.otherEngine', {
                        then: comparison.engineVersionThen,
                        now: comparison.engineVersionNow,
                      })}
                </p>
                {comparison.mismatches.slice(0, 3).map((m) => (
                  <p key={m.path} className="mb-0 mono">
                    {t('runs.compare.where', {
                      path: m.path,
                      then: JSON.stringify(m.then) ?? '–',
                      now: JSON.stringify(m.now) ?? '–',
                    })}
                  </p>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

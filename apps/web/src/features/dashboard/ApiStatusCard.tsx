import { ENGINE_VERSION } from '@eee/circuit-engine';
import { useApiStatus } from './useApiStatus';
import type { CheckState } from './useApiStatus';

const LABELS: Record<CheckState, string> = {
  loading: 'Checking…',
  ok: 'OK',
  down: 'Unavailable',
};

const BADGE: Record<CheckState, string> = {
  loading: 'text-bg-secondary',
  ok: 'text-bg-success',
  down: 'text-bg-danger',
};

/** Shows that the web app, API, database and engine are wired together (Phase 2 exit check). */
export function ApiStatusCard() {
  const status = useApiStatus();

  return (
    <section className="panel" aria-labelledby="system-status-title">
      <h2 id="system-status-title" className="h6 mb-3">
        System status
      </h2>
      <dl className="row mb-0">
        <dt className="col-sm-4">API</dt>
        <dd className="col-sm-8">
          <span className={`badge ${BADGE[status.api]}`}>{LABELS[status.api]}</span>
          {status.appVersion !== undefined && (
            <span className="ms-2 text-secondary mono">v{status.appVersion}</span>
          )}
        </dd>
        <dt className="col-sm-4">Database</dt>
        <dd className="col-sm-8">
          <span className={`badge ${BADGE[status.database]}`}>{LABELS[status.database]}</span>
        </dd>
        <dt className="col-sm-4">Circuit engine</dt>
        <dd className="col-sm-8 mb-0">
          <span className="badge text-bg-success">Loaded</span>
          <span className="ms-2 text-secondary mono">v{ENGINE_VERSION}</span>
          {status.engineVersion !== undefined && status.engineVersion !== ENGINE_VERSION && (
            <span className="ms-2 text-warning">server runs v{status.engineVersion}</span>
          )}
        </dd>
      </dl>
    </section>
  );
}

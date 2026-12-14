import { useState } from 'react';
import { useT } from '../../i18n';
import { api, errorMessage } from '../../services/apiClient';
import { useAuthStore } from '../../stores/authStore';
import { useAnalysisStore } from '../analysis/store/analysisStore';
import { useCloudProjectStore } from '../projects/store/cloudProjectStore';
import { runRequestFor } from './runRequest';

/**
 * In the Designer's results: keep this analysis as a saved run of the open project. The server solves it again from
 * the project's saved copy of the circuit and stores that result, not the one on screen, so a saved run is always
 * something the server produced. Shown only to a signed-in user with a project open, for an analysis that can be saved.
 */
export function SaveResultButton() {
  const t = useT();
  const signedIn = useAuthStore((s) => s.status === 'signedIn');
  const project = useCloudProjectStore((s) => s.project);
  const request = useAnalysisStore((s) => s.request);
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState<string | null>(null);
  const body = request === null ? null : runRequestFor(request);
  if (!signedIn || project === null || body === null) return null;

  const save = (): void => {
    setState('saving');
    setError(null);
    api
      .saveRun(project.id, body)
      .then(() => setState('saved'))
      .catch((caught: unknown) => {
        setError(errorMessage(caught));
        setState('idle');
      });
  };
  return (
    <div className="my-2">
      <button
        type="button"
        className="btn btn-sm btn-outline-primary"
        disabled={state === 'saving'}
        onClick={save}
      >
        {state === 'saving' ? t('runs.saving') : t('runs.saveResult')}
      </button>{' '}
      {state === 'saved' && (
        <span className="small text-success" role="status">
          {t('runs.saved')}
        </span>
      )}
      {error !== null && (
        <span className="small text-danger" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

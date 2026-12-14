import { useEffect, useState } from 'react';
import { api } from '../../services/apiClient';

export type CheckState = 'loading' | 'ok' | 'down';

export interface ApiStatus {
  api: CheckState;
  database: CheckState;
  appVersion?: string;
  engineVersion?: string;
}

/** Calls the three platform endpoints once on mount. Database "down" means /ready returned an error. */
export function useApiStatus(): ApiStatus {
  const [status, setStatus] = useState<ApiStatus>({ api: 'loading', database: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    void Promise.allSettled([api.health(signal), api.ready(signal), api.version(signal)]).then(
      ([health, ready, version]) => {
        if (signal.aborted) return;
        const next: ApiStatus = {
          api: health.status === 'fulfilled' ? 'ok' : 'down',
          database: ready.status === 'fulfilled' ? 'ok' : 'down',
        };
        if (version.status === 'fulfilled') {
          next.appVersion = version.value.app;
          next.engineVersion = version.value.engine;
        }
        setStatus(next);
      },
    );

    return () => controller.abort();
  }, []);

  return status;
}

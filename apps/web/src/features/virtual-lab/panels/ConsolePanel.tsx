import { useEffect, useRef } from 'react';
import { useT } from '../../../i18n';
import { useBenchStore } from '../state/benchStore';

/** What has happened on the bench, newest last. It is also the live region that tells a screen reader. */
export function ConsolePanel() {
  const t = useT();
  const log = useBenchStore((s) => s.log);
  const clear = useBenchStore((s) => s.clearLog);
  const end = useRef<HTMLLIElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'nearest' });
  }, [log.length]);

  return (
    <div className="vlab-console">
      <div className="d-flex justify-content-end mb-1">
        <button
          type="button"
          className="btn btn-sm btn-link p-0"
          onClick={clear}
          disabled={log.length === 0}
        >
          {t('vlab.console.clear')}
        </button>
      </div>
      <div role="log" aria-live="polite" aria-label={t('vlab.console.label')}>
        <ul className="list-unstyled small mb-0">
          {log.length === 0 && <li className="text-secondary">{t('vlab.console.empty')}</li>}
          {log.map((entry) => (
            <li
              key={entry.id}
              className={entry.level === 'warning' ? 'text-warning-emphasis' : undefined}
            >
              {entry.level === 'warning' && (
                <i className="bi bi-exclamation-triangle-fill me-1" aria-hidden="true" />
              )}
              <span className="visually-hidden">
                {t(entry.level === 'warning' ? 'vlab.console.warning' : 'vlab.console.note')}:{' '}
              </span>
              {t(entry.key, entry.params)}
            </li>
          ))}
          <li ref={end} aria-hidden="true" />
        </ul>
      </div>
    </div>
  );
}

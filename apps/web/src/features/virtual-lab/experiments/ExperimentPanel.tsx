import type { ComparisonFinding, ReadFailure } from '@eee/lab-experiments';
import { useT } from '../../../i18n';
import type { MessageKey } from '../../../i18n';
import { useBenchStore } from '../state/benchStore';
import { benchHasWork, startExperiment, useExperimentStore } from '../state/experimentStore';

const READ_KEY: Record<ReadFailure, MessageKey> = {
  'no-instrument': 'vlab.exp.read.noInstrument',
  'wrong-mode': 'vlab.exp.read.wrongMode',
  'wrong-place': 'vlab.exp.read.wrongPlace',
  'not-ready': 'vlab.exp.read.notReady',
  'no-reading': 'vlab.exp.read.noReading',
};

export const COMPARISON_KEY: Record<ComparisonFinding['code'], MessageKey> = {
  MISSING_CONNECTION: 'vlab.exp.finding.missing',
  UNEXPECTED_CONNECTION: 'vlab.exp.finding.unexpected',
  OPEN_CIRCUIT: 'vlab.exp.finding.open',
};

export const COMPARISON_FIX: Record<ComparisonFinding['code'], MessageKey> = {
  MISSING_CONNECTION: 'vlab.exp.finding.missing.fix',
  UNEXPECTED_CONNECTION: 'vlab.exp.finding.unexpected.fix',
  OPEN_CIRCUIT: 'vlab.exp.finding.open.fix',
};

/** What is wrong with the circuit as compared with the reference, and what to do about it, in a sentence or two. */
export function comparisonText(t: ReturnType<typeof useT>, f: ComparisonFinding): string {
  const main = t(COMPARISON_KEY[f.code], {
    a: f.params['a'] ?? '',
    b: f.params['b'] ?? '',
    supply: f.params['supply'] ?? '',
  });
  return `${main} ${t(COMPARISON_FIX[f.code])}`;
}

/**
 * The experiment, beside the bench: the steps, with the ones that are done ticked, the readings to take, and what is
 * wrong with the circuit as compared with the reference. It reads the bench and changes nothing but the readings.
 */
export function ExperimentPanel() {
  const t = useT();
  const experiment = useExperimentStore((s) => s.experiment);
  const progress = useExperimentStore((s) => s.progress);
  const edit = useBenchStore((s) => s.edit);
  if (experiment === null || progress === null) return null;

  const restart = (): void => {
    if (!window.confirm(t('vlab.exp.restartConfirm'))) return;
    startExperiment(experiment.slug);
  };
  const leave = (): void => {
    if (
      benchHasWork(useBenchStore.getState().history.present) &&
      !window.confirm(t('vlab.exp.leaveConfirm'))
    )
      return;
    edit({ type: 'setExperiment', slug: null });
  };

  return (
    <div className="vlab-experiment">
      <h2 className="h6 mb-1">{experiment.title}</h2>
      <p className="small text-secondary mb-2">{experiment.objective}</p>

      <h3 className="h6">{t('vlab.exp.steps')}</h3>
      <ol className="vlab-steps small ps-3">
        {progress.steps.map(({ step, done }) => (
          <li
            key={step.id}
            className={`mb-2${done ? ' is-done' : ''}${progress.current?.id === step.id ? ' is-current' : ''}`}
            aria-current={progress.current?.id === step.id ? 'step' : undefined}
          >
            <i
              className={`bi ${done ? 'bi-check-circle-fill text-success' : 'bi-circle'} me-1`}
              aria-hidden="true"
            />
            <span className="visually-hidden">
              {t(done ? 'vlab.exp.stepDone' : 'vlab.exp.stepTodo')}{' '}
            </span>
            {step.text}
            <details className="mt-1">
              <summary>{t('vlab.exp.why')}</summary>
              <p className="mb-1">{step.why}</p>
              {step.hint !== undefined && (
                <p className="mb-0">
                  <strong>{t('vlab.exp.hint')}</strong> {step.hint}
                </p>
              )}
            </details>
          </li>
        ))}
      </ol>

      <h3 className="h6">{t('vlab.exp.readings')}</h3>
      <ul className="list-unstyled small">
        {progress.tasks.map((item) => (
          <li key={item.task.id} className="mb-2">
            <div>{item.task.label}</div>
            <div className="d-flex flex-wrap align-items-center gap-2">
              <button
                type="button"
                className="btn btn-sm btn-outline-primary"
                disabled={!item.read.ok}
                aria-label={t('vlab.exp.recordLabel', { task: item.task.label })}
                onClick={() => {
                  if (item.read.ok) edit({ type: 'record', observation: item.read.observation });
                }}
              >
                {t(item.record === undefined ? 'vlab.exp.record' : 'vlab.exp.recordAgain')}
              </button>
              {item.record !== undefined && (
                <span
                  className={`mono${item.outcome?.within === false ? ' text-warning-emphasis' : ''}`}
                >
                  {item.record.text}
                  {item.outcome?.within === false && (
                    <>
                      {' '}
                      <i className="bi bi-exclamation-triangle-fill" aria-hidden="true" />
                      <span className="visually-hidden"> {t('vlab.exp.outside')}</span>
                    </>
                  )}
                </span>
              )}
            </div>
            {!item.read.ok && (
              <div className="text-secondary">
                {item.read.detail ?? t(READ_KEY[item.read.reason])}
              </div>
            )}
          </li>
        ))}
      </ul>

      <h3 className="h6">{t('vlab.exp.checks')}</h3>
      {progress.findings.length === 0 ? (
        <p className="small mb-2">{t('vlab.exp.noFindings')}</p>
      ) : (
        <ul className="list-unstyled small mb-2">
          {progress.findings.map((f, i) => (
            <li key={`${f.code}-${i}`} className="text-warning-emphasis mb-1">
              <i className="bi bi-exclamation-triangle-fill me-1" aria-hidden="true" />
              <span className="visually-hidden">{t('vlab.console.warning')}: </span>
              {comparisonText(t, f)}
            </li>
          ))}
        </ul>
      )}
      <p className="small mb-2" role="status">
        {progress.complete ? t('vlab.exp.complete') : t('vlab.exp.notComplete')}
      </p>
      <div className="d-flex gap-2">
        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={restart}>
          {t('vlab.exp.restart')}
        </button>
        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={leave}>
          {t('vlab.exp.leave')}
        </button>
      </div>
    </div>
  );
}

import { assess } from '@eee/lab-experiments';
import type { ComparisonFinding, ReadFailure } from '@eee/lab-experiments';
import { useId } from 'react';
import { useT } from '../../../i18n';
import type { MessageKey } from '../../../i18n';
import { useBenchStore } from '../state/benchStore';
import { AssessmentResult } from './AssessmentResult';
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
  NO_GROUND: 'vlab.exp.finding.noGround',
  PSU_POLARITY_REVERSED: 'vlab.exp.finding.polarity',
  TRANSISTOR_PINS_WRONG: 'vlab.exp.finding.transistorPins',
};

export const COMPARISON_FIX: Record<ComparisonFinding['code'], MessageKey> = {
  MISSING_CONNECTION: 'vlab.exp.finding.missing.fix',
  UNEXPECTED_CONNECTION: 'vlab.exp.finding.unexpected.fix',
  OPEN_CIRCUIT: 'vlab.exp.finding.open.fix',
  NO_GROUND: 'vlab.exp.finding.noGround.fix',
  PSU_POLARITY_REVERSED: 'vlab.exp.finding.polarity.fix',
  TRANSISTOR_PINS_WRONG: 'vlab.exp.finding.transistorPins.fix',
};

/** What is wrong with the circuit as compared with the reference, and what to do about it, in a sentence or two. */
export function comparisonText(t: ReturnType<typeof useT>, f: ComparisonFinding): string {
  const main = t(COMPARISON_KEY[f.code], {
    a: f.params['a'] ?? '',
    b: f.params['b'] ?? '',
    supply: f.params['supply'] ?? '',
    ref: f.params['ref'] ?? '',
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
  const doc = useBenchStore((s) => s.history.present);
  const solving = useBenchStore((s) => s.solving);
  const modeId = useId();
  if (experiment === null || progress === null) return null;
  const assessing = doc.settings.mode === 'assessment';
  const submission = doc.experiment?.submission;
  // While an assessment is in progress the guidance and the checks are hidden. Once it is handed in they are shown again.
  const guided = !assessing || submission !== undefined;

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

  const submit = (): void => {
    if (!window.confirm(t('vlab.assess.confirm'))) return;
    const result = assess(experiment, doc);
    edit({ type: 'submit', at: new Date().toISOString(), score: result.score, max: result.max });
  };

  return (
    <div className="vlab-experiment">
      <h2 className="h6 mb-1">{experiment.title}</h2>
      <p className="small text-secondary mb-2">{experiment.objective}</p>
      <div className="mb-2">
        <label className="form-label small" htmlFor={modeId}>
          {t('vlab.assess.mode')}
        </label>
        <select
          id={modeId}
          className="form-select form-select-sm"
          value={doc.settings.mode}
          disabled={submission !== undefined}
          onChange={(event) => edit({ type: 'setSetting', key: 'mode', value: event.target.value })}
        >
          <option value="learning">{t('vlab.assess.learning')}</option>
          <option value="assessment">{t('vlab.assess.assessment')}</option>
        </select>
      </div>

      <h3 className="h6">{t('vlab.exp.steps')}</h3>
      <ol className="vlab-steps small ps-3">
        {progress.steps.map(({ step, done }) => (
          <li
            key={step.id}
            className={`mb-2${guided && done ? ' is-done' : ''}${guided && progress.current?.id === step.id ? ' is-current' : ''}`}
            aria-current={guided && progress.current?.id === step.id ? 'step' : undefined}
          >
            {guided && (
              <>
                <i
                  className={`bi ${done ? 'bi-check-circle-fill text-success' : 'bi-circle'} me-1`}
                  aria-hidden="true"
                />
                <span className="visually-hidden">
                  {t(done ? 'vlab.exp.stepDone' : 'vlab.exp.stepTodo')}{' '}
                </span>
              </>
            )}
            {step.text}
            {guided && (
              <details className="mt-1">
                <summary>{t('vlab.exp.why')}</summary>
                <p className="mb-1">{step.why}</p>
                {step.hint !== undefined && (
                  <p className="mb-0">
                    <strong>{t('vlab.exp.hint')}</strong> {step.hint}
                  </p>
                )}
              </details>
            )}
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
                // A reading is taken from the bench as it is solved: while a new solution is awaited, what is shown is of the circuit before it.
                disabled={!item.read.ok || submission !== undefined || solving}
                // The name of the button starts with the words on it, so that a person who speaks the name can find it.
                aria-label={t(
                  item.record === undefined ? 'vlab.exp.recordLabel' : 'vlab.exp.recordAgainLabel',
                  { task: item.task.label },
                )}
                onClick={() => {
                  if (item.read.ok) edit({ type: 'record', observation: item.read.observation });
                }}
              >
                {t(item.record === undefined ? 'vlab.exp.record' : 'vlab.exp.recordAgain')}
              </button>
              {item.record !== undefined && (
                <span
                  className={`mono${guided && item.outcome?.within === false ? ' text-warning-emphasis' : ''}`}
                >
                  {item.record.text}
                  {guided && item.outcome?.within === false && (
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

      {guided ? (
        <>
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
        </>
      ) : (
        <p className="small text-secondary mb-2">{t('vlab.assess.hidden')}</p>
      )}
      {assessing && submission === undefined && (
        <div className="mb-2">
          <button type="button" className="btn btn-sm btn-primary" onClick={submit}>
            {t('vlab.assess.submit')}
          </button>
        </div>
      )}
      {submission !== undefined && (
        <>
          <p className="small mb-2">
            {t('vlab.assess.submitted', { date: submission.at.slice(0, 10) })}
          </p>
          <AssessmentResult experiment={experiment} doc={doc} />
        </>
      )}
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

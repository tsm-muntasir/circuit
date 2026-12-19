import { assess, mistakeCode } from '@eee/lab-experiments';
import type { Experiment } from '@eee/lab-experiments';
import type { BenchDocument } from '@eee/lab-core';
import { useT } from '../../../i18n';
import type { MessageKey } from '../../../i18n';
import { comparisonText } from './ExperimentPanel';

export const MISTAKE_NAME: Record<string, MessageKey> = {
  SHORT_CIRCUIT: 'vlab.mistake.SHORT_CIRCUIT',
  FUSE_BLOWN: 'vlab.mistake.FUSE_BLOWN',
  PSU_PROTECTION_TRIPPED: 'vlab.mistake.PSU_PROTECTION_TRIPPED',
  AMMETER_IN_PARALLEL: 'vlab.mistake.AMMETER_IN_PARALLEL',
  VOLTMETER_IN_SERIES: 'vlab.mistake.VOLTMETER_IN_SERIES',
  METER_JACK_MISMATCH: 'vlab.mistake.METER_JACK_MISMATCH',
  ENERGISED_RESISTANCE_MEASUREMENT: 'vlab.mistake.ENERGISED_RESISTANCE_MEASUREMENT',
  RATING_EXCEEDED: 'vlab.mistake.RATING_EXCEEDED',
  PART_FAILED: 'vlab.mistake.PART_FAILED',
  LED_REVERSED: 'vlab.mistake.LED_REVERSED',
  IC_NOT_POWERED: 'vlab.mistake.IC_NOT_POWERED',
  IC_REVERSED: 'vlab.mistake.IC_REVERSED',
  IC_SUPPLY_OUT_OF_RANGE: 'vlab.mistake.IC_SUPPLY_OUT_OF_RANGE',
  LOGIC_LEVEL_UNDEFINED: 'vlab.mistake.LOGIC_LEVEL_UNDEFINED',
  OUTPUT_CONTENTION: 'vlab.mistake.OUTPUT_CONTENTION',
  SCOPE_GROUND_LOOP: 'vlab.mistake.SCOPE_GROUND_LOOP',
};

const STATUS_NAME = {
  correct: 'vlab.assess.status.correct',
  outside: 'vlab.assess.status.outside',
  missing: 'vlab.assess.status.missing',
} as const satisfies Record<string, MessageKey>;

/**
 * What an experiment that has been handed in earned, and where each mark came from. It is worked out from the bench, which
 * cannot change after it is handed in, so it reads the same every time it is looked at.
 */
export function AssessmentResult({
  experiment,
  doc,
}: {
  experiment: Experiment;
  doc: BenchDocument;
}) {
  const t = useT();
  const result = assess(experiment, doc);
  return (
    <section className="vlab-assessment" aria-labelledby="vlab-assess-title">
      <h3 id="vlab-assess-title" className="h6">
        {t('vlab.assess.title')}
      </h3>
      <p className="mb-2" role="status">
        <strong>{t('vlab.assess.score', { score: result.score, max: result.max })}</strong>
      </p>

      <h4 className="h6">{t('vlab.assess.readings')}</h4>
      <ul className="small ps-3 mb-2">
        {result.readings.map((r) => (
          <li key={r.task}>
            {r.label}: {t(STATUS_NAME[r.status])} (
            {t('vlab.assess.points', { points: r.points, of: r.of })})
          </li>
        ))}
      </ul>

      <h4 className="h6">{t('vlab.assess.circuit')}</h4>
      {result.circuit.issues.length === 0 ? (
        <p className="small mb-2">{t('vlab.assess.circuitOk')}</p>
      ) : (
        <ul className="small ps-3 mb-2">
          {result.circuit.issues.map((f, i) => (
            <li key={`${f.code}-${i}`}>{comparisonText(t, f)}</li>
          ))}
        </ul>
      )}
      <p className="small mb-2">
        {t('vlab.assess.points', { points: result.circuit.points, of: result.circuit.of })}
      </p>

      <h4 className="h6">{t('vlab.assess.practice')}</h4>
      {result.practice.mistakes.length === 0 ? (
        <p className="small mb-1">{t('vlab.assess.noMistakes')}</p>
      ) : (
        <>
          <p className="small mb-1">{t('vlab.assess.mistakes')}</p>
          <ul className="small ps-3 mb-1">
            {result.practice.mistakes.map((key) => {
              const code = mistakeCode(key);
              const name = MISTAKE_NAME[code];
              return <li key={key}>{name === undefined ? code : t(name)}</li>;
            })}
          </ul>
        </>
      )}
      <p className="small mb-2">
        {t('vlab.assess.points', { points: result.practice.points, of: result.practice.of })}
      </p>

      <h4 className="h6">{t('vlab.assess.answers')}</h4>
      <p className="small mb-0">
        {t('vlab.assess.answered', {
          answered: result.answers.answered,
          total: result.answers.total,
        })}{' '}
        ({t('vlab.assess.points', { points: result.answers.points, of: result.answers.of })})
      </p>
    </section>
  );
}

import type { Circuit, Step } from '@eee/circuit-engine';
import { useT } from '../../../i18n';
import { findAnalysis } from '../logic/catalog';
import type { OutcomeSummary } from '../logic/run';
import { useAnalysisStore } from '../store/analysisStore';
import { BodePlot } from './BodePlot';
import { MathBlock } from './MathBlock';
import { PowerPlot } from './PowerPlot';
import { TimePlot } from './TimePlot';
import { VerificationBadge } from './VerificationBadge';

interface ResultsViewProps {
  analysisId: string;
  summary: OutcomeSummary;
  /** The circuit the result is for, to find which schematic parts a step is about. */
  circuit: Circuit | undefined;
  /** True when the drawing has changed since the analysis ran. */
  stale: boolean;
}

/** Everything an analysis produced: verdict, answers, theory, equations, steps and graph. */
export function ResultsView({ analysisId, summary, circuit, stale }: ResultsViewProps) {
  const t = useT();
  const setHighlight = useAnalysisStore((s) => s.setHighlight);
  const label = findAnalysis(analysisId)?.label ?? analysisId;

  const highlightStep = (step: Step): void => {
    const ids = (step.highlight?.elementIds ?? []).flatMap((id) => {
      const componentId = circuit?.sourceMap[id];
      return componentId === undefined ? [] : [componentId];
    });
    setHighlight(ids);
  };

  return (
    <div className="results">
      <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
        <h3 className="h6 mb-0">{label}</h3>
        <VerificationBadge report={summary.verification} />
      </div>

      {stale && (
        <div className="alert alert-warning py-1 small" role="status">
          {t('analysis.results.stale')}
        </div>
      )}

      {summary.status !== 'ok' && (
        <div className="alert alert-danger py-2 small" role="alert">
          <strong>
            {summary.status === 'not_applicable'
              ? t('analysis.results.notApplicable')
              : t('analysis.results.failed')}
          </strong>
          <ul className="mb-0">
            {summary.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      )}

      {summary.status === 'ok' && summary.diagnostics.length > 0 && (
        <div className="alert alert-warning py-1 small" role="status">
          {summary.diagnostics.map((d) => d.message).join(' ')}
        </div>
      )}

      {summary.answers.length > 0 && (
        <table className="table table-sm small results__answers">
          <caption className="visually-hidden">{t('analysis.results.answers')}</caption>
          <tbody>
            {summary.answers.map((row) => (
              <tr key={row.label}>
                <th scope="row" className="mono">
                  {row.label}
                </th>
                <td className="mono">{row.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {summary.interpretation !== null && <p className="small">{summary.interpretation}</p>}

      {summary.plot !== null && <PowerPlot {...summary.plot} />}
      {summary.bode !== null && <BodePlot data={summary.bode} />}
      {summary.series !== null && (
        <TimePlot key={summary.series.signals.map((s) => s.id).join('|')} data={summary.series} />
      )}

      {summary.theory !== null && (
        <details className="mb-2">
          <summary className="small fw-semibold">{t('analysis.results.theory')}</summary>
          <p className="small mb-1">{summary.theory.summary}</p>
          {summary.theory.formulasLatex.map((f) => (
            <MathBlock key={f} latex={f} />
          ))}
        </details>
      )}

      {summary.equations.length > 0 && (
        <details className="mb-2" open>
          <summary className="small fw-semibold">{t('analysis.results.equations')}</summary>
          <ul className="list-unstyled small mb-0">
            {summary.equations.map((e) => (
              <li key={e.id}>
                <span className="text-secondary">{e.label}</span>
                <MathBlock latex={e.latex} />
              </li>
            ))}
          </ul>
        </details>
      )}

      {summary.steps.length > 0 && (
        <section aria-label={t('analysis.results.stepsLabel')}>
          <h4 className="h6">{t('analysis.results.steps')}</h4>
          <ol className="steps">
            {summary.steps.map((step) => (
              <li
                key={step.id}
                className={`steps__item steps__item--${step.kind}`}
                onMouseEnter={() => highlightStep(step)}
                onMouseLeave={() => setHighlight([])}
              >
                <div className="fw-semibold small">{step.title}</div>
                <p className="small mb-1">{step.text}</p>
                {step.latex?.map((line) => (
                  <MathBlock key={line} latex={line} />
                ))}
                {step.circuit !== undefined && (
                  <details className="small">
                    <summary>{t('analysis.results.stepCircuit')}</summary>
                    <ul className="list-unstyled mono mb-0">
                      {step.circuit.elements.map((e) => (
                        <li key={e.id}>
                          {e.id}:{' '}
                          {Object.entries(e.nodes)
                            .map(([terminal, node]) => `${terminal}=${node}`)
                            .join(' ')}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

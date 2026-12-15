import { formatValue, suggestTransientSettings } from '@eee/circuit-engine';
import type { Circuit, SchematicDocument } from '@eee/circuit-engine';
import { useId, useState } from 'react';
import { useT } from '../../../i18n';
import { ANALYSES, GROUP_LABELS, findAnalysis } from '../logic/catalog';
import type { AnalysisGroup, FieldSpec } from '../logic/catalog';
import { portFromLoad, useAnalysisStore } from '../store/analysisStore';

interface AnalysisPanelProps {
  /** The compiled circuit, or `undefined` while the drawing has errors. */
  circuit: Circuit | undefined;
  document: SchematicDocument;
}

const GROUPS: AnalysisGroup[] = ['basic', 'ac', 'time', 'method', 'theorem'];

/**
 * Choose an analysis and its inputs, and run it. Every node and element can be chosen from a list
 * as well as by clicking the canvas, so the panel works without a pointer.
 */
export function AnalysisPanel({ circuit, document }: AnalysisPanelProps) {
  const t = useT();
  const selectedId = useAnalysisStore((s) => s.selectedId);
  const values = useAnalysisStore((s) => s.values);
  const picking = useAnalysisStore((s) => s.picking);
  const status = useAnalysisStore((s) => s.status);
  const error = useAnalysisStore((s) => s.error);
  const { select, setField, startPicking, stopPicking, run } = useAnalysisStore.getState();
  const spec = findAnalysis(selectedId) ?? ANALYSES[0]!;
  const baseId = useId();
  const [suggestionNote, setSuggestionNote] = useState<string | null>(null);

  const choose = (field: FieldSpec, value: string): void => {
    setField(field.key, value);
    // Choosing a load fills in the terminals across it, when they are still empty.
    if (field.key === 'load' && circuit !== undefined && value !== '') {
      const across = portFromLoad(circuit, value);
      const current = useAnalysisStore.getState().values;
      if (
        across !== undefined &&
        (current['positive'] ?? '') === '' &&
        (current['negative'] ?? '') === ''
      ) {
        setField('positive', across.positive);
        setField('negative', across.negative);
      }
    }
  };

  const suggest = (): void => {
    const suggestion = circuit === undefined ? null : suggestTransientSettings(circuit);
    if (suggestion === null) {
      setField('stop', '');
      setField('step', '');
      setSuggestionNote(t('analysis.panel.noTimeScale'));
      return;
    }
    setField('stop', formatValue(suggestion.stopTime, 's'));
    setField('step', formatValue(suggestion.timeStep, 's'));
    setSuggestionNote(
      suggestion.timeConstants.length > 0
        ? t('analysis.panel.timeConstants', {
            list: suggestion.timeConstants
              .map((c) => `${c.elementId} ${formatValue(c.seconds, 's')}`)
              .join(', '),
          })
        : t('analysis.panel.acPeriod'),
    );
  };

  return (
    <section className="panel" aria-labelledby={`${baseId}-title`}>
      <h2 id={`${baseId}-title`} className="h6 mb-2">
        {t('analysis.panel.title')}
      </h2>

      <label className="form-label small" htmlFor={`${baseId}-select`}>
        {t('analysis.panel.whatToFind')}
      </label>
      <select
        id={`${baseId}-select`}
        className="form-select form-select-sm mb-2"
        value={selectedId}
        onChange={(event) => select(event.target.value)}
      >
        {GROUPS.map((group) => (
          <optgroup key={group} label={GROUP_LABELS[group]}>
            {ANALYSES.filter((a) => a.group === group).map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <p className="small text-secondary">{spec.summary}</p>

      {spec.fields.map((field) => {
        const id = `${baseId}-${field.key}`;
        const value = values[field.key] ?? '';
        const label = (
          <label className="form-label small" htmlFor={id}>
            {field.label}
            {field.optional === true && (
              <span className="text-secondary"> {t('designer.props.optional')}</span>
            )}
          </label>
        );

        if (field.kind === 'number') {
          return (
            <div className="mb-2" key={field.key}>
              {label}
              <div className="input-group input-group-sm">
                <input
                  id={id}
                  className="form-control mono"
                  value={value}
                  autoComplete="off"
                  onChange={(e) => setField(field.key, e.target.value)}
                />
                {field.unit !== undefined && <span className="input-group-text">{field.unit}</span>}
              </div>
              {field.hint !== undefined && <div className="form-text">{field.hint}</div>}
            </div>
          );
        }

        if (field.kind === 'choice') {
          return (
            <div className="mb-2" key={field.key}>
              {label}
              <select
                id={id}
                className="form-select form-select-sm"
                value={value}
                onChange={(e) => setField(field.key, e.target.value)}
              >
                <option value="">{t('analysis.panel.choose')}</option>
                {field.choices?.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          );
        }

        const options =
          field.kind === 'node'
            ? (circuit?.nodes ?? []).map((n) => ({
                value: n,
                label:
                  circuit?.nodeLabels[n] !== undefined
                    ? `${n} (${circuit.nodeLabels[n]!.join(', ')})`
                    : n === '0'
                      ? t('analysis.panel.ground')
                      : n,
              }))
            : (circuit?.elements ?? [])
                .filter(
                  (e) => field.elementTypes === undefined || field.elementTypes.includes(e.type),
                )
                .map((e) => ({ value: e.id, label: `${e.id} (${e.type.replace(/_/g, ' ')})` }));
        const isPicking = picking?.key === field.key;
        return (
          <div className="mb-2" key={field.key}>
            {label}
            <div className="input-group input-group-sm">
              <select
                id={id}
                className="form-select"
                value={value}
                onChange={(e) => choose(field, e.target.value)}
              >
                <option value="">
                  {field.optional === true ? t('analysis.panel.none') : t('analysis.panel.choose')}
                </option>
                {options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className={`btn btn-outline-secondary${isPicking ? ' active' : ''}`}
                aria-pressed={isPicking}
                title={
                  field.kind === 'node'
                    ? t('analysis.panel.pickNodeHelp')
                    : t('analysis.panel.pickPartHelp')
                }
                onClick={() => (isPicking ? stopPicking() : startPicking(field))}
              >
                <i className="bi bi-crosshair" aria-hidden="true" />
                <span className="visually-hidden">
                  {t('analysis.panel.pick', { label: field.label })}
                </span>
              </button>
            </div>
            {field.hint !== undefined && <div className="form-text">{field.hint}</div>}
          </div>
        );
      })}

      {spec.id === 'transient' && (
        <div className="mb-2">
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm"
            disabled={circuit === undefined}
            onClick={suggest}
          >
            <i className="bi bi-magic" aria-hidden="true" /> {t('analysis.panel.suggest')}
          </button>
          {suggestionNote !== null && <div className="form-text">{suggestionNote}</div>}
        </div>
      )}

      {circuit === undefined && (
        <div className="alert alert-warning py-1 small" role="status">
          {t('analysis.panel.drawingErrors')}
        </div>
      )}
      {error !== null && (
        <div className="alert alert-danger py-1 small" role="alert">
          {error}
        </div>
      )}

      <button
        type="button"
        className="btn btn-primary btn-sm"
        disabled={circuit === undefined || status === 'running'}
        onClick={() => circuit !== undefined && void run(circuit, document)}
      >
        {status === 'running' ? (
          <>
            <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
            {t('analysis.panel.solving')}
          </>
        ) : (
          <>
            <i className="bi bi-play-fill" aria-hidden="true" /> {t('analysis.panel.solve')}
          </>
        )}
      </button>
    </section>
  );
}

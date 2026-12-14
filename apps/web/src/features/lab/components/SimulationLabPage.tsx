import { SAMPLES, compile, currentDocument, formatValue } from '@eee/circuit-engine';
import { useEffect, useId, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { VerificationBadge } from '../../analysis/components/VerificationBadge';
import { useCompiled } from '../../designer/hooks/useCompiled';
import { useDesignerStore } from '../../designer/store/designerStore';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { labAnnotations } from '../logic/annotate';
import { flowModelFor, frameAt, lanesAt, signalsOf } from '../logic/playback';
import { SPEEDS, useLabStore } from '../store/labStore';
import '../lab.css';
import { LabCanvas } from './LabCanvas';
import { LabPlots } from './LabPlots';
import { LabReadout } from './LabReadout';

/** Calls `advance` on every animation frame while the run is playing. */
function usePlaybackClock(playing: boolean): void {
  useEffect(() => {
    if (!playing) return undefined;
    let last = performance.now();
    let handle = requestAnimationFrame(function frame(now) {
      // A long pause (a hidden tab) must not make the run jump.
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      useLabStore.getState().advance(dt);
      handle = requestAnimationFrame(frame);
    });
    return () => cancelAnimationFrame(handle);
  }, [playing]);
}

/** Simulation Lab (docs/06 section 3): play a transient run on the schematic, with plots and readouts. */
export function SimulationLabPage() {
  const baseId = useId();
  const liveDoc = useDesignerStore((s) => currentDocument(s.session));
  const compiled = useCompiled(liveDoc);
  const lab = useLabStore();
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const animate = lab.animate && !reducedMotion;
  const [announcement, setAnnouncement] = useState('');
  usePlaybackClock(lab.playing);

  const { result, resultDoc } = lab;
  const doc = resultDoc ?? liveDoc;
  const isEmpty = Object.keys(doc.components).length === 0;
  const stale = result !== null && resultDoc !== liveDoc;

  // What the run is drawn with: the circuit it was solved from, compiled on its own, so the node names match.
  const resultCompiled = useMemo(
    () => (resultDoc === null ? null : compile(resultDoc)),
    [resultDoc],
  );
  const signals = useMemo(() => (result === null ? [] : signalsOf(result)), [result]);
  const shown = useMemo(
    () => signals.filter((s) => lab.probes.includes(s.id)),
    [signals, lab.probes],
  );
  const flowModel = useMemo(
    () =>
      result === null || resultDoc === null || resultCompiled === null
        ? null
        : flowModelFor(resultDoc, resultCompiled.terminalNodes, result),
    [result, resultDoc, resultCompiled],
  );

  const frame = useMemo(
    () => (result === null ? null : frameAt(result, lab.time)),
    [result, lab.time],
  );
  const lanes = useMemo(
    () => (flowModel === null || result === null ? [] : lanesAt(flowModel, result.time, lab.time)),
    [flowModel, result, lab.time],
  );
  const annotations = useMemo(
    () =>
      frame === null || resultDoc === null || resultCompiled === null
        ? []
        : labAnnotations(resultDoc, resultCompiled.terminalNodes, frame),
    [frame, resultDoc, resultCompiled],
  );

  // Parts with a plotted voltage or current, as ids for the canvas ring.
  const probedRefs = useMemo(
    () => new Set(lab.probes.filter((p) => /^[vip]:/.test(p)).map((p) => p.slice(2))),
    [lab.probes],
  );
  const probedIds = useMemo(
    () =>
      new Set(
        Object.values(doc.components)
          .filter((c) => probedRefs.has(c.ref))
          .map((c) => c.id),
      ),
    [doc, probedRefs],
  );
  const toggleParts = (ref: string): void => {
    const store = useLabStore.getState();
    const on = ['v', 'i'].every((k) => store.probes.includes(`${k}:${ref}`));
    for (const k of ['v', 'i']) {
      const id = `${k}:${ref}`;
      if (store.probes.includes(id) === on) store.toggleProbe(id);
    }
  };

  const run = (): void => {
    if (compiled.circuit === undefined) return;
    setAnnouncement('Solving…');
    void useLabStore
      .getState()
      .run(compiled.circuit, liveDoc)
      .then(() => {
        const s = useLabStore.getState();
        setAnnouncement(
          s.status === 'ready' ? 'Run started.' : (s.error ?? 'The simulation did not run.'),
        );
      });
  };

  const stopTime = result?.stopTime ?? 0;
  const canRun = compiled.circuit !== undefined && compiled.source === liveDoc && !isEmpty;

  return (
    <>
      <h1 className="h4">Simulation Lab</h1>
      <p className="text-secondary">
        Play a transient run on your circuit. The engine solves it once and checks it; pausing and
        moving through time then read the stored result.
      </p>

      {isEmpty && result === null ? (
        <section className="panel" aria-labelledby={`${baseId}-empty`}>
          <h2 id={`${baseId}-empty`} className="h6">
            There is no circuit to simulate yet
          </h2>
          <p className="small">
            Draw one in the <Link to="/designer">Circuit Designer</Link>, or open an example here.
          </p>
          <label className="form-label small" htmlFor={`${baseId}-example`}>
            Open an example circuit
          </label>
          <select
            id={`${baseId}-example`}
            className="form-select form-select-sm w-auto"
            value=""
            onChange={(event) => {
              if (event.target.value !== '')
                useDesignerStore.getState().openSample(event.target.value);
            }}
          >
            <option value="">Choose…</option>
            {SAMPLES.map((sample) => (
              <option key={sample.key} value={sample.key}>
                {sample.label}
              </option>
            ))}
          </select>
        </section>
      ) : (
        <div className="lab">
          <section className="panel" aria-labelledby={`${baseId}-setup`}>
            <h2 id={`${baseId}-setup`} className="h6">
              Run
            </h2>
            <label className="form-label small" htmlFor={`${baseId}-stop`}>
              Stop time
            </label>
            <div className="input-group input-group-sm mb-1">
              <input
                id={`${baseId}-stop`}
                className="form-control"
                value={lab.stop}
                placeholder="for example 5m"
                onChange={(event) => lab.setField('stop', event.target.value)}
              />
              <span className="input-group-text">s</span>
            </div>
            <label className="form-label small" htmlFor={`${baseId}-step`}>
              Time step
            </label>
            <div className="input-group input-group-sm mb-1">
              <input
                id={`${baseId}-step`}
                className="form-control"
                value={lab.step}
                placeholder="for example 10u"
                onChange={(event) => lab.setField('step', event.target.value)}
              />
              <span className="input-group-text">s</span>
            </div>
            <label className="form-label small" htmlFor={`${baseId}-initial`}>
              Initial state
            </label>
            <select
              id={`${baseId}-initial`}
              className="form-select form-select-sm mb-2"
              value={lab.initial}
              onChange={(event) =>
                lab.setInitial(event.target.value as 'zero' | 'specified' | 'dc')
              }
            >
              <option value="zero">All capacitors and inductors empty</option>
              <option value="specified">The parts' initial voltage and current</option>
              <option value="dc">The DC operating point</option>
            </select>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary mb-1"
              onClick={() => lab.suggest(compiled.circuit)}
            >
              Suggest from circuit
            </button>
            {lab.note !== null && <p className="small text-secondary">{lab.note}</p>}

            <div className="lab__transport my-2" role="group" aria-label="Playback">
              {lab.playing ? (
                <button type="button" className="btn btn-sm btn-primary" onClick={lab.pause}>
                  <i className="bi bi-pause-fill" aria-hidden="true" /> Pause
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={!canRun && !(result !== null && !stale)}
                  onClick={() => (result !== null && !stale ? lab.play() : run())}
                >
                  <i className="bi bi-play-fill" aria-hidden="true" />{' '}
                  {result !== null && !stale && lab.time > 0 && lab.time < stopTime
                    ? 'Resume'
                    : 'Run'}
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                disabled={result === null}
                onClick={lab.stopPlayback}
              >
                <i className="bi bi-stop-fill" aria-hidden="true" /> Stop
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                disabled={result === null && lab.status !== 'error'}
                onClick={lab.reset}
              >
                <i className="bi bi-arrow-counterclockwise" aria-hidden="true" /> Reset
              </button>
            </div>

            <label className="form-label small" htmlFor={`${baseId}-speed`}>
              Speed
            </label>
            <select
              id={`${baseId}-speed`}
              className="form-select form-select-sm mb-2"
              value={lab.speed}
              onChange={(event) => lab.setSpeed(Number(event.target.value))}
            >
              {SPEEDS.map((s) => (
                <option key={s} value={s}>
                  {s}×
                </option>
              ))}
            </select>
            <div className="form-check">
              <input
                id={`${baseId}-loop`}
                type="checkbox"
                className="form-check-input"
                checked={lab.loop}
                onChange={(event) => lab.setLoop(event.target.checked)}
              />
              <label className="form-check-label small" htmlFor={`${baseId}-loop`}>
                Repeat
              </label>
            </div>
            <div className="form-check">
              <input
                id={`${baseId}-animate`}
                type="checkbox"
                className="form-check-input"
                checked={animate}
                disabled={reducedMotion}
                onChange={(event) => lab.setAnimate(event.target.checked)}
              />
              <label className="form-check-label small" htmlFor={`${baseId}-animate`}>
                Animate current flow
                {reducedMotion && ' (off: your system asks for reduced motion)'}
              </label>
            </div>

            <p className="small mt-2 mb-0" role="status" aria-live="polite">
              {lab.status === 'solving' ? 'Solving…' : announcement}
            </p>
          </section>

          <div>
            {lab.error !== null && (
              <div className="alert alert-danger py-2 small" role="alert">
                {lab.error}
                {lab.diagnostics.length > 0 && (
                  <ul className="mb-0">
                    {lab.diagnostics.map((d, i) => (
                      <li key={`${d.code}-${i}`}>
                        {d.message}
                        {d.suggestion !== undefined && ` ${d.suggestion}`}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {stale && (
              <div className="alert alert-warning py-2 small" role="status">
                The circuit in the Designer has changed since this run.{' '}
                <button
                  type="button"
                  className="btn btn-link btn-sm p-0 align-baseline"
                  onClick={lab.reset}
                >
                  Discard this run
                </button>{' '}
                to simulate the current circuit.
              </div>
            )}

            <LabCanvas
              doc={doc}
              annotations={annotations}
              lanes={lanes}
              animate={animate}
              probed={probedIds}
              onProbe={(id) => {
                const ref = doc.components[id]?.ref;
                if (ref !== undefined && result !== null) toggleParts(ref);
              }}
            />

            {result !== null && frame !== null && (
              <section className="panel mt-3" aria-label="Results of the run">
                <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
                  <h2 className="h6 mb-0">Transient run</h2>
                  <VerificationBadge report={result.verification} />
                  <span className="small text-secondary">
                    {result.steps} steps of {formatValue(result.timeStep, 's')}
                  </span>
                </div>
                <label className="form-label small mb-0" htmlFor={`${baseId}-time`}>
                  Time: <span className="mono">{formatValue(frame.time, 's')}</span> of{' '}
                  <span className="mono">{formatValue(stopTime, 's')}</span>
                </label>
                <input
                  id={`${baseId}-time`}
                  type="range"
                  className="form-range lab__scrub"
                  min={0}
                  max={stopTime}
                  step={stopTime / 1000}
                  value={lab.time}
                  aria-valuetext={formatValue(frame.time, 's')}
                  onChange={(event) => lab.seek(Number(event.target.value))}
                />
                {flowModel !== null && flowModel.undetermined.length > 0 && (
                  <p className="small text-secondary">
                    {flowModel.undetermined.length} wire
                    {flowModel.undetermined.length === 1 ? '' : 's'} are drawn without current flow:
                    the drawing does not say how the current divides there (for example, a loop of
                    wires, or two grounds on one wire).
                  </p>
                )}
                <LabReadout
                  result={result}
                  frame={frame}
                  probed={probedRefs}
                  onToggle={toggleParts}
                />
                <details className="mb-2">
                  <summary className="small">Choose curves to plot</summary>
                  <fieldset className="small mt-1">
                    <legend className="visually-hidden">Curves to plot</legend>
                    {signals.map((s) => (
                      <div className="form-check form-check-inline" key={s.id}>
                        <input
                          id={`${baseId}-sig-${s.id}`}
                          type="checkbox"
                          className="form-check-input"
                          checked={lab.probes.includes(s.id)}
                          onChange={() => lab.toggleProbe(s.id)}
                        />
                        <label className="form-check-label mono" htmlFor={`${baseId}-sig-${s.id}`}>
                          {s.label}
                        </label>
                      </div>
                    ))}
                  </fieldset>
                </details>
                <LabPlots
                  time={result.time}
                  all={signals}
                  shown={shown}
                  cursor={frame.time}
                  onSeek={lab.seek}
                />
              </section>
            )}
          </div>
        </div>
      )}
    </>
  );
}

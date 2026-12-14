import { SAMPLES, compile, currentDocument, formatValue } from '@eee/circuit-engine';
import { useEffect, useId, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { useT } from '../../../i18n';
import { VerificationBadge } from '../../analysis/components/VerificationBadge';
import { useCompiled } from '../../designer/hooks/useCompiled';
import { useDesignerStore } from '../../designer/store/designerStore';
import { useCloudProjectStore } from '../../projects/store/cloudProjectStore';
import { SavedRunsPanel } from '../../runs/SavedRunsPanel';
import { runRequestFor } from '../../runs/runRequest';
import { labAnnotations } from '../logic/annotate';
import { openSavedRun } from '../logic/openRun';
import { flowModelFor, frameAt, lanesAt, signalsOf } from '../logic/playback';
import { SPEEDS, useLabStore } from '../store/labStore';
import '../lab.css';
import { LabCanvas } from './LabCanvas';
import { LabPlots } from './LabPlots';
import { LabReadout } from './LabReadout';

const SPLIT = '\u0001';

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
  const t = useT();
  const baseId = useId();
  const [params, setParams] = useSearchParams();
  const liveDoc = useDesignerStore((s) => currentDocument(s.session));
  const compiled = useCompiled(liveDoc);
  const lab = useLabStore();
  const project = useCloudProjectStore((s) => s.project);
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const animate = lab.animate && !reducedMotion;
  const [announcement, setAnnouncement] = useState('');
  const [savedRunsKey, setSavedRunsKey] = useState(0);
  usePlaybackClock(lab.playing);

  // A link such as /simulation?run=<id> opens a saved run, as the dashboard and the saved-run list do.
  const runParam = params.get('run');
  useEffect(() => {
    if (runParam === null) return;
    setParams({}, { replace: true });
    openSavedRun(runParam)
      .then(() => setAnnouncement(t('runs.opened')))
      .catch(() => setAnnouncement(t('runs.openFailed')));
  }, [runParam]); // eslint-disable-line react-hooks/exhaustive-deps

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
    setAnnouncement(t('lab.solving'));
    void useLabStore
      .getState()
      .run(compiled.circuit, liveDoc)
      .then(() => {
        const s = useLabStore.getState();
        setAnnouncement(s.status === 'ready' ? t('lab.started') : (s.error ?? t('lab.failed')));
      });
  };

  // A sentence with a link in it: the link's place is marked in the message and split around here.
  const [before = '', after = ''] = t('lab.empty.body', { designer: SPLIT }).split(SPLIT);
  const stopTime = result?.stopTime ?? 0;
  const canRun = compiled.circuit !== undefined && compiled.source === liveDoc && !isEmpty;
  const pending = useMemo(
    () => (result === null || lab.request === null ? null : runRequestFor(lab.request)),
    [result, lab.request],
  );

  return (
    <>
      <h1 className="h4">{t('lab.title')}</h1>
      <p className="text-secondary">{t('lab.intro')}</p>

      {isEmpty && result === null ? (
        <section className="panel" aria-labelledby={`${baseId}-empty`}>
          <h2 id={`${baseId}-empty`} className="h6">
            {t('lab.empty.title')}
          </h2>
          <p className="small">
            {before}
            <Link to="/designer">{t('lab.empty.designer')}</Link>
            {after}
          </p>
          <label className="form-label small" htmlFor={`${baseId}-example`}>
            {t('lab.example')}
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
            <option value="">{t('lab.example.choose')}</option>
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
              {t('lab.run.title')}
            </h2>
            <label className="form-label small" htmlFor={`${baseId}-stop`}>
              {t('lab.stopTime')}
            </label>
            <div className="input-group input-group-sm mb-1">
              <input
                id={`${baseId}-stop`}
                className="form-control"
                value={lab.stop}
                placeholder={t('lab.stopHint')}
                onChange={(event) => lab.setField('stop', event.target.value)}
              />
              <span className="input-group-text">s</span>
            </div>
            <label className="form-label small" htmlFor={`${baseId}-step`}>
              {t('lab.timeStep')}
            </label>
            <div className="input-group input-group-sm mb-1">
              <input
                id={`${baseId}-step`}
                className="form-control"
                value={lab.step}
                placeholder={t('lab.stepHint')}
                onChange={(event) => lab.setField('step', event.target.value)}
              />
              <span className="input-group-text">s</span>
            </div>
            <label className="form-label small" htmlFor={`${baseId}-initial`}>
              {t('lab.initial')}
            </label>
            <select
              id={`${baseId}-initial`}
              className="form-select form-select-sm mb-2"
              value={lab.initial}
              onChange={(event) =>
                lab.setInitial(event.target.value as 'zero' | 'specified' | 'dc')
              }
            >
              <option value="zero">{t('lab.initial.zero')}</option>
              <option value="specified">{t('lab.initial.specified')}</option>
              <option value="dc">{t('lab.initial.dc')}</option>
            </select>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary mb-1"
              onClick={() => lab.suggest(compiled.circuit)}
            >
              {t('lab.suggest')}
            </button>
            {lab.note !== null && <p className="small text-secondary">{lab.note}</p>}

            <div className="lab__transport my-2" role="group" aria-label={t('lab.playback')}>
              {lab.playing ? (
                <button type="button" className="btn btn-sm btn-primary" onClick={lab.pause}>
                  <i className="bi bi-pause-fill" aria-hidden="true" /> {t('lab.pause')}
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
                    ? t('lab.resume')
                    : t('lab.play')}
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                disabled={result === null}
                onClick={lab.stopPlayback}
              >
                <i className="bi bi-stop-fill" aria-hidden="true" /> {t('lab.stop')}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                disabled={result === null && lab.status !== 'error'}
                onClick={lab.reset}
              >
                <i className="bi bi-arrow-counterclockwise" aria-hidden="true" /> {t('lab.reset')}
              </button>
            </div>

            <label className="form-label small" htmlFor={`${baseId}-speed`}>
              {t('lab.speed')}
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
                {t('lab.repeat')}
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
                {t('lab.animate')}
                {reducedMotion && ` ${t('lab.animate.reduced')}`}
              </label>
            </div>

            <p className="small mt-2 mb-0" role="status" aria-live="polite">
              {lab.status === 'solving' ? t('lab.solving') : announcement}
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
                {t('lab.stale')}{' '}
                <button
                  type="button"
                  className="btn btn-link btn-sm p-0 align-baseline"
                  onClick={lab.reset}
                >
                  {t('lab.discard')}
                </button>{' '}
                {t('lab.staleTail')}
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
              <section className="panel mt-3" aria-label={t('lab.results')}>
                <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
                  <h2 className="h6 mb-0">{t('lab.run.heading')}</h2>
                  <VerificationBadge report={result.verification} />
                  <span className="small text-secondary">
                    {t('lab.steps', {
                      steps: result.steps,
                      step: formatValue(result.timeStep, 's'),
                    })}
                  </span>
                </div>
                <label className="form-label small mb-0" htmlFor={`${baseId}-time`}>
                  {t('lab.time')} <span className="mono">{formatValue(frame.time, 's')}</span>{' '}
                  {t('lab.timeOf')} <span className="mono">{formatValue(stopTime, 's')}</span>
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
                    {t('lab.noFlow', { count: flowModel.undetermined.length })}
                  </p>
                )}
                <LabReadout
                  result={result}
                  frame={frame}
                  probed={probedRefs}
                  onToggle={toggleParts}
                />
                <details className="mb-2">
                  <summary className="small">{t('lab.curves')}</summary>
                  <fieldset className="small mt-1">
                    <legend className="visually-hidden">{t('lab.curves.group')}</legend>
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

            <SavedRunsPanel
              projectId={project?.id ?? null}
              pending={stale ? null : pending}
              reloadKey={savedRunsKey}
              onOpen={(run) => {
                openSavedRun(run.id)
                  .then(() => setAnnouncement(t('runs.opened')))
                  .catch(() => setAnnouncement(t('runs.openFailed')));
                setSavedRunsKey((k) => k + 1);
              }}
            />
          </div>
        </div>
      )}
    </>
  );
}

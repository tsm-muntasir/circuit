import { formatValue } from '@eee/circuit-engine';
import { electricalKey, powerOfTraces, relateTraces, waveformProbes } from '@eee/lab-core';
import type { ProbeQuantity, Trace, WaveformStudy } from '@eee/lab-core';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../../i18n';
import { Cancelled } from '../state/solverClient';
import { useBenchStore } from '../state/benchStore';
import { studySolver } from '../state/studyClient';

/**
 * The waveform study of the bench (docs/AC_LAB.md): the voltage across and the current through the parts of the circuit as
 * they are wired, drawn over whole periods of the sources, from a transient solve of the bench in a worker. Next to the plots is
 * what is measured from the same samples: peak, mean, RMS, ripple, frequency, the phase of one trace against another and the
 * power. The numbers are the engine's samples measured, and are not worked out from a formula.
 */

type Ok = Extract<WaveformStudy, { ok: true }>;

const QUANTITY_KEY = {
  across: 'vlab.waves.across',
  through: 'vlab.waves.through',
  primary: 'vlab.waves.primary',
  secondary: 'vlab.waves.secondary',
  half1: 'vlab.waves.half1',
  half2: 'vlab.waves.half2',
  input: 'vlab.waves.input',
  output: 'vlab.waves.output',
  supply: 'vlab.waves.supply',
  supplyCurrent: 'vlab.waves.supplyCurrent',
} as const satisfies Record<ProbeQuantity, string>;

const REASON_KEY = {
  'no-source': 'vlab.waves.noSource',
  'no-probes': 'vlab.waves.noProbes',
  refused: 'vlab.waves.refused',
  failed: 'vlab.waves.failed',
} as const;

/** The strokes of the plots, from the theme's colours so that they follow it. */
const STROKES = ['var(--bs-primary)', 'var(--bs-danger)', 'var(--bs-success)', 'var(--bs-warning)'];

/** The number of plots that are drawn at once. */
const MAX_PLOTS = 4;

const WIDTH = 640;
const PLOT_HEIGHT = 96;
const MARGIN = { left: 8, right: 8, top: 10, bottom: 8 };

/** The traces to draw first: the source or the secondary, and the load. */
function defaultSelection(study: Ok): string[] {
  const first = study.traces.find((t) =>
    ['secondary', 'input', 'half1', 'supply'].includes(t.quantity),
  );
  const loads = study.traces.filter((t) => t.kind === 'voltage' && t.quantity === 'across');
  const last = loads.length > 0 ? loads[loads.length - 1] : undefined;
  const ids = [first?.id, last?.id].filter((x): x is string => x !== undefined);
  return ids.length > 0 ? [...new Set(ids)] : study.traces.slice(0, 2).map((t) => t.id);
}

function Plot({
  study,
  trace,
  index,
  label,
}: {
  study: Ok;
  trace: Trace;
  index: number;
  label: string;
}) {
  const { min, max } = trace.metrics;
  const span = max - min || Math.max(Math.abs(max), 1e-12) * 2 || 1;
  const low = min - span * 0.08;
  const high = max + span * 0.08;
  const t0 = study.time[0] ?? 0;
  const t1 = study.time[study.time.length - 1] ?? 1;
  const x = (t: number): number =>
    MARGIN.left + ((t - t0) / (t1 - t0 || 1)) * (WIDTH - MARGIN.left - MARGIN.right);
  const y = (v: number): number =>
    MARGIN.top + (1 - (v - low) / (high - low)) * (PLOT_HEIGHT - MARGIN.top - MARGIN.bottom);
  // Every sample that the window holds is drawn: the window is a few hundred to a few thousand points.
  const points = study.time.map((t, k) => `${x(t).toFixed(1)},${y(trace.values[k]!).toFixed(1)}`);
  const unit = trace.unit;
  return (
    <figure className="vlab-waves__plot mb-1">
      <figcaption className="small d-flex justify-content-between">
        <span>{label}</span>
        <span className="mono text-secondary">
          {formatValue(min, unit, { digits: 3 })} … {formatValue(max, unit, { digits: 3 })}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${WIDTH} ${PLOT_HEIGHT}`}
        className="vlab-waves__svg"
        role="img"
        aria-label={label}
        preserveAspectRatio="none"
      >
        <rect x="0" y="0" width={WIDTH} height={PLOT_HEIGHT} className="vlab-waves__bg" />
        {low < 0 && high > 0 && (
          <line
            x1={MARGIN.left}
            x2={WIDTH - MARGIN.right}
            y1={y(0)}
            y2={y(0)}
            className="vlab-waves__zero"
          />
        )}
        <polyline
          points={points.join(' ')}
          fill="none"
          stroke={STROKES[index % STROKES.length]}
          strokeWidth="1.6"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </figure>
  );
}

export function WaveformsPanel() {
  const t = useT();
  const doc = useBenchStore((s) => s.history.present);
  const key = useMemo(() => electricalKey(doc), [doc]);
  const probes = useMemo(() => waveformProbes(doc), [doc]);
  const [study, setStudy] = useState<WaveformStudy | null>(null);
  const [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState<string[] | null>(null);
  const [phaseA, setPhaseA] = useState('');
  const [phaseB, setPhaseB] = useState('');
  const [powerV, setPowerV] = useState('');
  const [powerI, setPowerI] = useState('');

  // The study is asked for when the circuit has stopped changing for a moment: it is a solve in time, and a drag or a typed value
  // makes many circuits.
  useEffect(() => {
    if (probes.length === 0) {
      setStudy({ ok: false, reason: 'no-probes' });
      setBusy(false);
      return undefined;
    }
    setBusy(true);
    let cancelled = false;
    const timer = setTimeout(() => {
      studySolver()
        .request(useBenchStore.getState().history.present)
        .then((result) => {
          if (cancelled) return;
          setStudy(result);
          setBusy(false);
        })
        .catch((error: unknown) => {
          if (cancelled || error instanceof Cancelled) return;
          setStudy({ ok: false, reason: 'failed' });
          setBusy(false);
        });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // The key is what the study depends on; the document changes for a move, which it does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const ok = study?.ok === true ? study : null;
  const selected = useMemo(() => {
    if (ok === null) return [];
    const wanted = chosen ?? defaultSelection(ok);
    return ok.traces.filter((tr) => wanted.includes(tr.id)).slice(0, MAX_PLOTS);
  }, [ok, chosen]);

  const labelOf = (tr: { ref: string; quantity: ProbeQuantity }): string =>
    t(QUANTITY_KEY[tr.quantity], { ref: tr.ref });
  const byId = (id: string): Trace | undefined => ok?.traces.find((tr) => tr.id === id);
  const unitOf = (tr: Trace): string => tr.unit;

  const toggle = (id: string): void => {
    const current = chosen ?? (ok === null ? [] : defaultSelection(ok));
    setChosen(
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id].slice(-MAX_PLOTS),
    );
  };

  const voltages = ok?.traces.filter((tr) => tr.kind === 'voltage') ?? [];
  const currents = ok?.traces.filter((tr) => tr.kind === 'current') ?? [];
  const a = byId(phaseA);
  const b = byId(phaseB);
  const phase = ok !== null && a !== undefined && b !== undefined ? relateTraces(ok, a, b) : null;
  const v = byId(powerV);
  const i = byId(powerI);
  const watts = ok !== null && v !== undefined && i !== undefined ? powerOfTraces(ok, v, i) : null;

  return (
    <div className="vlab-waves">
      <div role="status" aria-live="polite" className="small text-secondary mb-1">
        {busy && t('vlab.waves.computing')}
        {!busy && study !== null && !study.ok && (
          <span>
            {t(REASON_KEY[study.reason])}
            {study.reason === 'failed' && study.detail !== undefined && (
              <span className="mono"> {study.detail}</span>
            )}
          </span>
        )}
        {!busy && ok !== null && (
          <span>
            {t('vlab.waves.window', {
              periods: ok.periods,
              frequency: formatValue(ok.frequency, 'Hz', { digits: 4 }),
            })}
          </span>
        )}
      </div>
      {ok !== null && (
        <div className="row g-2">
          <div className="col-12 col-lg-3">
            <fieldset className="vlab-waves__probes">
              <legend className="small fw-semibold">{t('vlab.waves.probes')}</legend>
              <ul className="list-unstyled small mb-0">
                {ok.traces.map((tr) => (
                  <li key={tr.id}>
                    <label className="d-flex gap-1 align-items-center">
                      <input
                        type="checkbox"
                        className="form-check-input mt-0"
                        checked={selected.some((s) => s.id === tr.id)}
                        onChange={() => toggle(tr.id)}
                      />
                      <span>{labelOf(tr)}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          </div>
          <div className="col-12 col-lg-9">
            {selected.length === 0 && (
              <p className="small text-secondary">{t('vlab.waves.pick')}</p>
            )}
            {selected.map((tr, k) => (
              <Plot key={tr.id} study={ok} trace={tr} index={k} label={labelOf(tr)} />
            ))}
            {selected.length > 0 && (
              <div className="table-responsive">
                <table className="table table-sm table-bordered mb-2 vlab-waves__metrics">
                  <caption className="caption-top small">{t('vlab.waves.metrics')}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t('vlab.waves.trace')}</th>
                      <th scope="col">{t('vlab.waves.max')}</th>
                      <th scope="col">{t('vlab.waves.min')}</th>
                      <th scope="col">{t('vlab.waves.pp')}</th>
                      <th scope="col">{t('vlab.waves.mean')}</th>
                      <th scope="col">{t('vlab.waves.rms')}</th>
                      <th scope="col">{t('vlab.waves.acRms')}</th>
                      <th scope="col">{t('vlab.waves.ripple')}</th>
                      <th scope="col">{t('vlab.waves.frequency')}</th>
                      <th scope="col">{t('vlab.waves.piv')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.map((tr) => {
                      const m = tr.metrics;
                      const f = (x: number): string => formatValue(x, unitOf(tr), { digits: 4 });
                      return (
                        <tr key={tr.id}>
                          <th scope="row">{labelOf(tr)}</th>
                          <td className="mono">{f(m.max)}</td>
                          <td className="mono">{f(m.min)}</td>
                          <td className="mono">{f(m.peakToPeak)}</td>
                          <td className="mono">{f(m.mean)}</td>
                          <td className="mono">{f(m.rms)}</td>
                          <td className="mono">{f(m.acRms)}</td>
                          <td className="mono">
                            {m.rippleFactor === undefined ? '' : m.rippleFactor.toPrecision(3)}
                          </td>
                          <td className="mono">
                            {m.frequency === undefined
                              ? ''
                              : formatValue(m.frequency, 'Hz', { digits: 4 })}
                          </td>
                          <td className="mono">
                            {m.peakInverse === undefined ? '' : f(m.peakInverse)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div className="row g-2 small">
              <div className="col-12 col-md-6">
                <fieldset>
                  <legend className="small fw-semibold">{t('vlab.waves.phaseTitle')}</legend>
                  <div className="d-flex flex-wrap gap-1 align-items-center">
                    <select
                      className="form-select form-select-sm w-auto"
                      aria-label={t('vlab.waves.phaseFirst')}
                      value={phaseA}
                      onChange={(e) => setPhaseA(e.target.value)}
                    >
                      <option value="">{t('vlab.waves.choose')}</option>
                      {ok.traces.map((tr) => (
                        <option key={tr.id} value={tr.id}>
                          {labelOf(tr)}
                        </option>
                      ))}
                    </select>
                    <select
                      className="form-select form-select-sm w-auto"
                      aria-label={t('vlab.waves.phaseSecond')}
                      value={phaseB}
                      onChange={(e) => setPhaseB(e.target.value)}
                    >
                      <option value="">{t('vlab.waves.choose')}</option>
                      {ok.traces.map((tr) => (
                        <option key={tr.id} value={tr.id}>
                          {labelOf(tr)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="mono mb-0 mt-1" aria-live="polite">
                    {phase === null
                      ? t('vlab.waves.phaseHint')
                      : t('vlab.waves.phaseResult', {
                          phase: `${phase.phase.toFixed(1)}°`,
                          gain: phase.gain.toPrecision(4),
                        })}
                  </p>
                </fieldset>
              </div>
              <div className="col-12 col-md-6">
                <fieldset>
                  <legend className="small fw-semibold">{t('vlab.waves.powerTitle')}</legend>
                  <div className="d-flex flex-wrap gap-1 align-items-center">
                    <select
                      className="form-select form-select-sm w-auto"
                      aria-label={t('vlab.waves.powerVoltage')}
                      value={powerV}
                      onChange={(e) => setPowerV(e.target.value)}
                    >
                      <option value="">{t('vlab.waves.choose')}</option>
                      {voltages.map((tr) => (
                        <option key={tr.id} value={tr.id}>
                          {labelOf(tr)}
                        </option>
                      ))}
                    </select>
                    <select
                      className="form-select form-select-sm w-auto"
                      aria-label={t('vlab.waves.powerCurrent')}
                      value={powerI}
                      onChange={(e) => setPowerI(e.target.value)}
                    >
                      <option value="">{t('vlab.waves.choose')}</option>
                      {currents.map((tr) => (
                        <option key={tr.id} value={tr.id}>
                          {labelOf(tr)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="mono mb-0 mt-1" aria-live="polite">
                    {watts === null
                      ? t('vlab.waves.powerHint')
                      : t('vlab.waves.powerResult', {
                          real: formatValue(watts.real, 'W', { digits: 4 }),
                          reactive: formatValue(watts.reactive, 'var', { digits: 4 }),
                          apparent: formatValue(watts.apparent, 'VA', { digits: 4 }),
                          factor: watts.powerFactor.toFixed(3),
                        })}
                  </p>
                </fieldset>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

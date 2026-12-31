import { formatValue } from '@eee/circuit-engine';
import { digital, electricalKey } from '@eee/lab-core';
import { useEffect, useId, useMemo, useState } from 'react';
import { useT } from '../../../i18n';
import type { MessageKey } from '../../../i18n';
import { useBenchStore } from '../state/benchStore';
import { between, levelAt, stretches, ticks, wordAt } from './timingGeometry';

/**
 * The timing diagram of the bench (docs/DIGITAL_LAB.md section 7): the level of every net that a logic pin is on, in time, from
 * the event-driven simulation of the logic with the delays of the parts and the clocks of the bench. Two cursors measure a time
 * between two points and the frequency of that period; a group of signals is read as a number at a cursor; a violation of the
 * set-up or hold time of a part, or of its narrowest clock pulse, is listed with its time. The levels are those of the
 * simulation, drawn: nothing is worked out from a formula.
 */

type Study = digital.DigitalStudy;
type Ok = Extract<Study, { ok: true }>;

const DURATIONS = [0, 100, 1000, 10_000, 100_000, 1_000_000, 10_000_000, 100_000_000] as const;
const LANE_WIDTH = 720;
const LANE_HEIGHT = 28;

const KIND_KEY = {
  setup: 'vlab.timing.violation.setup',
  hold: 'vlab.timing.violation.hold',
  pulse: 'vlab.timing.violation.pulse',
} as const satisfies Record<string, MessageKey>;

/** The class of a stretch: a lane draws a high at the top, a low at the bottom, an unknown as a band across, and nothing as a line. */
const LEVEL_CLASS = {
  0: 'vlab-timing__low',
  1: 'vlab-timing__high',
  X: 'vlab-timing__unknown',
  Z: 'vlab-timing__none',
} as const;

function Lane({
  signal,
  end,
  label,
  cursors,
  onPick,
}: {
  signal: digital.StudySignal;
  end: number;
  label: string;
  cursors: readonly (number | undefined)[];
  onPick: (t: number) => void;
}) {
  const x = (t: number): number => (t / end) * LANE_WIDTH;
  const top = 5;
  const bottom = LANE_HEIGHT - 5;
  const parts = stretches(signal.trace, end);
  const path: string[] = [];
  let previous: number | undefined;
  for (const s of parts) {
    const y = s.level === 1 ? top : s.level === 0 ? bottom : (top + bottom) / 2;
    if (previous === undefined) path.push(`M${x(s.from).toFixed(1)},${y}`);
    else path.push(`L${x(s.from).toFixed(1)},${previous}`, `L${x(s.from).toFixed(1)},${y}`);
    path.push(`L${x(s.to).toFixed(1)},${y}`);
    previous = y;
  }
  return (
    <svg
      viewBox={`0 0 ${LANE_WIDTH} ${LANE_HEIGHT}`}
      className="vlab-timing__lane"
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
      onClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        onPick(Math.round(((e.clientX - box.left) / box.width) * end));
      }}
    >
      <rect x="0" y="0" width={LANE_WIDTH} height={LANE_HEIGHT} className="vlab-timing__bg" />
      {parts
        .filter((s) => s.level === 'X')
        .map((s) => (
          <rect
            key={`x${s.from}`}
            x={x(s.from)}
            y={top}
            width={Math.max(1, x(s.to) - x(s.from))}
            height={bottom - top}
            className={LEVEL_CLASS.X}
          />
        ))}
      <path
        d={path.join(' ')}
        fill="none"
        className="vlab-timing__trace"
        vectorEffect="non-scaling-stroke"
      />
      {cursors.map(
        (c, k) =>
          c !== undefined && (
            <line
              key={k}
              x1={x(c)}
              x2={x(c)}
              y1="0"
              y2={LANE_HEIGHT}
              className="vlab-timing__cursor"
              vectorEffect="non-scaling-stroke"
            />
          ),
      )}
    </svg>
  );
}

export function TimingPanel() {
  const t = useT();
  const id = useId();
  const doc = useBenchStore((s) => s.history.present);
  const key = useMemo(() => electricalKey(doc), [doc]);
  const [ideal, setIdeal] = useState(false);
  const [duration, setDuration] = useState<number>(0);
  const [study, setStudy] = useState<Study | null>(null);
  const [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState<string[] | null>(null);
  const [showConstants, setShowConstants] = useState(false);
  const [cursorA, setCursorA] = useState<number | undefined>(undefined);
  const [cursorB, setCursorB] = useState<number | undefined>(undefined);
  const [next, setNext] = useState<'a' | 'b'>('a');

  // The run is made when the circuit has stopped changing for a moment, as the waveforms are.
  useEffect(() => {
    setBusy(true);
    const timer = setTimeout(() => {
      try {
        setStudy(
          digital.digitalStudy(useBenchStore.getState().history.present, {
            scale: ideal ? 0 : 1,
            ...(duration > 0 && { durationNs: duration }),
          }),
        );
      } catch {
        setStudy({ ok: false, reason: 'no-logic' });
      }
      setBusy(false);
    }, 400);
    return () => clearTimeout(timer);
    // The key is what the run depends on; the document changes for a move, which it does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ideal, duration]);

  const ok: Ok | null = study?.ok === true ? study : null;
  const shown = useMemo(() => {
    if (ok === null) return [];
    const wanted = chosen ?? ok.signals.filter((s) => !s.constant).map((s) => s.id);
    return ok.signals.filter(
      (s) => wanted.includes(s.id) && (showConstants || !s.constant || chosen !== null),
    );
  }, [ok, chosen, showConstants]);

  const end = ok?.durationPs ?? 0;
  const pick = (time: number): void => {
    if (next === 'a') {
      setCursorA(time);
      setNext('b');
    } else {
      setCursorB(time);
      setNext('a');
    }
  };
  const measure = between(cursorA, cursorB);
  const timeText = (ps: number): string => formatValue(ps / 1e12, 's', { digits: 4 });
  const toggle = (signalId: string): void => {
    const current = chosen ?? ok?.signals.filter((s) => !s.constant).map((s) => s.id) ?? [];
    setChosen(
      current.includes(signalId) ? current.filter((x) => x !== signalId) : [...current, signalId],
    );
  };
  const wordTraces = shown.filter((s) => s.role === 'output').map((s) => s.trace);
  const word =
    cursorA === undefined || wordTraces.length === 0 ? undefined : wordAt(wordTraces, cursorA);

  return (
    <div className="vlab-timing">
      <div className="d-flex flex-wrap gap-2 align-items-end mb-2">
        <div className="small">
          <label htmlFor={`${id}-duration`}>{t('vlab.timing.duration')}</label>
          <select
            id={`${id}-duration`}
            className="form-select form-select-sm"
            value={duration}
            onChange={(e) => setDuration(Number(e.target.value))}
          >
            {DURATIONS.map((d) => (
              <option key={d} value={d}>
                {d === 0 ? t('vlab.timing.auto') : formatValue(d * 1e-9, 's', { digits: 3 })}
              </option>
            ))}
          </select>
        </div>
        <div className="form-check small">
          <input
            id={`${id}-ideal`}
            type="checkbox"
            className="form-check-input"
            checked={ideal}
            onChange={(e) => setIdeal(e.target.checked)}
          />
          <label htmlFor={`${id}-ideal`} className="form-check-label">
            {t('vlab.timing.ideal')}
          </label>
        </div>
        <div className="form-check small">
          <input
            id={`${id}-constants`}
            type="checkbox"
            className="form-check-input"
            checked={showConstants}
            onChange={(e) => setShowConstants(e.target.checked)}
          />
          <label htmlFor={`${id}-constants`} className="form-check-label">
            {t('vlab.timing.constants')}
          </label>
        </div>
        <div className="small">
          <label htmlFor={`${id}-a`}>{t('vlab.timing.cursorA')}</label>
          <input
            id={`${id}-a`}
            type="number"
            className="form-control form-control-sm"
            value={cursorA === undefined ? '' : cursorA / 1000}
            min={0}
            step="any"
            onChange={(e) =>
              setCursorA(
                e.target.value === '' ? undefined : Math.round(Number(e.target.value) * 1000),
              )
            }
          />
        </div>
        <div className="small">
          <label htmlFor={`${id}-b`}>{t('vlab.timing.cursorB')}</label>
          <input
            id={`${id}-b`}
            type="number"
            className="form-control form-control-sm"
            value={cursorB === undefined ? '' : cursorB / 1000}
            min={0}
            step="any"
            onChange={(e) =>
              setCursorB(
                e.target.value === '' ? undefined : Math.round(Number(e.target.value) * 1000),
              )
            }
          />
        </div>
      </div>
      <div role="status" aria-live="polite" className="small text-secondary mb-1">
        {busy && t('vlab.timing.computing')}
        {!busy && study !== null && !study.ok && t('vlab.timing.noLogic')}
        {!busy && ok !== null && ok.truncated && t('vlab.timing.truncated')}
        {!busy &&
          ok?.oscillation !== undefined &&
          t('vlab.timing.oscillation', {
            time: timeText(ok.oscillation.time),
            nets: ok.oscillation.nets.join(', '),
          })}
        {!busy &&
          ok !== null &&
          !ok.truncated &&
          ok.oscillation === undefined &&
          t('vlab.timing.window', {
            duration: timeText(ok.durationPs),
            clocks: ok.clocks.length,
          })}
      </div>
      {ok !== null && (
        <div className="row g-2">
          <div className="col-12 col-lg-3">
            <fieldset className="vlab-timing__signals">
              <legend className="small fw-semibold">{t('vlab.timing.signals')}</legend>
              <ul className="list-unstyled small mb-0">
                {ok.signals.map((s) => (
                  <li key={s.id}>
                    <label className="d-flex gap-1 align-items-center">
                      <input
                        type="checkbox"
                        className="form-check-input mt-0"
                        checked={shown.some((x) => x.id === s.id)}
                        onChange={() => toggle(s.id)}
                      />
                      <span>{s.label}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          </div>
          <div className="col-12 col-lg-9">
            {shown.length === 0 && <p className="small text-secondary">{t('vlab.timing.pick')}</p>}
            <div className="vlab-timing__rows">
              {shown.map((s) => (
                <div key={s.id} className="vlab-timing__row">
                  <span className="vlab-timing__name small">{s.label}</span>
                  <Lane
                    signal={s}
                    end={end}
                    label={s.label}
                    cursors={[cursorA, cursorB]}
                    onPick={pick}
                  />
                  <span className="vlab-timing__value mono small" aria-live="off">
                    {cursorA === undefined ? '' : String(levelAt(s.trace, cursorA))}
                  </span>
                </div>
              ))}
              <div className="vlab-timing__axis small text-secondary mono" aria-hidden="true">
                {ticks(end, 5).map((tick) => (
                  <span key={tick} style={{ left: `${(tick / end) * 100}%` }}>
                    {timeText(tick)}
                  </span>
                ))}
              </div>
            </div>
            <p className="mono small mb-1" aria-live="polite">
              {measure === undefined
                ? t('vlab.timing.cursorHint')
                : t('vlab.timing.between', {
                    dt: timeText(measure.dt),
                    frequency:
                      measure.frequency === undefined
                        ? '—'
                        : formatValue(measure.frequency, 'Hz', { digits: 4 }),
                  })}
              {word !== undefined && ` ${t('vlab.timing.word', { word })}`}
            </p>
            <h3 className="h6 mt-2 mb-1">{t('vlab.timing.violations')}</h3>
            {ok.violations.length === 0 ? (
              <p className="small text-secondary mb-1">{t('vlab.timing.noViolations')}</p>
            ) : (
              <ul className="small mb-1">
                {ok.violations.slice(0, 20).map((v, k) => (
                  <li key={k}>
                    {t(KIND_KEY[v.kind], {
                      time: timeText(v.time),
                      part: v.process,
                      pin: v.label ?? v.pin,
                      gap: timeText(v.gap ?? 0),
                      limit: timeText(v.limit ?? 0),
                    })}
                  </li>
                ))}
              </ul>
            )}
            <h3 className="h6 mt-2 mb-1">{t('vlab.timing.states')}</h3>
            <p className="small mono mb-0">
              {ok.parts.map((p) => `${p.ref} (${p.device}): ${p.state}`).join('   ')}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

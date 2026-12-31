import { formatValue } from '@eee/circuit-engine';
import { electricalKey, frequencyResponse, responseProbes } from '@eee/lab-core';
import type { FrequencyResponse, Probe } from '@eee/lab-core';
import { useEffect, useId, useMemo, useState } from 'react';
import { useT } from '../../../i18n';
import type { MessageKey } from '../../../i18n';
import { BodePlot } from '../../analysis/components/BodePlot';
import type { BodeData } from '../../analysis/logic/run';
import { useBenchStore } from '../state/benchStore';

/**
 * The frequency response of the bench (docs/ANALOG_LAB.md section 6): the gain and the phase of one probe against another as the
 * function generator's frequency is swept, drawn on the logarithmic frequency axis, with what is read from the curve: the gain of
 * the passband, the -3 dB frequencies, the bandwidth, the gain-bandwidth product, the peaking and the roll-off. The curve is the
 * AC solve of the circuit as it is wired, with the op-amp's gain and pole in it, and the numbers are measured on it.
 */

const REASON_KEY = {
  'no-probe': 'vlab.response.noProbe',
  'no-source': 'vlab.response.noSource',
  'not-together': 'vlab.response.notTogether',
  failed: 'vlab.response.failed',
} as const satisfies Record<string, MessageKey>;

const STARTS = [1, 10, 100, 1000, 10000] as const;
const STOPS = [1000, 10000, 100000, 1e6, 1e7] as const;

/** The input to choose first: the generator's own output, or what is across the input of the circuit. */
function defaultInput(probes: readonly Probe[]): string {
  const source = probes.find((p) => p.quantity === 'supply' || p.quantity === 'input');
  return source?.id ?? probes[0]?.id ?? '';
}

/** The output to choose first: the last part that has a voltage across it, which is the load of most circuits. */
function defaultOutput(probes: readonly Probe[], input: string): string {
  const loads = probes.filter((p) => p.quantity === 'across' && p.id !== input);
  return loads[loads.length - 1]?.id ?? '';
}

export function ResponsePanel() {
  const t = useT();
  const id = useId();
  const doc = useBenchStore((s) => s.history.present);
  const key = useMemo(() => electricalKey(doc), [doc]);
  const probes = useMemo(() => responseProbes(doc), [doc]);
  const [chosenInput, setInput] = useState('');
  const [chosenOutput, setOutput] = useState('');
  const [start, setStart] = useState<number>(10);
  const [stop, setStop] = useState<number>(1e7);
  const [result, setResult] = useState<FrequencyResponse | null>(null);
  const [busy, setBusy] = useState(false);

  // A choice that the bench no longer has gives way to the default.
  const input = probes.some((p) => p.id === chosenInput) ? chosenInput : defaultInput(probes);
  const output = probes.some((p) => p.id === chosenOutput)
    ? chosenOutput
    : defaultOutput(probes, input);

  // The sweep is worked out when the circuit has stopped changing for a moment, as the waveforms are.
  useEffect(() => {
    if (input === '' || output === '' || start >= stop) {
      setResult(input === '' || output === '' ? { ok: false, reason: 'no-probe' } : null);
      setBusy(false);
      return undefined;
    }
    setBusy(true);
    const timer = setTimeout(() => {
      try {
        setResult(
          frequencyResponse(useBenchStore.getState().history.present, {
            input,
            output,
            startHz: start,
            stopHz: stop,
          }),
        );
      } catch {
        setResult({ ok: false, reason: 'failed' });
      }
      setBusy(false);
    }, 400);
    return () => clearTimeout(timer);
    // The key is what the sweep depends on; the document changes for a move, which it does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, input, output, start, stop]);

  const ok = result?.ok === true ? result : null;
  const bode: BodeData | null = useMemo(
    () =>
      ok === null
        ? null
        : {
            points: ok.points.map((p) => ({
              frequencyHz: p.frequency,
              magnitudeDb: p.gainDb,
              phaseDeg: p.phase,
            })),
            cutoffs: [ok.metrics.lowCutoff, ok.metrics.highCutoff].filter(
              (f): f is number => f !== undefined,
            ),
            peakFrequencyHz: ok.metrics.peak.frequency,
            unit: 'V/V',
          },
    [ok],
  );
  const labelOf = (p: Probe): string => t('vlab.response.probe', { ref: p.ref });
  const decibels = (x: number): string => `${x.toFixed(2)} dB`;
  const hz = (f: number | undefined): string =>
    f === undefined ? '—' : formatValue(f, 'Hz', { digits: 4 });

  return (
    <div className="vlab-response">
      <div className="d-flex flex-wrap gap-2 align-items-end mb-2">
        <div className="small">
          <label htmlFor={`${id}-input`}>{t('vlab.response.input')}</label>
          <select
            id={`${id}-input`}
            className="form-select form-select-sm"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          >
            {probes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.quantity === 'supply'
                  ? t('vlab.response.generator', { ref: p.ref })
                  : labelOf(p)}
              </option>
            ))}
          </select>
        </div>
        <div className="small">
          <label htmlFor={`${id}-output`}>{t('vlab.response.output')}</label>
          <select
            id={`${id}-output`}
            className="form-select form-select-sm"
            value={output}
            onChange={(e) => setOutput(e.target.value)}
          >
            <option value="">{t('vlab.response.choose')}</option>
            {probes
              .filter((p) => p.id !== input)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {labelOf(p)}
                </option>
              ))}
          </select>
        </div>
        <div className="small">
          <label htmlFor={`${id}-from`}>{t('vlab.response.from')}</label>
          <select
            id={`${id}-from`}
            className="form-select form-select-sm"
            value={start}
            onChange={(e) => setStart(Number(e.target.value))}
          >
            {STARTS.map((f) => (
              <option key={f} value={f}>
                {formatValue(f, 'Hz', { digits: 3 })}
              </option>
            ))}
          </select>
        </div>
        <div className="small">
          <label htmlFor={`${id}-to`}>{t('vlab.response.to')}</label>
          <select
            id={`${id}-to`}
            className="form-select form-select-sm"
            value={stop}
            onChange={(e) => setStop(Number(e.target.value))}
          >
            {STOPS.map((f) => (
              <option key={f} value={f}>
                {formatValue(f, 'Hz', { digits: 3 })}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div role="status" aria-live="polite" className="small text-secondary mb-1">
        {busy && t('vlab.response.computing')}
        {!busy && start >= stop && t('vlab.response.range')}
        {!busy && result !== null && !result.ok && (
          <span>
            {t(REASON_KEY[result.reason])}
            {result.reason === 'failed' && result.detail !== undefined && (
              <span className="mono"> {result.detail}</span>
            )}
          </span>
        )}
      </div>
      {ok !== null && bode !== null && (
        <div className="row g-2">
          <div className="col-12 col-lg-8">
            <BodePlot data={bode} />
          </div>
          <div className="col-12 col-lg-4">
            <table className="table table-sm table-bordered vlab-response__metrics">
              <caption className="caption-top small">{t('vlab.response.metrics')}</caption>
              <tbody>
                <tr>
                  <th scope="row">{t('vlab.response.reference')}</th>
                  <td className="mono">
                    {ok.metrics.reference.toPrecision(4)} ({decibels(ok.metrics.referenceDb)})
                  </td>
                </tr>
                <tr>
                  <th scope="row">{t('vlab.response.highCutoff')}</th>
                  <td className="mono">{hz(ok.metrics.highCutoff)}</td>
                </tr>
                <tr>
                  <th scope="row">{t('vlab.response.lowCutoff')}</th>
                  <td className="mono">{hz(ok.metrics.lowCutoff)}</td>
                </tr>
                <tr>
                  <th scope="row">{t('vlab.response.bandwidth')}</th>
                  <td className="mono">{hz(ok.metrics.bandwidth)}</td>
                </tr>
                <tr>
                  <th scope="row">{t('vlab.response.gbw')}</th>
                  <td className="mono">{hz(ok.metrics.gainBandwidth)}</td>
                </tr>
                <tr>
                  <th scope="row">{t('vlab.response.peaking')}</th>
                  <td className="mono">{decibels(ok.metrics.peakingDb)}</td>
                </tr>
                <tr>
                  <th scope="row">{t('vlab.response.rolloff')}</th>
                  <td className="mono">
                    {ok.metrics.rolloff === undefined
                      ? '—'
                      : `${ok.metrics.rolloff.toFixed(1)} dB/decade`}
                  </td>
                </tr>
                <tr>
                  <th scope="row">{t('vlab.response.phaseHigh')}</th>
                  <td className="mono">
                    {ok.metrics.phaseAtHighCutoff === undefined
                      ? '—'
                      : `${ok.metrics.phaseAtHighCutoff.toFixed(1)}°`}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

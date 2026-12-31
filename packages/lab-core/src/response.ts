import { solveACSweep, unwrapPhases } from '@eee/circuit-engine';
import { dynamicBench } from './dynamic.ts';
import type { BenchDocument } from './document.ts';
import { settleBench } from './simulate.ts';
import { probeNets, waveformProbes } from './waveforms.ts';
import type { Probe } from './waveforms.ts';

/**
 * The frequency response of a bench (docs/ANALOG_LAB.md section 5): the gain and the phase between two voltages of the circuit
 * as the generator's frequency is swept, from the engine's phasor analysis of the bench as it is wired (the small signal about
 * its operating point, with the capacitances and the single pole of the op-amp's model in). The measures are taken from the
 * points: the level of the passband, the -3 dB corners, the bandwidth, the gain-bandwidth product, the peaking and the slope.
 */

export interface ResponsePoint {
  frequency: number;
  /** The output over the input, as a ratio. */
  gain: number;
  gainDb: number;
  /** The phase of the output ahead of the input, in degrees, without the jumps of 360. */
  phase: number;
}

export interface ResponseMetrics {
  /** The gain of the passband, as a ratio and in decibels: the gain at the lowest frequency of a response that is flat there, otherwise the peak. */
  reference: number;
  referenceDb: number;
  /** The frequencies at which the response crosses 3 dB below the reference, going up and going down. */
  lowCutoff: number | undefined;
  highCutoff: number | undefined;
  /** The width between them, or the high cutoff alone for a response that is flat down to the lowest frequency. */
  bandwidth: number | undefined;
  /** The reference gain times the high cutoff: the gain-bandwidth product of an amplifier, in hertz. */
  gainBandwidth: number | undefined;
  /** The highest gain, as a ratio, and where. */
  peak: { frequency: number; gain: number };
  /** How far the peak is above the reference, in decibels: 0 for a response that is flat. */
  peakingDb: number;
  /** The phase at the high and the low cutoff. */
  phaseAtHighCutoff: number | undefined;
  phaseAtLowCutoff: number | undefined;
  /** The slope above the high cutoff, in decibels a decade, from the top of the sweep. */
  rolloff: number | undefined;
}

export type FrequencyResponse =
  | {
      ok: true;
      input: string;
      output: string;
      points: ResponsePoint[];
      metrics: ResponseMetrics;
    }
  | { ok: false; reason: 'no-probe' | 'no-source' | 'not-together' | 'failed'; detail?: string };

export interface ResponseOptions {
  /** The probe the gain is measured against, and the one it is measured at. */
  input: string;
  output: string;
  startHz?: number;
  stopHz?: number;
  pointsPerDecade?: number;
}

export const RESPONSE_START = 10;
export const RESPONSE_STOP = 1e7;
export const RESPONSE_POINTS_PER_DECADE = 20;

/** The probes that can be the input or the output of a response: the voltages. */
export const responseProbes = (doc: BenchDocument): Probe[] =>
  waveformProbes(doc).filter((p) => p.kind === 'voltage');

/** The measures of a response from its points (frequencies rising). */
export function measureResponse(points: readonly ResponsePoint[]): ResponseMetrics {
  const first = points[0]!;
  let peak = first;
  for (const p of points) if (p.gain > peak.gain) peak = p;
  // A response that is at least half its peak at the lowest frequency is flat there: its level is that.
  const reference = first.gain >= 0.5 * peak.gain ? first.gain : peak.gain;
  const level = reference / Math.SQRT2;
  const crossings: { frequency: number; phase: number; direction: 'rising' | 'falling' }[] = [];
  for (let k = 1; k < points.length; k += 1) {
    const a = points[k - 1]!;
    const b = points[k]!;
    if ((a.gain - level) * (b.gain - level) >= 0 || a.gain === b.gain) continue;
    // Linear in the decibels and the logarithm of the frequency: the corner is found to a small part of the step.
    const dbLevel = 20 * Math.log10(level);
    const t = (dbLevel - a.gainDb) / (b.gainDb - a.gainDb);
    const logf = Math.log10(a.frequency) + t * (Math.log10(b.frequency) - Math.log10(a.frequency));
    crossings.push({
      frequency: 10 ** logf,
      phase: a.phase + t * (b.phase - a.phase),
      direction: b.gain > a.gain ? 'rising' : 'falling',
    });
  }
  const rising = crossings.find((c) => c.direction === 'rising');
  const falling = [...crossings].reverse().find((c) => c.direction === 'falling');
  const bandwidth =
    falling === undefined
      ? undefined
      : rising !== undefined
        ? falling.frequency - rising.frequency
        : first.gain >= 0.5 * peak.gain
          ? falling.frequency
          : undefined;
  // The slope from the last half decade of the sweep.
  const last = points[points.length - 1]!;
  const before = [...points].reverse().find((p) => p.frequency <= last.frequency / 3.1623);
  const rolloff =
    before !== undefined && falling !== undefined && before.frequency > falling.frequency
      ? (last.gainDb - before.gainDb) / Math.log10(last.frequency / before.frequency)
      : undefined;
  return {
    reference,
    referenceDb: 20 * Math.log10(reference),
    lowCutoff: rising?.frequency,
    highCutoff: falling?.frequency,
    bandwidth,
    gainBandwidth: falling === undefined ? undefined : reference * falling.frequency,
    peak: { frequency: peak.frequency, gain: peak.gain },
    peakingDb: 20 * Math.log10(peak.gain / reference),
    phaseAtHighCutoff: falling?.phase,
    phaseAtLowCutoff: rising?.phase,
    rolloff,
  };
}

/** The gain and phase of one probe against another, over a sweep of the generator's frequency. */
export function frequencyResponse(doc: BenchDocument, options: ResponseOptions): FrequencyResponse {
  const inputNets = probeNets(doc, options.input);
  const outputNets = probeNets(doc, options.output);
  if (inputNets === undefined || outputNets === undefined) return { ok: false, reason: 'no-probe' };
  const settled = settleBench(doc);
  const bench = dynamicBench(doc, settled);
  const island = bench.islandOf.get(outputNets[0]);
  if (
    island === undefined ||
    bench.islandOf.get(outputNets[1]) !== island ||
    bench.islandOf.get(inputNets[0]) !== island ||
    bench.islandOf.get(inputNets[1]) !== island
  )
    return { ok: false, reason: 'not-together' };
  const entry = bench.islands[island]!;
  const sources = entry.circuit.elements.filter((e) => e.type === 'ac_voltage');
  if (sources.length === 0) return { ok: false, reason: 'no-source' };
  // The source that the input probe is of, when the bench has several: the instrument it names.
  const ref = options.input.split(':')[0]!;
  const source = sources.find((e) => e.id === `${ref}.V`) ?? sources[0]!;
  const node = (net: string): string => entry.names.get(net)!;
  const startHz = options.startHz ?? RESPONSE_START;
  const stopHz = options.stopHz ?? RESPONSE_STOP;
  const decades = Math.log10(stopHz / startHz);
  const count = Math.min(
    1999,
    Math.max(2, Math.round(decades * (options.pointsPerDecade ?? RESPONSE_POINTS_PER_DECADE)) + 1),
  );
  const sweep = (nets: readonly [string, string]) =>
    solveACSweep(entry.circuit, {
      input: source.id,
      output: { kind: 'voltage', positive: node(nets[0]), negative: node(nets[1]) },
      startHz,
      stopHz,
      points: count,
      spacing: 'log',
    });
  const out = sweep(outputNets);
  const inn = sweep(inputNets);
  if (out.status !== 'ok')
    return { ok: false, reason: 'failed', detail: out.diagnostics[0]?.message };
  if (inn.status !== 'ok')
    return { ok: false, reason: 'failed', detail: inn.diagnostics[0]?.message };
  const gains = out.points.map((p, k) => {
    const q = inn.points[k]!;
    return { f: p.frequencyHz, gain: p.magnitude / q.magnitude, phase: p.phaseDeg - q.phaseDeg };
  });
  const phases = unwrapPhases(gains.map((g) => ((((g.phase + 180) % 360) + 360) % 360) - 180));
  const points: ResponsePoint[] = gains.map((g, k) => ({
    frequency: g.f,
    gain: g.gain,
    gainDb: 20 * Math.log10(g.gain),
    phase: phases[k]!,
  }));
  return {
    ok: true,
    input: options.input,
    output: options.output,
    points,
    metrics: measureResponse(points),
  };
}

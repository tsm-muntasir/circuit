import { MAX_OUTPUT_POINTS, waveformOf } from '@eee/circuit-engine';
import type { TransientSolved } from '@eee/circuit-engine';
import {
  crossingFrequency,
  fundamental,
  lastPeriods,
  peakInverse,
  phaseDifference,
  power,
  stats,
} from './ac/measure.ts';
import type { PowerMetrics, Stats } from './ac/measure.ts';
import { objectDef } from './catalogue.ts';
import { EARTH_VERTEX, jackVertex, resolveNets, terminalVertex } from './connectivity.ts';
import type { BenchDocument, PlacedPart } from './document.ts';
import { alignStep, dynamicBench, solveWindow } from './dynamic.ts';
import { settleBench } from './simulate.ts';

/**
 * The waveform study of a bench (docs/AC_LAB.md): the voltage across and the current through the parts of the circuit, over
 * whole periods of its sources, from a transient solve of the bench as it is wired. Nothing here is drawn from a formula: the
 * traces are the engine's samples, and what is reported of each (peak, mean, RMS, ripple, frequency, the phase of one against
 * another, the power) is measured from those samples by `ac/measure.ts`.
 *
 * The circuit is started from its steady state when it has a source that varies and a part with memory (see `warmStart`), so
 * a rectifier with a filter shows its ripple and not its switch-on.
 */

/** What a probe is of: the part and what is measured. The words are for the application to put into a language. */
export type ProbeQuantity =
  | 'across'
  | 'through'
  | 'primary'
  | 'secondary'
  | 'half1'
  | 'half2'
  | 'input'
  | 'output'
  | 'supply'
  | 'supplyCurrent';

export interface Probe {
  /** Stable while the bench is: `R1:across`. */
  id: string;
  ref: string;
  quantity: ProbeQuantity;
  kind: 'voltage' | 'current';
  unit: 'V' | 'A';
  /** What the part is, for a diode a trace of its voltage has a peak inverse voltage. */
  partType: string;
}

interface ProbeSource extends Probe {
  /** Two nets, the voltage of the first above the second. */
  nets?: readonly [string, string];
  /** An element of the compiled bench, whose current is the trace (into its first terminal times `sign`). */
  element?: string;
  sign?: 1 | -1;
}

/** The pairs of terminals of the parts that are not of two terminals: what a person would put a probe across. */
const PAIRS: Readonly<Record<string, readonly (readonly [ProbeQuantity, string, string])[]>> = {
  transformer: [
    ['primary', 'P1', 'P2'],
    ['secondary', 'S1', 'S2'],
  ],
  'transformer-ct': [
    ['primary', 'P1', 'P2'],
    ['half1', 'S1', 'CT'],
    ['half2', 'S2', 'CT'],
    ['secondary', 'S1', 'S2'],
  ],
  'bridge-rectifier': [
    ['input', 'AC1', 'AC2'],
    ['output', '+', '-'],
  ],
};

/** The parts with two terminals whose current is the one of their element: resistors, capacitors, inductors, the diodes. */
const THROUGH = new Set([
  'resistor',
  'capacitor',
  'capacitor-electrolytic',
  'inductor',
  'diode',
  'led',
  'zener',
]);

function partProbes(part: PlacedPart, netOf: (v: string) => string | undefined): ProbeSource[] {
  const def = objectDef(part.type);
  if (def === undefined) return [];
  const net = (terminal: string): string | undefined => netOf(terminalVertex(part.id, terminal));
  const out: ProbeSource[] = [];
  const base = { ref: part.ref, partType: part.type } as const;
  const pairs = PAIRS[part.type];
  if (pairs !== undefined) {
    for (const [quantity, a, b] of pairs) {
      const na = net(a);
      const nb = net(b);
      if (na !== undefined && nb !== undefined && na !== nb)
        out.push({
          ...base,
          id: `${part.ref}:${quantity}`,
          quantity,
          kind: 'voltage',
          unit: 'V',
          nets: [na, nb],
        });
    }
    return out;
  }
  if (def.terminals.length === 2) {
    const [a, b] = def.terminals.map((t) => t.name) as [string, string];
    const na = net(a);
    const nb = net(b);
    if (na !== undefined && nb !== undefined && na !== nb) {
      out.push({
        ...base,
        id: `${part.ref}:across`,
        quantity: 'across',
        kind: 'voltage',
        unit: 'V',
        nets: [na, nb],
      });
      if (THROUGH.has(part.type))
        out.push({
          ...base,
          id: `${part.ref}:through`,
          quantity: 'through',
          kind: 'current',
          unit: 'A',
          element: part.ref,
          sign: 1,
        });
    }
  }
  return out;
}

/**
 * The probes the bench offers: for each part and each source on the table, the voltages and currents that have both their ends
 * wired. They are listed before anything is solved.
 */
function probeSources(doc: BenchDocument): ProbeSource[] {
  const res = resolveNets(doc);
  const netOf = (v: string): string | undefined => res.netOf.get(v);
  const out: ProbeSource[] = [];
  for (const instrument of doc.instruments) {
    if (instrument.type === 'mains') {
      const l = netOf(jackVertex(instrument.id, 'L'));
      const n = netOf(jackVertex(instrument.id, 'N'));
      const base = { ref: instrument.ref, partType: 'mains' } as const;
      if (l !== undefined && n !== undefined && l !== n) {
        out.push({
          ...base,
          id: `${instrument.ref}:supply`,
          quantity: 'supply',
          kind: 'voltage',
          unit: 'V',
          nets: [l, n],
        });
        out.push({
          ...base,
          id: `${instrument.ref}:supplyCurrent`,
          quantity: 'supplyCurrent',
          kind: 'current',
          unit: 'A',
          element: `${instrument.ref}.V`,
          // The current into the plus of a source that delivers power is negative: the supply's is what it delivers.
          sign: -1,
        });
      }
    }
    if (instrument.type === 'fgen') {
      const out1 = netOf(jackVertex(instrument.id, 'OUT'));
      const earth = netOf(EARTH_VERTEX);
      if (out1 !== undefined && earth !== undefined && out1 !== earth)
        out.push({
          ref: instrument.ref,
          partType: 'fgen',
          id: `${instrument.ref}:supply`,
          quantity: 'supply',
          kind: 'voltage',
          unit: 'V',
          nets: [out1, earth],
        });
    }
  }
  for (const part of doc.parts) out.push(...partProbes(part, netOf));
  return out;
}

/** The two nets that a voltage probe is across, by the id of the probe, for the analyses that are not in time. */
export function probeNets(doc: BenchDocument, id: string): readonly [string, string] | undefined {
  return probeSources(doc).find((p) => p.id === id)?.nets;
}

/** The probes of a bench, for the list the application offers. */
export function waveformProbes(doc: BenchDocument): Probe[] {
  return probeSources(doc).map((p) => ({
    id: p.id,
    ref: p.ref,
    quantity: p.quantity,
    kind: p.kind,
    unit: p.unit,
    partType: p.partType,
  }));
}

export interface TraceMetrics {
  max: number;
  min: number;
  peakToPeak: number;
  mean: number;
  rms: number;
  /** The RMS of what is left when the mean is taken away. */
  acRms: number;
  /** acRms / |mean|: the ripple factor, when the mean is not nothing. */
  rippleFactor: number | undefined;
  /** The frequency of the trace, from its crossings of the middle of its range. */
  frequency: number | undefined;
  /** The peak of the component at the frequency of the study, and its phase in degrees as a cosine. */
  fundamental: { amplitude: number; phase: number };
  /** For a diode's voltage: the most it is reversed. */
  peakInverse: number | undefined;
}

export interface Trace extends Probe {
  values: number[];
  metrics: TraceMetrics;
}

export type WaveformStudy =
  | {
      ok: true;
      /** The times of the samples: the window the traces are over, from zero. */
      time: number[];
      /** The frequency of the slowest source, which the window is a whole number of periods of. */
      frequency: number;
      periods: number;
      /** The window the metrics are taken over: the last whole periods of the record. */
      from: number;
      to: number;
      traces: Trace[];
    }
  | { ok: false; reason: 'no-source' | 'no-probes' | 'refused' | 'failed'; detail?: string };

export interface StudyOptions {
  /** The probes to solve for: all that the bench offers by default. */
  probes?: readonly string[];
  /** The periods of the slowest source that the record is over. */
  periods?: number;
  /** The samples in each period of the fastest. */
  samplesPerPeriod?: number;
}

/** The number of samples a period of the fastest source is drawn with, at least. */
export const STUDY_SAMPLES = 200;
export const STUDY_PERIODS = 4;
/** The most steps a study is solved in. */
export const STUDY_MAX_STEPS = 12_000;

function metricsOf(
  time: readonly number[],
  values: readonly number[],
  frequency: number,
  from: number,
  to: number,
  diode: boolean,
): TraceMetrics {
  const record = { time, values };
  const s: Stats = stats(record, from, to);
  return {
    max: s.max,
    min: s.min,
    peakToPeak: s.peakToPeak,
    mean: s.mean,
    rms: s.rms,
    acRms: s.acRms,
    rippleFactor:
      Math.abs(s.mean) > 1e-12 * Math.max(1, s.rms) ? s.acRms / Math.abs(s.mean) : undefined,
    frequency: crossingFrequency(record, from, to),
    fundamental: fundamental(record, frequency, from, to),
    peakInverse: diode ? peakInverse(record, from, to) : undefined,
  };
}

/**
 * Solves the bench in time and returns the traces of its probes. `ok: false` says why there is nothing to show: no source that
 * varies, no part wired between two nets, a window that would take more steps than a study is allowed, or a solve that failed.
 */
export function studyBench(doc: BenchDocument, options: StudyOptions = {}): WaveformStudy {
  const all = probeSources(doc);
  const wanted =
    options.probes === undefined ? all : all.filter((p) => options.probes!.includes(p.id));
  if (wanted.length === 0) return { ok: false, reason: 'no-probes' };

  const settled = settleBench(doc);
  const bench = dynamicBench(doc, settled);
  const islandsUsed = new Set<number>();
  for (const probe of wanted) {
    for (const net of probe.nets ?? []) {
      const index = bench.islandOf.get(net);
      if (index !== undefined) islandsUsed.add(index);
    }
    if (probe.element !== undefined) {
      const owner = bench.compiled.elements.find((e) => e.element.id === probe.element);
      const index =
        owner === undefined
          ? undefined
          : bench.islandOf.get(Object.values(owner.element.nodes)[0]!);
      if (index !== undefined) islandsUsed.add(index);
    }
  }
  const sources = [...islandsUsed].flatMap((i) =>
    bench.islands[i]!.circuit.elements.filter(
      (e) => e.type === 'ac_voltage' || e.type === 'ac_current',
    ),
  );
  if (sources.length === 0) return { ok: false, reason: 'no-source' };
  const frequencies = sources.map((s) => waveformOf(s.params).frequency);
  const slowest = Math.min(...frequencies);
  const fastest = Math.max(...frequencies);
  const period = 1 / slowest;
  let periods = options.periods ?? STUDY_PERIODS;
  const perPeriod = options.samplesPerPeriod ?? STUDY_SAMPLES;
  const wantedStep = Math.min(period / perPeriod, 1 / (fastest * perPeriod));
  const aligned = alignStep(sources, wantedStep);
  // The window is a whole number of the slowest period; if it needs too many steps, fewer periods are drawn, down to two.
  while (periods > 2 && (periods * period) / aligned.step > STUDY_MAX_STEPS) periods -= 1;
  const steps = Math.round((periods * period) / aligned.step);
  if (steps > STUDY_MAX_STEPS || steps + 1 > MAX_OUTPUT_POINTS)
    return { ok: false, reason: 'refused', detail: `${steps}` };
  const step = (periods * period) / steps;

  const results = new Map<number, TransientSolved>();
  for (const index of islandsUsed) {
    const outcome = solveWindow(bench.islands[index]!.circuit, periods * period, step, true);
    if (!outcome.ok)
      return { ok: false, reason: 'failed', detail: outcome.diagnostics[0]?.message };
    results.set(index, outcome.result);
  }
  const first = results.values().next().value as TransientSolved;
  const time = [...first.time];
  const series = (net: string): number[] | undefined => {
    const index = bench.islandOf.get(net);
    if (index === undefined) return undefined;
    const entry = bench.islands[index]!;
    const result = results.get(index);
    const name = entry.names.get(net);
    if (result === undefined || name === undefined) return undefined;
    return result.nodeVoltages[name] ?? new Array<number>(result.time.length).fill(0);
  };

  const { from, to } = lastPeriods({ time, values: time }, slowest, periods);
  const traces: Trace[] = [];
  for (const { nets, element, sign, ...probe } of wanted) {
    let values: number[] | undefined;
    if (nets !== undefined) {
      const plus = series(nets[0]);
      const minus = series(nets[1]);
      if (plus !== undefined && minus !== undefined) values = plus.map((v, k) => v - minus[k]!);
    } else if (element !== undefined) {
      const owner = bench.compiled.elements.find((e) => e.element.id === element);
      const index =
        owner === undefined
          ? undefined
          : bench.islandOf.get(Object.values(owner.element.nodes)[0]!);
      const result = index === undefined ? undefined : results.get(index);
      values = result?.elementCurrents[element]?.map((v) => v * (sign ?? 1));
    }
    if (values === undefined || values.length !== time.length) continue;
    traces.push({
      ...probe,
      values,
      metrics: metricsOf(
        time,
        values,
        slowest,
        from,
        to,
        probe.partType === 'diode' && probe.kind === 'voltage',
      ),
    });
  }
  if (traces.length === 0) return { ok: false, reason: 'no-probes' };
  return { ok: true, time, frequency: slowest, periods, from, to, traces };
}

/** The phase of one trace ahead of another at the frequency of the study, in degrees, and the ratio of their amplitudes there. */
export function relateTraces(
  study: Extract<WaveformStudy, { ok: true }>,
  first: Trace,
  second: Trace,
): { phase: number; gain: number } {
  return phaseDifference(
    { time: study.time, values: first.values },
    { time: study.time, values: second.values },
    study.frequency,
    study.from,
    study.to,
  );
}

/** The real, reactive and apparent power of a voltage trace and a current trace, and the power factor, over the window of the study. */
export function powerOfTraces(
  study: Extract<WaveformStudy, { ok: true }>,
  voltage: Trace,
  current: Trace,
): PowerMetrics {
  return power(study.time, voltage.values, current.values, study.from, study.to);
}

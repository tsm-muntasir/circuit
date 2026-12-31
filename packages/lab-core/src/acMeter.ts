import { ZERO, isNonlinear, sub } from '@eee/circuit-engine';
import type { Circuit, Complex, TransientSolved } from '@eee/circuit-engine';
import { mainsPanel } from './ac/mains.ts';
import { DMM_ACCURACY_AC, dmmPanel, fgenPanel } from './instruments.ts';
import {
  chooseMethod,
  dynamicBench,
  nodeSeries,
  planMeasure,
  rmsOf,
  solvePhasors,
  solveWindow,
  withJumps,
} from './dynamic.ts';
import type { MeasurePlan } from './dynamic.ts';
import type { MeterWiring } from './netlist.ts';
import type { BenchDocument } from './document.ts';
import type { Settled } from './simulate.ts';

/**
 * The AC functions of the multimeter (docs/virtual-lab/03 section 5). The reading is the true RMS of the AC part of
 * what the meter is across. When every AC source in the island is a sine of one frequency it is read from the
 * phasors of the AC solve (the magnitude over the square root of two). Otherwise the island is solved in time, left
 * to settle, and the RMS is taken over ten periods of the slowest source. Which method gave the number is part of
 * the reading, and a frequency outside the band the accuracy is stated for is flagged.
 */

export interface AcReading {
  method: 'none' | 'phasor' | 'transient';
  /** Volts or amperes RMS, or, when `mean` is set, the mean of the waveform: what a meter in a DC mode reads of a varying signal. */
  value: number;
  mean?: boolean;
  /** The frequency of the source, or the lowest of them. */
  frequency?: number;
  outOfBand: boolean;
  /** The solve passed the engine's checks, and for a time solve the last two halves of the window agree. */
  verified: boolean;
  failed?: string;
}

const isAcMode = (mode: string): boolean => mode === 'vac' || mode === 'maac' || mode === 'aac';
const isDcMode = (mode: string): boolean => mode === 'vdc' || mode === 'madc' || mode === 'adc';

/** What the meter reads: the volts between two nodes, or the current through its shunt. */
function quantity(
  mode: string,
  wiring: MeterWiring,
): { node: string; between?: string; element?: string } {
  if (mode === 'vac' || mode === 'vdc') return { node: wiring.vohm, between: wiring.com };
  if (mode === 'maac' || mode === 'madc')
    return { node: wiring.ma, ...(wiring.shuntMa && { element: wiring.shuntMa }) };
  return { node: wiring.a10, ...(wiring.shuntA && { element: wiring.shuntA }) };
}

const inBand = (hz: number): boolean => hz >= DMM_ACCURACY_AC.minHz && hz <= DMM_ACCURACY_AC.maxHz;

function transientRms(
  circuit: Circuit,
  read: (result: TransientSolved) => number[] | undefined,
  plan: MeasurePlan,
): { value: number; mean: number; verified: boolean } | { error: string } {
  const outcome = solveWindow(circuit, plan.stopTime, plan.step);
  if (!outcome.ok) return { error: outcome.diagnostics.map((d) => d.message).join(' ') };
  const raw = read(outcome.result);
  if (raw === undefined) return { value: 0, mean: 0, verified: outcome.result.verification.verified };
  const { time, values: series } = withJumps(outcome.result.time, raw, outcome.jumps);
  const from = plan.settle;
  const to = plan.settle + plan.window;
  // Mean-square and mean over the window, then the AC part: sqrt(mean of squares - square of the mean).
  let area = 0;
  let squares = 0;
  let span = 0;
  let firstHalf = 0;
  let secondHalf = 0;
  const middle = from + plan.window / 2;
  for (let i = 1; i < time.length; i += 1) {
    const a = Math.max(time[i - 1]!, from);
    const b = Math.min(time[i]!, to);
    if (b <= a) continue;
    const width = b - a;
    const va =
      series[i - 1]! +
      ((series[i]! - series[i - 1]!) * (a - time[i - 1]!)) / (time[i]! - time[i - 1]!);
    const vb =
      series[i - 1]! +
      ((series[i]! - series[i - 1]!) * (b - time[i - 1]!)) / (time[i]! - time[i - 1]!);
    area += (width * (va + vb)) / 2;
    const square = (width * (va * va + va * vb + vb * vb)) / 3;
    squares += square;
    span += width;
    if (b <= middle) firstHalf += square;
    else if (a >= middle) secondHalf += square;
  }
  if (span <= 0) return { error: 'The record is shorter than the window.' };
  const mean = area / span;
  const value = Math.sqrt(Math.max(0, squares / span - mean * mean));
  // The circuit has settled when the second half of the window has as much in it as the first.
  const settled =
    firstHalf === 0 && secondHalf === 0
      ? true
      : Math.abs(secondHalf - firstHalf) <= 0.02 * Math.max(firstHalf, secondHalf);
  return { value, mean, verified: outcome.result.verification.verified && settled };
}

export function acReadings(doc: BenchDocument, settled: Settled): Map<string, AcReading> {
  const out = new Map<string, AcReading>();
  // A meter in a DC mode reads the mean of what it is across. That is the DC solution (the sources at their mean) unless the circuit
  // has a device that is not linear and a source that varies: a rectifier's output is not the rectification of the mean. Only
  // then is it read from a solve in time.
  const varies = doc.instruments.some(
    (i) =>
      (i.type === 'fgen' && fgenPanel(i).output) || (i.type === 'mains' && mainsPanel(i).output),
  );
  const meters = doc.instruments.filter(
    (i) =>
      i.type === 'dmm' &&
      (isAcMode(dmmPanel(i).mode) || (varies && isDcMode(dmmPanel(i).mode))),
  );
  if (meters.length === 0) return out;
  const bench = dynamicBench(doc, settled);
  for (const instrument of meters) {
    const panel = dmmPanel(instrument);
    const wiring = bench.compiled.meters.get(instrument.id);
    if (wiring === undefined) continue;
    const q = quantity(panel.mode, wiring);
    const index = bench.islandOf.get(q.node);
    // A current function with nothing in its jack, or an open fuse, has nothing to read: no current.
    if (index === undefined || (q.between === undefined && q.element === undefined)) {
      out.set(instrument.id, { method: 'none', value: 0, outOfBand: false, verified: true });
      continue;
    }
    const entry = bench.islands[index]!;
    const mean = isDcMode(panel.mode);
    if (mean && !entry.circuit.elements.some(isNonlinear)) continue;
    const method = chooseMethod(entry.circuit);
    const sources = entry.circuit.elements.filter(
      (e) => e.type === 'ac_voltage' || e.type === 'ac_current',
    );
    const frequencies = sources.map((s) => s.params['frequency'] as number);
    const lowest = frequencies.length > 0 ? Math.min(...frequencies) : undefined;
    const outOfBand = frequencies.some((f) => !inBand(f));
    if (method.method === 'none') {
      out.set(instrument.id, { method: 'none', value: 0, outOfBand: false, verified: true });
      continue;
    }
    if (method.method === 'phasor') {
      const solved = solvePhasors(entry.circuit, method.frequency);
      if (!solved.ok) {
        out.set(instrument.id, {
          method: 'phasor',
          value: 0,
          outOfBand,
          verified: false,
          failed: solved.diagnostics.map((d) => d.message).join(' '),
        });
        continue;
      }
      const result = solved.result;
      let peak: Complex = ZERO;
      if (q.between !== undefined) {
        const at = (node: string): Complex => {
          const name = entry.names.get(node);
          return name === undefined ? ZERO : (result.nodeVoltages[name] ?? ZERO);
        };
        peak = sub(at(q.node), at(q.between));
      } else if (q.element !== undefined) {
        peak = result.elements[q.element]?.current ?? ZERO;
      }
      out.set(instrument.id, {
        method: 'phasor',
        value: rmsOf(peak),
        frequency: method.frequency,
        outOfBand,
        verified: result.verification.verified,
      });
      continue;
    }
    const plan = planMeasure(entry.circuit);
    if ('refused' in plan) {
      out.set(instrument.id, {
        method: 'transient',
        value: 0,
        ...(lowest !== undefined && { frequency: lowest }),
        outOfBand,
        verified: false,
        failed: `The reading needs ${plan.steps} steps, which is more than the bench will solve.`,
      });
      continue;
    }
    const reading = transientRms(
      entry.circuit,
      (result) => {
        if (q.between !== undefined) {
          const a = nodeSeries(entry, result, q.node);
          const b = nodeSeries(entry, result, q.between);
          return a === undefined || b === undefined ? undefined : a.map((v, i) => v - b[i]!);
        }
        return q.element === undefined ? undefined : result.elementCurrents[q.element];
      },
      plan,
    );
    out.set(
      instrument.id,
      'error' in reading
        ? {
            method: 'transient',
            value: 0,
            ...(lowest !== undefined && { frequency: lowest }),
            outOfBand,
            verified: false,
            failed: reading.error,
          }
        : {
            method: 'transient',
            value: mean ? reading.mean : reading.value,
            ...(mean && { mean: true }),
            ...(lowest !== undefined && { frequency: lowest }),
            outOfBand,
            verified: reading.verified,
          },
    );
  }
  return out;
}

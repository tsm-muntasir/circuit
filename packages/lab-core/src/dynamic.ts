import {
  MAX_OUTPUT_POINTS,
  isNonlinear,
  solveAC,
  solveTransient,
  suggestTransientSettings,
  waveformEdges,
  waveformOf,
} from '@eee/circuit-engine';
import type {
  ACSolved,
  Circuit,
  Complex,
  Diagnostic,
  Element,
  TransientSolved,
} from '@eee/circuit-engine';
import { SCOPE_MODEL } from './instruments.ts';
import type { BenchDocument } from './document.ts';
import { compile, islandCircuits } from './netlist.ts';
import type { Compiled, IslandCircuit } from './netlist.ts';
import type { Settled } from './simulate.ts';
import type { RefusalCause, ScopeGrid } from './scope.ts';

/**
 * The solves that follow time and frequency (docs/virtual-lab/04 section 6): the transient solve of the islands a scope
 * or an AC meter reads, on a time grid chosen from the time base and the circuit, and the phasor solve of an island
 * whose sources are all sines of one frequency. Both are the engine's own solvers on the islands of the compiled bench.
 */

const isSource = (e: Element): boolean => e.type === 'ac_voltage' || e.type === 'ac_current';
const jumps = (e: Element): boolean =>
  ['square', 'pulse', 'sawtooth'].includes(waveformOf(e.params).shape);

/** The sources of a circuit that vary in time, with their frequencies. */
export function acSources(circuits: readonly Circuit[]): Element[] {
  return circuits.flatMap((c) => c.elements.filter(isSource));
}

export interface GridRequest {
  /** The seconds per division of the screen. */
  timeDiv: number;
  /** The divisions the trigger point is to the right of the centre. */
  hPosition: number;
  /** The islands that are solved. */
  circuits: readonly Circuit[];
  /** Elements whose time constants the grid does not have to follow: the scope's own input capacitance. */
  ignore?: ReadonlySet<string>;
  /**
   * Resistors of the instruments that measure (the input resistance of a scope or a meter, which are not part of the circuit's
   * dynamics): taken out of the circuit when its time constants are worked out. With them in, an inductor in a series loop with a
   * capacitor has the 1 megohm of a probe for the resistance it sees, which gives it a time constant of ten nanoseconds that is
   * not in the circuit at all.
   */
  loads?: ReadonlySet<string>;
}

/** The input resistances and other loads of the instruments in a compiled bench: every resistor they own but the output resistance of a source. */
export function measuringLoads(compiled: Compiled): Set<string> {
  return new Set(
    compiled.elements
      .filter(
        (e) =>
          e.owner.kind === 'instrument' &&
          e.element.type === 'resistor' &&
          !e.element.id.endsWith('.Rout') &&
          !e.element.id.endsWith('.Rtest'),
      )
      .map((e) => e.element.id),
  );
}

export type GridPlan =
  | { ok: true; stopTime: number; grid: ScopeGrid }
  | { ok: false; cause: RefusalCause; steps: number; max: number };

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/**
 * Makes the step finer, if it has to be, so that the edges of the fastest jumping source fall on points of the grid:
 * its period is a whole number of steps, and a whole number of them that makes both edges a whole number of steps from
 * the start of the period (the duty is taken to the nearest percent). The step count is a multiple of the denominator of
 * the duty, and even, as the engine wants.
 */
export function alignStep(
  sources: readonly Element[],
  step: number,
): { step: number; edgesOnGrid: boolean } {
  const jumping = sources.filter(jumps);
  if (jumping.length === 0) return { step, edgesOnGrid: true };
  const lead = jumping.reduce((a, b) =>
    waveformOf(b.params).frequency > waveformOf(a.params).frequency ? b : a,
  );
  const wave = waveformOf(lead.params);
  const period = 1 / wave.frequency;
  const percent = Math.round(wave.duty * 100);
  const denominator = wave.shape === 'sawtooth' ? 1 : 100 / gcd(percent, 100);
  const unit = denominator % 2 === 0 ? denominator : 2 * denominator;
  const perPeriod = Math.max(unit, Math.ceil(period / step / unit - 1e-9) * unit);
  const aligned = period / perPeriod;
  // Another jumping source is on the grid when its period is a whole number of steps.
  const edgesOnGrid = jumping.every((source) => {
    const ratio = 1 / waveformOf(source.params).frequency / aligned;
    return Math.abs(ratio - Math.round(ratio)) < 1e-6;
  });
  return { step: aligned, edgesOnGrid };
}

/** The time constants of the circuits, whose parts the grid has to follow. */
function shortestTimeConstant(
  circuits: readonly Circuit[],
  ignore: ReadonlySet<string>,
  loads: ReadonlySet<string>,
): number {
  let shortest = Infinity;
  for (const circuit of circuits) {
    const bare =
      loads.size === 0
        ? circuit
        : { ...circuit, elements: circuit.elements.filter((e) => !loads.has(e.id)) };
    const suggestion = suggestTransientSettings(bare);
    for (const tc of suggestion?.timeConstants ?? [])
      if (!ignore.has(tc.elementId) && tc.seconds > 0 && Number.isFinite(tc.seconds))
        shortest = Math.min(shortest, tc.seconds);
  }
  return shortest;
}

/**
 * The time grid of a screen (docs/virtual-lab/04 section 6.2). The step is the smallest of a hundredth of a division,
 * a two-hundredth of the period of the fastest source and a twentieth of the shortest time constant. A time constant
 * shorter than a twentieth of what the display needs is not followed: the grid is twenty times finer than the display
 * and the scope says it is limited by sampling. When a source jumps (a square wave, a pulse, a sawtooth) the step is
 * its period divided by a whole number that puts every edge on a point of the grid.
 */
export function planGrid(request: GridRequest): GridPlan {
  const { timeDiv, hPosition, circuits } = request;
  const sources = acSources(circuits);
  const frequencies = sources.map((s) => waveformOf(s.params).frequency);
  const fastest = frequencies.length > 0 ? Math.max(...frequencies) : 0;
  const slowest = frequencies.length > 0 ? Math.min(...frequencies) : 0;

  const hDisplay = timeDiv / SCOPE_MODEL.samplesPerDivision;
  const hSignal = fastest > 0 ? 1 / fastest / 200 : Infinity;
  const hTau =
    shortestTimeConstant(circuits, request.ignore ?? new Set(), request.loads ?? new Set()) / 20;
  const base = Math.min(hDisplay, hSignal);
  let step = base;
  let limited = false;
  // What asked for the finest step names the cause if the grid turns out to need too many steps.
  let cause: RefusalCause = hSignal < hDisplay ? 'frequency' : 'timebase';
  if (hTau < base) {
    step = Math.max(hTau, base / 20);
    limited = hTau < base / 20;
    if (!limited) cause = 'time-constant';
  }

  // The record: the screen, and the margin to wait for a trigger in. Two divisions, and two periods of the slowest source.
  const pre = Math.max(0, 5 + hPosition) * timeDiv;
  const post = Math.max(0, 5 - hPosition) * timeDiv;
  const margin = 2 * timeDiv + (slowest > 0 ? 2 / slowest : 0);
  const length = pre + post + margin;

  const aligned = alignStep(sources, step);
  step = aligned.step;
  const edgesOnGrid = aligned.edgesOnGrid;

  let steps = Math.ceil(length / step - 1e-9);
  if (steps % 2 === 1) steps += 1;
  if (steps > SCOPE_MODEL.maxSteps) return { ok: false, cause, steps, max: SCOPE_MODEL.maxSteps };
  return {
    ok: true,
    stopTime: steps * step,
    grid: { step, steps, duration: steps * step, limitedBySampling: limited, edgesOnGrid },
  };
}

export type TransientOutcome =
  { ok: true; result: TransientSolved; jumps: number[] } | { ok: false; diagnostics: Diagnostic[] };

/** The periods of the slowest source that a circuit with devices and memory is run for before the window, to be in step with its sources. */
export const WARM_PERIODS = 12;
/** The steps in each of those periods. The charging of a filter capacitor is a pulse of a fifth of a period or so, which this follows. */
const WARM_STEPS_PER_PERIOD = 100;
/** The most chunks of WARM_PERIODS a warm start is run for, and the change of the memory between two chunks, as a fraction of its size, that it has settled at. */
const WARM_CHUNKS = 16;
const WARM_SETTLED = 2e-4;

const hasMemory = (e: Element): boolean =>
  e.type === 'capacitor' || e.type === 'inductor' || e.type === 'coupled_inductors';

/**
 * A rectifier with a filter capacitor settles in a few cycles of its supply: the capacitor is charged to the peak at once and
 * the rest is the droop and the next charge, which repeat. A scope that began at switch-on would draw the first of them, the
 * capacitor charging from nothing, and measure a mean and a ripple that are not the circuit's. So a circuit with a device that
 * is not linear, a part with memory and a source that varies is first run for `WARM_PERIODS` periods of its slowest source,
 * on a coarse grid, and the window starts from the voltages and currents it ended at. The sources start again at t = 0 there,
 * and a whole number of periods of the slowest one has passed, so they are where they were. Circuits that are linear, and those
 * without memory, are solved from switch-on as before: what they show of the start is the circuit's own transient.
 */
export function warmStart(circuit: Circuit): Circuit {
  const known = warmed.get(circuit);
  if (known !== undefined) return known;
  const made = warmStartOnce(circuit);
  warmed.set(circuit, made);
  return made;
}

/** A circuit's warm start is worked out once: a window that is solved again on a finer grid starts from the same state. */
const warmed = new WeakMap<Circuit, Circuit>();

function warmStartOnce(circuit: Circuit): Circuit {
  const sources = circuit.elements.filter(isSource);
  if (sources.length === 0 || !circuit.elements.some(hasMemory)) return circuit;
  const slowest = Math.min(...sources.map((s) => waveformOf(s.params).frequency));
  if (!(slowest > 0)) return circuit;
  const period = 1 / slowest;
  // Run in chunks of WARM_PERIODS periods, each from where the last ended, until the memory of the circuit is the same at
  // the end of a chunk as it was at the start of it (a whole number of periods apart, so the sources are where they were).
  // A circuit with a time constant of a few periods is settled after the first chunk; one whose time constant is tens of
  // periods, a leaky integrator or a coupling network at low frequency, takes more. The number of chunks is bounded.
  let current = circuit;
  for (let chunk = 0; chunk < WARM_CHUNKS; chunk += 1) {
    const options = {
      stopTime: WARM_PERIODS * period,
      timeStep: period / WARM_STEPS_PER_PERIOD,
      maxOutputPoints: 2,
    };
    // The first chunk begins at the DC operating point when the circuit has one (an amplifier's coupling and bypass
    // capacitors then start at their bias voltages, not at nothing), and from rest when it has not. A capacitor with
    // one lead loose would leave a node with no DC path, so each capacitor is given WARM_LEAK across it for that
    // solve: enough to define the node, too large to move any other.
    const warm =
      chunk === 0
        ? (() => {
            const dc = solveTransient(withLeaks(current), { ...options, initial: 'dc' });
            return dc.status === 'ok'
              ? dc
              : solveTransient(current, { ...options, initial: 'zero' });
          })()
        : solveTransient(current, { ...options, initial: 'specified' });
    if (warm.status !== 'ok') return current;
    const last = warm.time.length - 1;
    const at = (series: readonly number[] | undefined): number => series?.[last] ?? 0;
    const next: Circuit = {
      ...circuit,
      elements: circuit.elements.map((e) => {
        if (e.type === 'capacitor')
          return {
            ...e,
            params: { ...e.params, initialVoltage: at(warm.elementVoltages[e.id]) },
          };
        if (e.type === 'inductor')
          return {
            ...e,
            params: { ...e.params, initialCurrent: at(warm.elementCurrents[e.id]) },
          };
        if (e.type === 'coupled_inductors')
          return {
            ...e,
            params: {
              ...e.params,
              initialCurrent1: at(warm.elementCurrents[e.id]),
              initialCurrent2: at(warm.elementCurrents[`${e.id}:2`]),
            },
          };
        return e;
      }),
    };
    const settled = chunk > 0 && memoryMoved(current, next) <= WARM_SETTLED;
    current = next;
    if (settled) break;
  }
  return current;
}

/** The resistance put across each capacitor while the DC operating point is found, in ohms. */
const WARM_LEAK = 1e9;

/** The circuit with a resistor of WARM_LEAK across each of its capacitors. */
function withLeaks(circuit: Circuit): Circuit {
  const leaks: Element[] = circuit.elements
    .filter((e) => e.type === 'capacitor')
    .map((e) => ({
      id: `${e.id}.leak`,
      type: 'resistor',
      nodes: { A: e.nodes.A!, B: e.nodes.B! },
      params: { resistance: WARM_LEAK },
    }));
  return leaks.length === 0 ? circuit : { ...circuit, elements: [...circuit.elements, ...leaks] };
}

/** The numbers a circuit's memory holds, by kind: capacitor voltages, then inductor currents. */
function memoryOf(circuit: Circuit): { kind: 'v' | 'i'; value: number }[] {
  const out: { kind: 'v' | 'i'; value: number }[] = [];
  for (const e of circuit.elements) {
    const p = e.params as Record<string, number | undefined>;
    if (e.type === 'capacitor') out.push({ kind: 'v', value: p.initialVoltage ?? 0 });
    else if (e.type === 'inductor') out.push({ kind: 'i', value: p.initialCurrent ?? 0 });
    else if (e.type === 'coupled_inductors') {
      out.push({ kind: 'i', value: p.initialCurrent1 ?? 0 });
      out.push({ kind: 'i', value: p.initialCurrent2 ?? 0 });
    }
  }
  return out;
}

/** The largest change of any memory between two states, as a fraction of the largest of its kind. */
function memoryMoved(before: Circuit, after: Circuit): number {
  const a = memoryOf(before);
  const b = memoryOf(after);
  let worst = 0;
  for (const kind of ['v', 'i'] as const) {
    const scale = Math.max(1e-9, ...b.filter((m) => m.kind === kind).map((m) => Math.abs(m.value)));
    for (let k = 0; k < b.length; k += 1)
      if (b[k]!.kind === kind)
        worst = Math.max(worst, Math.abs(b[k]!.value - (a[k]?.value ?? 0)) / scale);
  }
  return worst;
}

/**
 * Solves one island on a grid. By default from its steady state (see `warmStart`); with `steady` false from switch-on: all sources
 * are off before t = 0 and on from it.
 */
export function solveWindow(
  circuit: Circuit,
  stopTime: number,
  step: number,
  steady = true,
): TransientOutcome {
  const warm = steady ? warmStart(circuit) : circuit;
  const result = solveTransient(warm, {
    stopTime,
    timeStep: step,
    initial: warm === circuit ? 'zero' : 'specified',
    maxOutputPoints: Math.min(MAX_OUTPUT_POINTS, Math.round(stopTime / step) + 1),
  });
  return result.status === 'ok'
    ? { ok: true, result, jumps: jumpTimes(circuit, stopTime) }
    : { ok: false, diagnostics: result.diagnostics };
}

/** The times at which a source of the circuit jumps, in order. */
export function jumpTimes(circuit: Circuit, stopTime: number): number[] {
  const all: number[] = [];
  for (const source of circuit.elements.filter(isSource))
    all.push(...waveformEdges(waveformOf(source.params), stopTime));
  return all.sort((a, b) => a - b);
}

/**
 * A series with its jumps made vertical. The solver's sample at a jump is the value just after it, so drawing a line
 * from the sample before to that one would turn the jump into a ramp one step wide. Each sample that falls on a jump
 * is therefore given a partner at the same time holding the value just before it, extrapolated from the two samples
 * before. A source that is piecewise constant gives exactly its value, and a smooth one is right to second order.
 */
export function withJumps(
  time: readonly number[],
  values: readonly number[],
  jumps: readonly number[],
): { time: number[]; values: number[] } {
  if (jumps.length === 0 || time.length < 3) return { time: [...time], values: [...values] };
  const step = (time[time.length - 1]! - time[0]!) / (time.length - 1);
  const outTime: number[] = [];
  const outValues: number[] = [];
  let next = 0;
  for (let i = 0; i < time.length; i += 1) {
    const t = time[i]!;
    while (next < jumps.length && jumps[next]! < t - 1e-6 * step) next += 1;
    const onJump = next < jumps.length && Math.abs(jumps[next]! - t) <= 1e-6 * step;
    if (onJump && i >= 2) {
      outTime.push(t);
      outValues.push(2 * values[i - 1]! - values[i - 2]!);
    }
    outTime.push(t);
    outValues.push(values[i]!);
  }
  return { time: outTime, values: outValues };
}

/** The voltage of a bench node over the record: zeros for the island's reference. */
export function nodeSeries(
  entry: IslandCircuit,
  result: TransientSolved,
  node: string,
): number[] | undefined {
  const name = entry.names.get(node);
  if (name === undefined) return undefined;
  const series = result.nodeVoltages[name];
  return series === undefined ? new Array<number>(result.time.length).fill(0) : series;
}

// ---------------------------------------------------------------------------------------------------------------
// Phasors

export interface PhasorOutcome {
  ok: true;
  result: ACSolved;
  frequency: number;
}

/**
 * The frequency to solve an island at, when its AC sources are all sines of one frequency: 'none' with no AC source,
 * 'phasor' with the frequency when they are all sines of one, and 'transient' otherwise.
 */
export function chooseMethod(
  circuit: Circuit,
): { method: 'none' } | { method: 'phasor'; frequency: number } | { method: 'transient' } {
  const sources = circuit.elements.filter(isSource);
  if (sources.length === 0) return { method: 'none' };
  // The phasor solve is linear: a diode in the circuit is linearised about its DC point, which is not what a rectifier does.
  if (circuit.elements.some(isNonlinear)) return { method: 'transient' };
  const waves = sources.map((s) => waveformOf(s.params));
  const frequency = waves[0]!.frequency;
  const same = waves.every(
    (w) => w.shape === 'sine' && Math.abs(w.frequency - frequency) <= 1e-9 * frequency,
  );
  return same ? { method: 'phasor', frequency } : { method: 'transient' };
}

export function solvePhasors(
  circuit: Circuit,
  frequency: number,
): { ok: true; result: ACSolved } | { ok: false; diagnostics: Diagnostic[] } {
  const result = solveAC(circuit, { frequencyHz: frequency });
  return result.status === 'ok'
    ? { ok: true, result }
    : { ok: false, diagnostics: result.diagnostics };
}

/** The root-mean-square of a peak phasor. */
export const rmsOf = (peak: Complex): number => Math.hypot(peak.re, peak.im) / Math.SQRT2;

// ---------------------------------------------------------------------------------------------------------------
// The bench for these solves

/** The compiled bench with its capacitors and the generator's waveform, and its islands as circuits. */
export interface DynamicBench {
  compiled: Compiled;
  islands: IslandCircuit[];
  islandOf: Map<string, number>;
}

const cache = new WeakMap<object, DynamicBench>();

/** Compiled once for a settled bench, and used by every instrument that needs it. */
export function dynamicBench(doc: BenchDocument, settled: Settled): DynamicBench {
  const known = cache.get(settled);
  if (known !== undefined) return known;
  const compiled = compile(doc, settled.nets, settled.state, { analysis: 'dynamic' });
  const built = islandCircuits(compiled, settled.nets);
  const bench = { compiled, islands: built.islands, islandOf: built.islandOf };
  cache.set(settled, bench);
  return bench;
}

export interface MeasurePlan {
  stopTime: number;
  step: number;
  /** The time the circuit is left to settle in, and the length of the window the RMS is taken over. */
  settle: number;
  window: number;
  edgesOnGrid: boolean;
}

/** The most steps an AC reading is solved in. */
export const MAX_MEASURE_STEPS = 100_000;

/**
 * A window for the RMS of a signal that is not one sine (docs/virtual-lab/03 section 5): the circuit settles for five of
 * its longest time constants (and at least three periods of the slowest source), and the reading is taken over ten
 * periods of the slowest source. The step is a two-hundredth of the period of the fastest and a twentieth of the
 * shortest time constant, and no finer than a tenth of the first.
 */
export function planMeasure(circuit: Circuit): MeasurePlan | { refused: true; steps: number } {
  const sources = circuit.elements.filter(isSource);
  const frequencies = sources.map((s) => waveformOf(s.params).frequency);
  const slowest = Math.min(...frequencies);
  const fastest = Math.max(...frequencies);
  const longPeriod = 1 / slowest;
  const constants = (suggestTransientSettings(circuit)?.timeConstants ?? []).map((t) => t.seconds);
  const longest = constants.length > 0 ? Math.max(...constants) : 0;
  const shortest = constants.length > 0 ? Math.min(...constants) : Infinity;
  // A circuit that has been run up to its steady state (`warmStart`) has settled when the window begins.
  const warmed = warmStart(circuit) !== circuit;
  const settle = warmed
    ? 2 * longPeriod
    : Math.ceil(Math.max(5 * longest, 3 * longPeriod) / longPeriod) * longPeriod;
  const window = 10 * longPeriod;
  const hSignal = 1 / fastest / 200;
  const aligned = alignStep(sources, Math.max(Math.min(hSignal, shortest / 20), hSignal / 10));
  let steps = Math.ceil((settle + window) / aligned.step - 1e-9);
  if (steps % 2 === 1) steps += 1;
  if (steps > MAX_MEASURE_STEPS) return { refused: true, steps };
  return {
    stopTime: steps * aligned.step,
    step: aligned.step,
    settle,
    window,
    edgesOnGrid: aligned.edgesOnGrid,
  };
}

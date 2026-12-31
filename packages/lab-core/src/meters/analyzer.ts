import { islandFor } from '../netlist.ts';
import { digitalStudy } from '../digital/bench.ts';
import type { Change } from '../digital/kernel.ts';
import type { BenchDocument, PlacedInstrument } from '../document.ts';
import {
  dynamicBench,
  measuringLoads,
  nodeSeries,
  planGrid,
  solveWindow,
  withJumps,
} from '../dynamic.ts';
import type { RefusalCause } from '../scope.ts';
import type { Settled, SimFinding } from '../simulate.ts';
import type { AnalyzerWiring } from './compile.ts';
import { ANALYZER_MODEL, analyzerPanel } from './model.ts';
import type { AnalyzerLevel, AnalyzerPanel } from './model.ts';

/**
 * The logic analyzer (docs/INSTRUMENTS.md). Eight inputs read the voltage between each lead and the chassis, which the
 * ground clip brings to the circuit, and decide a level from it with two thresholds: at or above the high one is H, at or
 * below the low one is L, and between them the input keeps the level it had (as a Schmitt trigger does), or reads X if it
 * has had none. In timing mode the islands the inputs are on are solved in time, as for the oscilloscope, and the display is
 * a level at each of 1001 points across the screen, with the edges read from the record exactly. In state mode the levels
 * are those the circuit settled to, and `appendState` keeps the states that followed one another.
 */

export interface AnalyzerChannel {
  index: number;
  /** A lead is in the jack, and the ground clip is on: the input is reading the circuit. */
  connected: boolean;
  /** The level now, and the volts it was read from (null where there is no reading). */
  level: AnalyzerLevel;
  volts: number | null;
  /** Timing mode: the level at each point of the screen, as one letter each. */
  levels: string;
  /** Timing mode: what the edges on the screen say. */
  edges?: number;
  rising?: number;
  frequency?: number;
  period?: number;
  /** The share of the period at the high level, in percent. */
  duty?: number;
  /** Timing mode: the instants of the rising and of the falling edges on the screen, in seconds from its left edge. */
  riseTimes?: number[];
  fallTimes?: number[];
}

export interface AnalyzerDisplay {
  kind: 'analyzer';
  mode: 'timing' | 'state';
  /** `idle`: no input is connected. `no-ground`: leads are in but the ground clip is not. */
  state: 'idle' | 'ok' | 'no-ground' | 'refused' | 'failed';
  channels: AnalyzerChannel[];
  low: number;
  high: number;
  /** The levels of the inputs as one word of eight letters, CH7 first: L, H, X, or - for an input that is not connected. */
  word: string;
  /** The word as a number, when every connected input is L or H and at least one is connected. */
  value?: number;
  triggerChannel: number | null;
  triggered: boolean;
  /** The screen: its first time, the seconds a division is, and the seconds between the points. */
  screen: { t0: number; timeDiv: number; dt: number };
  refusal?: { cause: RefusalCause; steps: number; max: number };
  message?: string;
  verified: boolean;
  /** State mode: the states that followed one another, oldest first. Added by the page, which keeps them. */
  history?: string[];
}

const POINTS = ANALYZER_MODEL.screenPoints;

export const levelOf = (volts: number, low: number, high: number): AnalyzerLevel =>
  volts >= high ? 'H' : volts <= low ? 'L' : 'X';

/** The word of a set of channels: CH7 first. */
export function wordOf(channels: readonly AnalyzerChannel[]): string {
  return [...channels]
    .reverse()
    .map((c) => (c.connected ? c.level : '-'))
    .join('');
}

/** The value of a word, or undefined when a connected input is not at a clear level or none is connected. */
export function wordValue(word: string): number | undefined {
  let value = 0;
  let any = false;
  for (const ch of word) {
    value *= 2;
    if (ch === 'H') {
      value += 1;
      any = true;
    } else if (ch === 'L') any = true;
    else if (ch === 'X') return undefined;
  }
  return any ? value : undefined;
}

/**
 * The history of the state mode with a new state at the end. A state that is the same as the last one is not a new state, and the
 * history keeps the most recent `max`. A new array, so it can be kept in a store.
 */
export function appendState(
  history: readonly string[],
  word: string,
  max: number = ANALYZER_MODEL.maxStates,
): string[] {
  if (history[history.length - 1] === word) return [...history];
  return [...history, word].slice(-max);
}

interface Transition {
  time: number;
  level: AnalyzerLevel;
}

/** The changes of a net in the event-driven simulator as the levels and transitions of an analyzer input: an unknown level is X. */
function transitionsOf(trace: readonly Change[]): { initial: AnalyzerLevel; events: Transition[] } {
  const levelOf = (v: Change['v']): AnalyzerLevel => (v === 1 ? 'H' : v === 0 ? 'L' : 'X');
  const first = trace[0];
  if (first === undefined) return { initial: 'X', events: [] };
  return {
    initial: levelOf(first.v),
    events: trace.slice(1).map((c) => ({ time: c.t / 1e12, level: levelOf(c.v) })),
  };
}

/** The levels a record goes through, with the time of each change: the time the voltage crosses the threshold it changes at. */
export function transitions(
  time: readonly number[],
  values: readonly number[],
  low: number,
  high: number,
): { initial: AnalyzerLevel; events: Transition[] } {
  const first = values[0];
  if (first === undefined) return { initial: 'X', events: [] };
  const initial = levelOf(first, low, high);
  let state: AnalyzerLevel = initial;
  const events: Transition[] = [];
  const cross = (a: number, b: number, i: number, level: number): number =>
    b === a ? time[i]! : time[i - 1]! + ((level - a) / (b - a)) * (time[i]! - time[i - 1]!);
  for (let i = 1; i < values.length; i += 1) {
    const a = values[i - 1]!;
    const b = values[i]!;
    if (state !== 'H' && b >= high) {
      events.push({ time: cross(a, b, i, high), level: 'H' });
      state = 'H';
    } else if (state !== 'L' && b <= low) {
      events.push({ time: cross(a, b, i, low), level: 'L' });
      state = 'L';
    }
  }
  return { initial, events };
}

/** The level string of the screen: one letter at each point, X outside the record. */
function sampleLevels(
  initial: AnalyzerLevel,
  events: readonly Transition[],
  start: number,
  end: number,
  t0: number,
  dt: number,
): string {
  let out = '';
  let k = 0;
  let level: AnalyzerLevel = initial;
  for (let i = 0; i < POINTS; i += 1) {
    const t = t0 + i * dt;
    while (k < events.length && events[k]!.time <= t + 1e-12 * dt) {
      level = events[k]!.level;
      k += 1;
    }
    out += t < start - 1e-12 || t > end + 1e-12 ? 'X' : level;
  }
  return out;
}

function edgesOn(
  events: readonly Transition[],
  from: number,
  to: number,
): Pick<
  AnalyzerChannel,
  'edges' | 'rising' | 'frequency' | 'period' | 'duty' | 'riseTimes' | 'fallTimes'
> {
  const inside = events.filter((e) => e.time >= from - 1e-12 && e.time <= to + 1e-12);
  const rises = inside.filter((e) => e.level === 'H');
  const out: ReturnType<typeof edgesOn> = {
    edges: inside.length,
    rising: rises.length,
    riseTimes: rises.map((e) => e.time - from),
    fallTimes: inside.filter((e) => e.level === 'L').map((e) => e.time - from),
  };
  if (rises.length >= 2) {
    const first = rises[0]!.time;
    const last = rises[rises.length - 1]!.time;
    const period = (last - first) / (rises.length - 1);
    out.period = period;
    out.frequency = 1 / period;
    let high = 0;
    for (const rise of rises.slice(0, -1)) {
      const fall = inside.find((e) => e.level === 'L' && e.time > rise.time);
      if (fall !== undefined) high += fall.time - rise.time;
    }
    out.duty = (100 * high) / (last - first);
  }
  return out;
}

function blank(index: number, connected: boolean): AnalyzerChannel {
  return { index, connected, level: 'X', volts: null, levels: '' };
}

function emptyDisplay(
  panel: AnalyzerPanel,
  channels: AnalyzerChannel[],
  state: AnalyzerDisplay['state'],
): AnalyzerDisplay {
  const dt = panel.timeDiv / 100;
  const word = wordOf(channels);
  return {
    kind: 'analyzer',
    mode: panel.mode,
    state,
    channels,
    low: panel.low,
    high: panel.high,
    word,
    triggerChannel: panel.trigChannel,
    triggered: false,
    screen: { t0: 0, timeDiv: panel.timeDiv, dt },
    verified: true,
  };
}

export interface AnalyzerResult {
  display: AnalyzerDisplay;
  findings: SimFinding[];
}

export function analyzerDisplay(
  instrument: PlacedInstrument,
  wiring: AnalyzerWiring,
  doc: BenchDocument,
  settled: Settled,
): AnalyzerResult {
  const panel = analyzerPanel(instrument);
  const objects = [{ kind: 'instrument' as const, id: instrument.id }];
  const findings: SimFinding[] = [];
  const plugged = wiring.channels.map((c) => c.connected);
  const used = plugged.some(Boolean);
  const idle = wiring.channels.map((c, i) => blank(i, c.connected && wiring.grounded));
  if (!used) return { display: emptyDisplay(panel, idle, 'idle'), findings };
  if (!wiring.grounded) {
    findings.push({
      code: 'LA_NO_GROUND',
      severity: 'warning',
      objects,
      params: { ref: instrument.ref },
    });
    return { display: emptyDisplay(panel, idle, 'no-ground'), findings };
  }

  // The levels the circuit settled to: the voltage of each input against the chassis, in the island they share.
  const channels = wiring.channels.map((c, i): AnalyzerChannel => {
    if (!c.connected) return blank(i, false);
    const island = islandFor(settled.solved, c.node);
    const v = island?.voltage.get(c.node);
    const e = island?.voltage.get(wiring.earth);
    const volts = v === undefined || e === undefined ? null : v - e;
    return {
      index: i,
      connected: true,
      level: volts === null ? 'X' : levelOf(volts, panel.low, panel.high),
      volts,
      levels: '',
    };
  });

  const finish = (display: AnalyzerDisplay): AnalyzerResult => {
    const value = wordValue(display.word);
    return { display: { ...display, ...(value !== undefined && { value }) }, findings };
  };
  if (panel.mode === 'state') return finish(emptyDisplay(panel, channels, 'ok'));

  // Timing. An input on a net of the logic is read from the event-driven simulation of the logic, with the delays of the parts
  // and the clocks of the bench: the analog solve holds the outputs of a logic part at the level the bench settled to, and a
  // counter would not count in it. An input on any other net is solved in time on a grid chosen from the time base.
  const digital =
    settled.compiled.logic.size > 0
      ? digitalStudy(doc, { settled, durationNs: panel.timeDiv * 20 * 1e9 })
      : undefined;
  if (digital?.ok === true && digital.truncated) {
    return finish({
      ...emptyDisplay(panel, channels, 'refused'),
      refusal: { cause: 'timebase', steps: 5_000_000, max: 5_000_000 },
    });
  }
  const covered = new Set<number>();
  if (digital?.ok === true)
    for (const c of wiring.channels.map((w, i) => ({ ...w, i })))
      if (c.connected && digital.byNode.has(c.node)) covered.add(c.i);
  const bench = dynamicBench(doc, settled);
  const indices = new Set<number>();
  for (const [i, c] of wiring.channels.entries()) {
    if (!c.connected || covered.has(i)) continue;
    const index = bench.islandOf.get(c.node);
    if (index !== undefined) indices.add(index);
  }
  const circuits = [...indices].map((i) => bench.islands[i]!.circuit);
  // The input capacitance of a scope on the same circuit is the same on every bench: the grid does not follow it.
  const ignore = new Set(
    bench.compiled.elements
      .filter((e) => e.owner.kind === 'instrument' && e.element.type === 'capacitor')
      .map((e) => e.element.id),
  );
  const plan =
    indices.size === 0
      ? undefined
      : planGrid({
          timeDiv: panel.timeDiv,
          hPosition: 0,
          circuits,
          ignore,
          loads: measuringLoads(bench.compiled),
        });
  if (plan !== undefined && !plan.ok) {
    return finish({
      ...emptyDisplay(panel, channels, 'refused'),
      refusal: { cause: plan.cause, steps: plan.steps, max: plan.max },
    });
  }
  const solved = new Map(
    plan === undefined || !plan.ok
      ? []
      : [...indices].map((i) => [
          i,
          solveWindow(bench.islands[i]!.circuit, plan.stopTime, plan.grid.step),
        ]),
  );
  const failed = [...solved.values()].find((o) => !o.ok);
  if (failed !== undefined && !failed.ok) {
    return finish({
      ...emptyDisplay(panel, channels, 'failed'),
      message: failed.diagnostics.map((d) => d.message).join(' '),
    });
  }
  const jumps = [...solved.values()].flatMap((o) => (o.ok ? o.jumps : [])).sort((a, b) => a - b);
  let verified = true;
  const found = new Map<
    number,
    { initial: AnalyzerLevel; events: Transition[]; start: number; end: number }
  >();
  if (digital?.ok === true) {
    for (const i of covered) {
      const trace = digital.byNode.get(wiring.channels[i]!.node)!;
      found.set(i, { ...transitionsOf(trace), start: 0, end: digital.durationPs / 1e12 });
    }
  }
  for (const c of wiring.channels.map((w, i) => ({ ...w, i }))) {
    if (!c.connected || covered.has(c.i)) continue;
    const index = bench.islandOf.get(c.node);
    const outcome = index === undefined ? undefined : solved.get(index);
    if (outcome === undefined || !outcome.ok) continue;
    const entry = bench.islands[index!]!;
    const input = nodeSeries(entry, outcome.result, c.node);
    const earth = nodeSeries(entry, outcome.result, wiring.earth);
    if (input === undefined || earth === undefined) continue;
    const drawn = withJumps(
      outcome.result.time,
      input.map((v, k) => v - earth[k]!),
      jumps,
    );
    verified = verified && outcome.result.verification.verified;
    found.set(c.i, {
      ...transitions(drawn.time, drawn.values, panel.low, panel.high),
      start: drawn.time[0] ?? 0,
      end: drawn.time[drawn.time.length - 1] ?? 0,
    });
  }

  // The trigger: the first change of the chosen input in the chosen direction that has a whole screen before it and after it.
  const timeDiv = panel.timeDiv;
  const dt = timeDiv / 100;
  let triggerTime: number | undefined;
  const triggerRecord = panel.trigChannel === null ? undefined : found.get(panel.trigChannel);
  if (triggerRecord !== undefined) {
    const wanted = panel.trigSlope === 'rising' ? 'H' : 'L';
    const matching = triggerRecord.events.filter((e) => e.level === wanted).map((e) => e.time);
    triggerTime =
      matching.find((t) => t >= 5 * timeDiv && t + 5 * timeDiv <= triggerRecord.end + 1e-12) ??
      matching[0];
  }
  const t0 = triggerTime === undefined ? 0 : triggerTime - 5 * timeDiv;
  const withTiming = channels.map((c): AnalyzerChannel => {
    const record = found.get(c.index);
    if (record === undefined) return c;
    return {
      ...c,
      levels: sampleLevels(record.initial, record.events, record.start, record.end, t0, dt),
      ...edgesOn(record.events, t0, t0 + 10 * timeDiv),
    };
  });
  return finish({
    ...emptyDisplay(panel, withTiming, 'ok'),
    triggered: triggerTime !== undefined,
    screen: { t0, timeDiv, dt },
    verified,
  });
}

/**
 * What the screen holds when the analyzer is stopped: the last display it showed, and the circuit goes on. The same
 * hold the oscilloscope has, without the trigger modes.
 */
export function holdAnalyzer(
  panel: Pick<AnalyzerPanel, 'run'>,
  live: AnalyzerDisplay,
  held: AnalyzerDisplay | undefined,
): { shown: AnalyzerDisplay; held: AnalyzerDisplay | undefined } {
  if (!panel.run) return { shown: held ?? live, held: held ?? live };
  return { shown: live, held: undefined };
}

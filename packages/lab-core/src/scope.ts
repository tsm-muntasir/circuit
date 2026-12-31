import { SCOPE_MODEL } from './instruments.ts';
import type { ScopeChannelKey, ScopePanel } from './instruments.ts';

/**
 * What the oscilloscope shows, from a solved record (docs/virtual-lab/03 section 4). Pure arithmetic on arrays: the record
 * is the node voltage the transient solve gave, sampled at the points of its time grid, and nothing here makes up a
 * value. The trigger finds a level crossing in the record with linear interpolation, the screen is the record read at
 * 1000 points from there, and the measurements are computed from the screen by the formulas written beside each.
 */

/** The record of a solve: its sample times, and the volts of each channel at them (null where it is not connected). */
export interface ScopeRecord {
  time: readonly number[];
  channels: readonly [readonly number[] | null, readonly number[] | null];
}

/** The number of samples on the screen: 10 divisions at 100 samples, and the point at the right edge. */
export const SCREEN_POINTS = SCOPE_MODEL.horizontalDivisions * SCOPE_MODEL.samplesPerDivision + 1;

export interface Measurements {
  max: number;
  min: number;
  /** The largest excursion from zero in either direction: the greater of max and -min. */
  peak: number;
  /** Peak to peak: max - min. */
  vpp: number;
  /** Over whole periods, from the first rising crossing of the 50 % level to the last. Absent with fewer than two. */
  mean?: number;
  rms?: number;
  /** The mean spacing of the rising crossings of the 50 % level. */
  period?: number;
  frequency?: number;
  /** The share of the period the signal is above the 50 % level, in percent. */
  duty?: number;
  /** 10 % to 90 % of the way from the minimum to the maximum, on the first edge of that kind on the screen. */
  riseTime?: number;
  fallTime?: number;
  /** Less than one full period is on the screen, so the quantities that need one are missing. */
  needsFullPeriod: boolean;
}

export interface Cursors {
  source: ScopeChannelKey;
  a: { time: number; volts: number | null };
  b: { time: number; volts: number | null };
  /** b - a. */
  deltaTime: number;
  deltaVolts: number | null;
  /** 1 / |deltaTime|, the frequency of a signal with that period. */
  frequency: number | null;
}

export interface ScopeChannelDisplay {
  key: ScopeChannelKey;
  on: boolean;
  /** The tip is on something and the channel is not grounded, so the trace is the circuit's. */
  connected: boolean;
  /** The trace: the volts at the 1000 + 1 points of the screen, null where there is no record (before switch-on). */
  samples: (number | null)[];
  measurements?: Measurements;
}

export interface ScopeScreen {
  /** The time of the left edge of the screen, in seconds, measured from switch-on. */
  t0: number;
  /** Seconds per division. */
  timeDiv: number;
  /** Seconds between two points of a trace. */
  dt: number;
}

export interface ScopeDisplay {
  kind: 'scope';
  /**
   * `ok`: a record was solved. `idle`: nothing is connected, the traces are flat at zero. `refused`: the time base and
   * the frequencies need more steps than the bench will solve. `failed`: the solve did not work.
   */
  state: 'ok' | 'idle' | 'refused' | 'failed';
  refusal?: ScopeRefusal;
  /** The message of a failed solve. */
  message?: string;
  /** A trigger crossing was found and the screen starts from it. */
  triggered: boolean;
  /** A full screen of record lay before the trigger. When not, the left of the screen is before switch-on. */
  fullPretrigger: boolean;
  /** The time of the trigger on the record, when there is one. */
  triggerTime?: number;
  screen: ScopeScreen;
  channels: [ScopeChannelDisplay, ScopeChannelDisplay];
  cursors?: Cursors;
  /** The phase of channel 2 against channel 1, in degrees, positive when channel 2 leads. */
  phase?: number;
  /** The grid the bench was solved on. */
  grid?: ScopeGrid;
  /** The solve passed the engine's checks. */
  verified: boolean;
  /** The screens before this one that persistence keeps drawn, oldest first. Added by the page, not by the solve. */
  ghosts?: ScopeGhost[];
}

/** One earlier screen, as the volts of each channel at the points of the screen. */
export interface ScopeGhost {
  timeDiv: number;
  channels: [(number | null)[] | null, (number | null)[] | null];
}

export interface ScopeGrid {
  /** Seconds between solved points. */
  step: number;
  steps: number;
  /** The length of the solved record. */
  duration: number;
  /** A time constant in the circuit is shorter than the grid can follow, so the display is limited by sampling. */
  limitedBySampling: boolean;
  /** Every edge of the generator's waveform falls on a point of the grid. */
  edgesOnGrid: boolean;
}

export type RefusalCause = 'timebase' | 'frequency' | 'time-constant';

export interface ScopeRefusal {
  cause: RefusalCause;
  /** The steps it would take, and the most there are. */
  steps: number;
  max: number;
}

// ---------------------------------------------------------------------------------------------------------------
// Reading a record

/** The value of the record at time `t` by linear interpolation, or null outside it. */
export function recordAt(
  time: readonly number[],
  values: readonly number[],
  t: number,
): number | null {
  const n = time.length;
  if (n === 0) return null;
  const first = time[0]!;
  const last = time[n - 1]!;
  const slack = 1e-9 * Math.max(Math.abs(last - first), 1e-30);
  if (t < first - slack || t > last + slack) return null;
  if (n === 1) return values[0]!;
  // The samples are evenly spaced, so the index is read off directly and then corrected for rounding.
  const spacing = (last - first) / (n - 1);
  let i = Math.min(n - 2, Math.max(0, Math.floor((t - first) / spacing)));
  while (i > 0 && time[i]! > t) i -= 1;
  while (i < n - 2 && time[i + 1]! < t) i += 1;
  const t0 = time[i]!;
  const t1 = time[i + 1]!;
  const f = t1 === t0 ? 0 : Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
  return values[i]! + f * (values[i + 1]! - values[i]!);
}

/**
 * The time of the first crossing of `level` with the given slope that is at or after `from`, by linear interpolation
 * between the two samples it falls between. Rising: a sample below the level and the next at or above it.
 */
export function findCrossing(
  time: readonly number[],
  values: readonly number[],
  level: number,
  slope: 'rising' | 'falling',
  from = -Infinity,
): number | undefined {
  for (let i = 1; i < time.length; i += 1) {
    const a = values[i - 1]!;
    const b = values[i]!;
    const crosses = slope === 'rising' ? a < level && b >= level : a > level && b <= level;
    if (!crosses) continue;
    const t = time[i - 1]! + ((level - a) / (b - a)) * (time[i]! - time[i - 1]!);
    if (t >= from) return t;
  }
  return undefined;
}

/** Every crossing of `level` with the given slope, in order. */
export function allCrossings(
  time: readonly number[],
  values: readonly number[],
  level: number,
  slope: 'rising' | 'falling',
): number[] {
  const out: number[] = [];
  for (let i = 1; i < time.length; i += 1) {
    const a = values[i - 1]!;
    const b = values[i]!;
    const crosses = slope === 'rising' ? a < level && b >= level : a > level && b <= level;
    if (crosses) out.push(time[i - 1]! + ((level - a) / (b - a)) * (time[i]! - time[i - 1]!));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Measurements, from the points of the screen

/** The screen's points that have a value, as times and volts, from the first run of them that is not broken. */
function present(samples: readonly (number | null)[], t0: number, dt: number) {
  const time: number[] = [];
  const values: number[] = [];
  samples.forEach((v, i) => {
    if (v !== null) {
      time.push(t0 + i * dt);
      values.push(v);
    }
  });
  return { time, values };
}

/** The integral of a piecewise linear signal between two times on it, and of its square. */
function integrate(
  time: readonly number[],
  values: readonly number[],
  from: number,
  to: number,
  kind: 'value' | 'square' | 'above',
  level = 0,
): number {
  let total = 0;
  for (let i = 1; i < time.length; i += 1) {
    const ta = Math.max(time[i - 1]!, from);
    const tb = Math.min(time[i]!, to);
    if (tb <= ta) continue;
    const span = time[i]! - time[i - 1]!;
    const slope = (values[i]! - values[i - 1]!) / span;
    const a = values[i - 1]! + slope * (ta - time[i - 1]!);
    const b = values[i - 1]! + slope * (tb - time[i - 1]!);
    const width = tb - ta;
    if (kind === 'value') total += (width * (a + b)) / 2;
    else if (kind === 'square') total += (width * (a * a + a * b + b * b)) / 3;
    else if (a >= level && b >= level) total += width;
    else if (a < level && b < level) continue;
    else {
      // The segment crosses the level: the part above it is the share of the width on that side.
      const share = (Math.max(a, b) - level) / Math.abs(b - a);
      total += width * share;
    }
  }
  return total;
}

/** The measurements of docs/virtual-lab/03 section 4.4, from the points of one trace. */
export function measure(
  samples: readonly (number | null)[],
  t0: number,
  dt: number,
): Measurements | undefined {
  const { time, values } = present(samples, t0, dt);
  if (values.length < 2) return undefined;
  let max = -Infinity;
  let min = Infinity;
  for (const v of values) {
    if (v > max) max = v;
    if (v < min) min = v;
  }
  const out: Measurements = {
    max,
    min,
    peak: Math.max(Math.abs(max), Math.abs(min)),
    vpp: max - min,
    needsFullPeriod: true,
  };
  if (max - min < 1e-12) return out;

  const mid = (max + min) / 2;
  const rising = allCrossings(time, values, mid, 'rising');
  if (rising.length >= 2) {
    const first = rising[0]!;
    const last = rising[rising.length - 1]!;
    const span = last - first;
    out.period = span / (rising.length - 1);
    out.frequency = 1 / out.period;
    out.mean = integrate(time, values, first, last, 'value') / span;
    out.rms = Math.sqrt(integrate(time, values, first, last, 'square') / span);
    out.duty = (100 * integrate(time, values, first, last, 'above', mid)) / span;
    out.needsFullPeriod = false;
  }
  const low = min + 0.1 * (max - min);
  const high = min + 0.9 * (max - min);
  const up = findCrossing(time, values, low, 'rising');
  if (up !== undefined) {
    const top = findCrossing(time, values, high, 'rising', up);
    if (top !== undefined) out.riseTime = top - up;
  }
  const down = findCrossing(time, values, high, 'falling');
  if (down !== undefined) {
    const bottom = findCrossing(time, values, low, 'falling', down);
    if (bottom !== undefined) out.fallTime = bottom - down;
  }
  return out;
}

/** The phase of the second trace against the first, in degrees, positive when the second is ahead. */
export function phaseBetween(
  first: readonly (number | null)[],
  second: readonly (number | null)[],
  t0: number,
  dt: number,
): number | undefined {
  const a = present(first, t0, dt);
  const b = present(second, t0, dt);
  if (a.values.length < 2 || b.values.length < 2) return undefined;
  const level = (values: readonly number[]): number | undefined => {
    const hi = Math.max(...values);
    const lo = Math.min(...values);
    return hi - lo < 1e-12 ? undefined : (hi + lo) / 2;
  };
  const la = level(a.values);
  const lb = level(b.values);
  if (la === undefined || lb === undefined) return undefined;
  const ca = allCrossings(a.time, a.values, la, 'rising');
  const cb = allCrossings(b.time, b.values, lb, 'rising');
  if (ca.length < 2 || cb.length === 0) return undefined;
  const period = (ca[ca.length - 1]! - ca[0]!) / (ca.length - 1);
  // The crossing of the second trace nearest the first crossing of the first, modulo a period.
  let best = Infinity;
  for (const t of cb) {
    const offset = ca[0]! - t;
    const wrapped = offset - period * Math.round(offset / period);
    if (Math.abs(wrapped) < Math.abs(best)) best = wrapped;
  }
  return (360 * best) / period;
}

// ---------------------------------------------------------------------------------------------------------------
// The screen

export interface TriggerResult {
  /** The time of the crossing on the record, or undefined when there is none. */
  time: number | undefined;
  /** The record has a whole screen before the crossing and after it. */
  complete: boolean;
}

/**
 * Where the screen starts. The trigger is the first crossing of the level with the chosen slope that has a whole screen
 * of record around it. The record starts at switch-on, so a signal that crosses early has none to show before it: then
 * the first crossing is used, and the left of the screen is before switch-on.
 */
export function findTrigger(
  record: ScopeRecord,
  panel: ScopePanel,
  timeDiv: number,
): TriggerResult {
  const index = panel.trigSource === 'ch1' ? 0 : 1;
  const values = record.channels[index];
  if (values === null) return { time: undefined, complete: false };
  const pre = Math.max(0, 5 + panel.hPosition) * timeDiv;
  const post = Math.max(0, 5 - panel.hPosition) * timeDiv;
  const end = record.time[record.time.length - 1] ?? 0;
  // A signal that starts above the level and falls has nothing to cross rising. Whatever it does, a crossing is a pair
  // of samples on either side of the level, so the search starts from the beginning of the record.
  const complete = findCrossing(record.time, values, panel.trigLevel, panel.trigSlope, pre);
  if (complete !== undefined && complete + post <= end + 1e-12)
    return { time: complete, complete: true };
  return {
    time: findCrossing(record.time, values, panel.trigLevel, panel.trigSlope),
    complete: false,
  };
}

/** The cursors: the volts and the time of the two positions, read from the trace. */
export function readCursors(
  panel: ScopePanel,
  screen: ScopeScreen,
  channels: readonly ScopeChannelDisplay[],
): Cursors | undefined {
  if (!panel.cursors) return undefined;
  const channel = channels[panel.cursorSource === 'ch1' ? 0 : 1]!;
  const at = (division: number): { time: number; volts: number | null } => {
    const time = screen.t0 + division * screen.timeDiv;
    const position = division * SCOPE_MODEL.samplesPerDivision;
    const i = Math.min(channel.samples.length - 2, Math.max(0, Math.floor(position)));
    const a = channel.samples[i];
    const b = channel.samples[i + 1];
    if (a === null || a === undefined || b === null || b === undefined)
      return { time, volts: a === null || a === undefined ? null : a };
    return { time, volts: a + (position - i) * (b - a) };
  };
  const a = at(panel.cursorA);
  const b = at(panel.cursorB);
  const deltaTime = b.time - a.time;
  return {
    source: panel.cursorSource,
    a,
    b,
    deltaTime,
    deltaVolts: a.volts === null || b.volts === null ? null : b.volts - a.volts,
    frequency: deltaTime === 0 ? null : 1 / Math.abs(deltaTime),
  };
}

/** The scope with nothing connected: flat traces at zero. */
export function flatTrace(): (number | null)[] {
  return new Array<number | null>(SCREEN_POINTS).fill(0);
}

/** The display of the screen read from a record. */
export function readScreen(
  panel: ScopePanel,
  record: ScopeRecord,
  connected: readonly [boolean, boolean],
): Pick<
  ScopeDisplay,
  'triggered' | 'fullPretrigger' | 'triggerTime' | 'screen' | 'channels' | 'cursors' | 'phase'
> {
  const timeDiv = panel.timeDiv;
  const trigger = findTrigger(record, panel, timeDiv);
  const dt = timeDiv / SCOPE_MODEL.samplesPerDivision;
  // Without a trigger the screen is free-running: it starts at switch-on.
  const t0 = trigger.time === undefined ? 0 : trigger.time - (5 + panel.hPosition) * timeDiv;
  const screen: ScopeScreen = { t0, timeDiv, dt };
  const channels = panel.channels.map((channel, index): ScopeChannelDisplay => {
    const key: ScopeChannelKey = index === 0 ? 'ch1' : 'ch2';
    const values = record.channels[index] ?? null;
    if (!channel.on) return { key, on: false, connected: false, samples: flatTrace() };
    if (values === null || !connected[index]) {
      // A channel that is on but grounded, or with its tip on nothing, draws the zero line.
      return { key, on: true, connected: false, samples: flatTrace() };
    }
    const samples: (number | null)[] = [];
    for (let i = 0; i < SCREEN_POINTS; i += 1)
      samples.push(recordAt(record.time, values, t0 + i * dt));
    const measurements = measure(samples, t0, dt);
    return {
      key,
      on: true,
      connected: true,
      samples,
      ...(measurements !== undefined && { measurements }),
    };
  }) as [ScopeChannelDisplay, ScopeChannelDisplay];
  const cursors = readCursors(panel, screen, channels);
  const phase =
    channels[0].connected && channels[1].connected
      ? phaseBetween(channels[0].samples, channels[1].samples, t0, dt)
      : undefined;
  return {
    triggered: trigger.time !== undefined,
    fullPretrigger: trigger.complete,
    ...(trigger.time !== undefined && { triggerTime: trigger.time }),
    screen,
    channels,
    ...(cursors !== undefined && { cursors }),
    ...(phase !== undefined && { phase }),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The controls: the steps of the knobs, what holds the screen, and autoset

/** 1, 2, 5 times a power of ten, from 10^low to 10^high, built from text so that no step carries a rounding error. */
function steps125(low: number, high: number): number[] {
  const out: number[] = [];
  for (let exponent = low; exponent <= high; exponent += 1)
    for (const mantissa of [1, 2, 5]) out.push(Number(`${mantissa}e${exponent}`));
  return out;
}

/** The positions of the time base knob: 100 ns to 1 s a division. */
export const SCOPE_TIMEBASES: readonly number[] = [...steps125(-7, -1), 1];
/** The positions of the volts-per-division knob: 1 mV to 100 V. */
export const SCOPE_SCALES: readonly number[] = [...steps125(-3, 1), 1e2];

/** The position of the list nearest to a value, on a logarithmic scale. */
export function nearestStep(list: readonly number[], value: number): number {
  let best = list[0]!;
  for (const candidate of list)
    if (Math.abs(Math.log(candidate / value)) < Math.abs(Math.log(best / value))) best = candidate;
  return best;
}

const round3 = (v: number): string => String(Math.round(v * 1000) / 1000);

/**
 * The trace of a channel as the path of an SVG drawn in divisions: x from 0 to 10 across the screen, y from 0 at the top
 * to 8 at the bottom, with the zero line at its position. Where the record has no value the pen is lifted.
 */
export function tracePath(display: ScopeDisplay, index: 0 | 1, panel: ScopePanel): string {
  const channel = display.channels[index];
  if (!channel.on) return '';
  return samplesPath(channel.samples, panel.channels[index]);
}

/** The path of a trace of samples (volts) as the setting of its channel draws it. */
export function samplesPath(
  samples: readonly (number | null)[],
  setting: Pick<ScopePanel['channels'][number], 'scale' | 'position'>,
): string {
  let path = '';
  let down = false;
  samples.forEach((v, i) => {
    if (v === null) {
      down = false;
      return;
    }
    const x = i / SCOPE_MODEL.samplesPerDivision;
    const y = SCOPE_MODEL.verticalDivisions / 2 - (v / setting.scale + setting.position);
    path += `${down ? 'L' : 'M'}${round3(x)} ${round3(y)}`;
    down = true;
  });
  return path;
}

// ---------------------------------------------------------------------------------------------------------------
// Persistence: the earlier screens that stay drawn, faint

/** How many earlier screens each setting keeps. */
export const PERSISTENCE_DEPTH: Readonly<Record<ScopePanel['persistence'], number>> = {
  off: 0,
  short: 4,
  long: 12,
};

const sameTrace = (
  a: readonly (number | null)[] | null,
  b: readonly (number | null)[] | null,
): boolean =>
  a === b || (a !== null && b !== null && a.length === b.length && a.every((v, i) => v === b[i]));

/**
 * The screens a scope has shown, with this one last. A screen is kept when it differs from the one before: the bench is solved
 * again only when something electrical changed, so the earlier screens are the circuit as it was before it was changed, and
 * turning a knob leaves a trail of them. The trail is dropped when the time base changes (the screens would not line up) and
 * when persistence is off. At most `depth` earlier screens are kept besides this one.
 */
export function keepScreens(
  frames: readonly ScopeGhost[],
  live: ScopeDisplay,
  persistence: ScopePanel['persistence'],
): ScopeGhost[] {
  const depth = PERSISTENCE_DEPTH[persistence];
  if (depth === 0 || live.state !== 'ok') return [];
  const frame: ScopeGhost = {
    timeDiv: live.screen.timeDiv,
    channels: [
      live.channels[0].connected ? live.channels[0].samples : null,
      live.channels[1].connected ? live.channels[1].samples : null,
    ],
  };
  const last = frames[frames.length - 1];
  const kept =
    last !== undefined && last.timeDiv !== frame.timeDiv
      ? []
      : frames.filter((f) => f.timeDiv === frame.timeDiv);
  if (
    last !== undefined &&
    last.timeDiv === frame.timeDiv &&
    sameTrace(last.channels[0], frame.channels[0]) &&
    sameTrace(last.channels[1], frame.channels[1])
  )
    return [...kept];
  return [...kept, frame].slice(-(depth + 1));
}

/** The screen with the earlier ones from `keepScreens` as its ghosts: all but the last, which is this screen itself. */
export function withGhosts(live: ScopeDisplay, frames: readonly ScopeGhost[]): ScopeDisplay {
  const ghosts = frames.slice(0, -1);
  return ghosts.length === 0 ? live : { ...live, ghosts };
}

/**
 * What the screen shows, given what is live and what it held (docs/virtual-lab/03 section 4.3). Stopping holds the last
 * screen, and the circuit goes on. In normal mode a screen with no trigger is not drawn: the one before stays. Single
 * waits for a trigger, takes that screen, and stops. `stop` asks the caller to switch the scope to stopped.
 */
export function holdScope(
  panel: ScopePanel,
  live: ScopeDisplay,
  held: ScopeDisplay | undefined,
): { shown: ScopeDisplay; held: ScopeDisplay | undefined; stop: boolean } {
  if (!panel.run) return { shown: held ?? live, held: held ?? live, stop: false };
  if (panel.trigMode === 'auto' || live.state !== 'ok')
    return { shown: live, held: live, stop: false };
  if (live.triggered) return { shown: live, held: live, stop: panel.trigMode === 'single' };
  return { shown: held ?? live, held, stop: false };
}

/**
 * The settings that put the signal on the screen: about two and a half periods across, filling six of the eight
 * divisions, with the trigger in the middle of it. It works from what is on the screen now, so a second press improves
 * on the first when the signal was far off the screen.
 */
export function autoset(
  display: ScopeDisplay,
  panel: ScopePanel,
): Record<string, number | string | boolean> {
  const preferred = panel.trigSource === 'ch1' ? 0 : 1;
  const order = preferred === 0 ? [0, 1] : [1, 0];
  const index = order.find((i) => display.channels[i]!.measurements !== undefined);
  if (index === undefined) return {};
  const m = display.channels[index]!.measurements!;
  const prefix = index === 0 ? 'ch1' : 'ch2';
  const out: Record<string, number | string | boolean> = {
    run: true,
    trigSource: prefix,
    trigSlope: 'rising',
    trigMode: 'auto',
    trigLevel: Number(((m.max + m.min) / 2).toPrecision(3)),
    hPosition: 0,
  };
  if (m.frequency !== undefined)
    out['timeDiv'] = nearestStep(SCOPE_TIMEBASES, 1 / (4 * m.frequency));
  if (m.vpp > 1e-9) {
    const scale =
      SCOPE_SCALES.find((s) => s >= m.vpp / 6) ?? SCOPE_SCALES[SCOPE_SCALES.length - 1]!;
    out[`${prefix}Scale`] = scale;
    out[`${prefix}Position`] = Math.max(
      -4,
      Math.min(4, -Number(((m.max + m.min) / 2 / scale).toFixed(2))),
    );
  }
  return out;
}

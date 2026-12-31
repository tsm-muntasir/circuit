import type { digital } from '@eee/lab-core';

/**
 * The geometry of the timing diagram (docs/DIGITAL_LAB.md section 7): what is drawn is a list of changes of a level in
 * picoseconds, cut into the stretches of one level, with the ticks of the time axis on the 1-2-5 steps and the measures
 * between two cursors. Nothing here knows about the page: it is the numbers.
 */

export type Change = digital.Change;

export interface Stretch {
  from: number;
  to: number;
  level: 0 | 1 | 'X' | 'Z';
}

/** The stretches of constant level of a trace from 0 to `end`. A trace that has no changes is one stretch of `initial`. */
export function stretches(trace: readonly Change[], end: number): Stretch[] {
  const out: Stretch[] = [];
  const first = trace[0];
  if (first === undefined || end <= 0) return out;
  let from = 0;
  let level = first.v;
  for (const c of trace.slice(1)) {
    if (c.t >= end) break;
    if (c.t > from) out.push({ from, to: c.t, level });
    from = Math.max(from, c.t);
    level = c.v;
  }
  if (end > from) out.push({ from, to: end, level });
  return out;
}

/** The level of a trace at a time. */
export function levelAt(trace: readonly Change[], t: number): Change['v'] {
  let level: Change['v'] = 'X';
  for (const c of trace) {
    if (c.t > t) break;
    level = c.v;
  }
  return level;
}

/** The ticks of a time axis from 0 to `span` picoseconds, on 1, 2 and 5 times a power of ten, about `target` of them. */
export function ticks(span: number, target = 8): number[] {
  if (!(span > 0)) return [0];
  const raw = span / target;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((m) => m * power >= raw) ?? 10) * power;
  const out: number[] = [];
  for (let t = 0; t <= span + step * 1e-9; t += step) out.push(Math.round(t));
  return out;
}

/** The time between two cursors, and the frequency of a signal with that period. */
export function between(
  a: number | undefined,
  b: number | undefined,
): { dt: number; frequency: number | undefined } | undefined {
  if (a === undefined || b === undefined) return undefined;
  const dt = Math.abs(b - a);
  return { dt, frequency: dt > 0 ? 1e12 / dt : undefined };
}

/** The bits of a group of traces at a time as a number, the first trace the least significant: undefined if any is not a level. */
export function wordAt(traces: readonly (readonly Change[])[], t: number): number | undefined {
  let n = 0;
  for (let i = 0; i < traces.length; i += 1) {
    const v = levelAt(traces[i]!, t);
    if (v !== 0 && v !== 1) return undefined;
    n += v * 2 ** i;
  }
  return n;
}

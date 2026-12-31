import { TAU, cabs, cangle, cx } from './formulas.ts';
import type { Cx } from './formulas.ts';

/**
 * Properties of a recorded waveform, from its samples (docs/AC_LAB.md): what the waveform study of the bench reports about each trace, and
 * what the tests ask of a simulation. Every function takes plain arrays of times and values, treats the signal as piecewise linear
 * between samples, and integrates exactly under that, so the result does not depend on how the record was sampled but only on what
 * it holds. It does not look at the oscilloscope's own measurements, so the two can be compared.
 */

export interface Record2 {
  time: readonly number[];
  values: readonly number[];
}

/** The integral of f(v) over [from, to] for a piecewise linear signal, with f(v) = v, v squared, or the size of v. */
function integral(
  { time, values }: Record2,
  from: number,
  to: number,
  kind: 'value' | 'square' | 'abs',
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
    const w = tb - ta;
    if (kind === 'value') total += (w * (a + b)) / 2;
    else if (kind === 'square') total += (w * (a * a + a * b + b * b)) / 3;
    else if (a * b >= 0) total += (w * Math.abs(a + b)) / 2;
    else {
      // The segment crosses zero: two triangles.
      const za = (w * Math.abs(a)) / (Math.abs(a) + Math.abs(b));
      total += (za * Math.abs(a)) / 2 + ((w - za) * Math.abs(b)) / 2;
    }
  }
  return total;
}

export interface Stats {
  from: number;
  to: number;
  max: number;
  min: number;
  peak: number;
  peakToPeak: number;
  mean: number;
  rms: number;
  /** The RMS with the mean taken away. */
  acRms: number;
  /** The mean of the size of the signal. */
  meanAbs: number;
}

/** Statistics of a record over a window of whole periods: the mean, the RMS and the rest over [from, to]. */
export function stats(record: Record2, from?: number, to?: number): Stats {
  const t0 = from ?? record.time[0] ?? 0;
  const t1 = to ?? record.time[record.time.length - 1] ?? 0;
  const span = t1 - t0;
  let max = -Infinity;
  let min = Infinity;
  for (let i = 0; i < record.time.length; i += 1) {
    const t = record.time[i]!;
    if (t < t0 - 1e-15 || t > t1 + 1e-15) continue;
    max = Math.max(max, record.values[i]!);
    min = Math.min(min, record.values[i]!);
  }
  const mean = integral(record, t0, t1, 'value') / span;
  const meanSquare = integral(record, t0, t1, 'square') / span;
  return {
    from: t0,
    to: t1,
    max,
    min,
    peak: Math.max(Math.abs(max), Math.abs(min)),
    peakToPeak: max - min,
    mean,
    rms: Math.sqrt(Math.max(0, meanSquare)),
    acRms: Math.sqrt(Math.max(0, meanSquare - mean * mean)),
    meanAbs: integral(record, t0, t1, 'abs') / span,
  };
}

/**
 * The window of the whole periods of a signal of frequency `f` that ends at the end of the record: the last `periods` periods, or
 * as many whole ones as there are. Statistics over it are those of a steady signal, with no part of a period favouring either side.
 */
export function lastPeriods(
  record: Record2,
  f: number,
  periods = 10,
): { from: number; to: number } {
  const end = record.time[record.time.length - 1] ?? 0;
  const start = record.time[0] ?? 0;
  const whole = Math.max(1, Math.min(periods, Math.floor((end - start) * f + 1e-9)));
  return { from: end - whole / f, to: end };
}

/**
 * The complex amplitude of a signal at one frequency, from its Fourier integral over whole periods: A = (2 / T) integral v(t)
 * exp(-j w t) dt, so that v = Re(A exp(j w t)). The phase is the angle of A (a cosine of zero phase has a real A). The integral is
 * done exactly for a piecewise linear signal, which is the mean of the rule's value at each end of a sample.
 */
export function phasor(record: Record2, f: number, from?: number, to?: number): Cx {
  const w = TAU * f;
  const t0 = from ?? record.time[0] ?? 0;
  const t1 = to ?? record.time[record.time.length - 1] ?? 0;
  let re = 0;
  let im = 0;
  for (let i = 1; i < record.time.length; i += 1) {
    const ta = Math.max(record.time[i - 1]!, t0);
    const tb = Math.min(record.time[i]!, t1);
    if (tb <= ta) continue;
    // Over a short piece the signal is a line and exp(-j w t) a turn of the phasor: Simpson's rule on three points of the piece.
    const span = record.time[i]! - record.time[i - 1]!;
    const slope = (record.values[i]! - record.values[i - 1]!) / span;
    const at = (t: number) => record.values[i - 1]! + slope * (t - record.time[i - 1]!);
    const tm = (ta + tb) / 2;
    const h = tb - ta;
    const f0 = at(ta);
    const fm = at(tm);
    const f1 = at(tb);
    re += (h / 6) * (f0 * Math.cos(w * ta) + 4 * fm * Math.cos(w * tm) + f1 * Math.cos(w * tb));
    im -= (h / 6) * (f0 * Math.sin(w * ta) + 4 * fm * Math.sin(w * tm) + f1 * Math.sin(w * tb));
  }
  const scale = 2 / (t1 - t0);
  return cx(re * scale, im * scale);
}

export interface Fundamental {
  /** The peak of the component at the frequency. */
  amplitude: number;
  /** Its phase in degrees, as a cosine: v = amplitude cos(w t + phase). */
  phase: number;
}

export function fundamental(record: Record2, f: number, from?: number, to?: number): Fundamental {
  const a = phasor(record, f, from, to);
  return { amplitude: cabs(a), phase: cangle(a) };
}

/**
 * The phase of the second signal ahead of the first at frequency `f`, in degrees from -180 to 180, and the ratio of their
 * amplitudes there, from the Fourier component of each. Both are taken over the same whole periods.
 */
export function phaseDifference(
  first: Record2,
  second: Record2,
  f: number,
  from?: number,
  to?: number,
): { phase: number; gain: number } {
  const a = phasor(first, f, from, to);
  const b = phasor(second, f, from, to);
  let phase = cangle(b) - cangle(a);
  if (phase > 180) phase -= 360;
  if (phase <= -180) phase += 360;
  return { phase, gain: cabs(b) / cabs(a) };
}

/**
 * The frequency of a signal from the times at which it rises through the middle of its range, over the periods between the first
 * and the last: the same definition as a counter's, and nothing like the Fourier method, so the two can be compared.
 */
export function crossingFrequency(record: Record2, from?: number, to?: number): number | undefined {
  const t0 = from ?? record.time[0] ?? 0;
  const t1 = to ?? record.time[record.time.length - 1] ?? 0;
  const s = stats(record, t0, t1);
  if (s.peakToPeak <= 0) return undefined;
  const mid = (s.max + s.min) / 2;
  const rises: number[] = [];
  for (let i = 1; i < record.time.length; i += 1) {
    const ta = record.time[i - 1]!;
    const tb = record.time[i]!;
    if (tb < t0 || ta > t1) continue;
    const a = record.values[i - 1]!;
    const b = record.values[i]!;
    if (a < mid && b >= mid) rises.push(ta + ((mid - a) / (b - a)) * (tb - ta));
  }
  if (rises.length < 2) return undefined;
  return (rises.length - 1) / (rises[rises.length - 1]! - rises[0]!);
}

export interface RippleMetrics {
  /** The mean of the output. */
  dc: number;
  /** The RMS of what is left when the mean is taken away. */
  acRms: number;
  /** The peak-to-peak of the same. */
  peakToPeak: number;
  /** The ripple factor: acRms / dc. */
  factor: number;
}

/** What a filtered or unfiltered rectifier output has of ripple, over a window of whole periods. */
export function ripple(record: Record2, from?: number, to?: number): RippleMetrics {
  const s = stats(record, from, to);
  return {
    dc: s.mean,
    acRms: s.acRms,
    peakToPeak: s.peakToPeak,
    factor: s.acRms / Math.abs(s.mean),
  };
}

export interface PowerMetrics {
  /** The mean of v i: the real power. */
  real: number;
  vrms: number;
  irms: number;
  /** V rms times I rms. */
  apparent: number;
  /** sqrt(S^2 - P^2). */
  reactive: number;
  /** P / S. */
  powerFactor: number;
}

/** The power from a voltage and the current beside it, sampled at the same times. */
export function power(
  time: readonly number[],
  v: readonly number[],
  i: readonly number[],
  from?: number,
  to?: number,
): PowerMetrics {
  const t0 = from ?? time[0] ?? 0;
  const t1 = to ?? time[time.length - 1] ?? 0;
  const product = v.map((x, k) => x * i[k]!);
  const real = integral({ time, values: product }, t0, t1, 'value') / (t1 - t0);
  const vrms = stats({ time, values: v }, t0, t1).rms;
  const irms = stats({ time, values: i }, t0, t1).rms;
  const apparent = vrms * irms;
  return {
    real,
    vrms,
    irms,
    apparent,
    reactive: Math.sqrt(Math.max(0, apparent * apparent - real * real)),
    powerFactor: apparent === 0 ? 0 : Math.abs(real) / apparent,
  };
}

/** The most that the voltage across a diode goes the wrong way: the peak inverse voltage seen in the record. */
export function peakInverse(record: Record2, from?: number, to?: number): number {
  return -stats(record, from, to).min;
}

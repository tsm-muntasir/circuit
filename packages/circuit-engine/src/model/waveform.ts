/**
 * Waveforms of the independent AC sources (`ac_voltage`, `ac_current`).
 *
 * A source has an optional `shape` (default `sine`) and an optional `duty` (percent, default 50).
 * Every shape is a closed-form function of time, so it is evaluated at the solver's time points with
 * no tabulation. With `u` the position in the cycle, `u = frac(f t + phase / 360)`, and `A`, `O` the
 * amplitude and `dcOffset`:
 *
 *   sine      O + A cos(2π u)                       (peak at u = 0, the same as before shapes existed)
 *   square    O + A for u < duty, O - A otherwise
 *   pulse     O + A for u < duty, O otherwise
 *   triangle  O + A (1 - 4 |w|), w = u for u < 1/2 and u - 1 otherwise   (peak at u = 0, continuous)
 *   sawtooth  O + A (2u - 1)                        (rising, from -A at u = 0, falls back at the end)
 *
 * Square, pulse and sawtooth jump at known times, which `waveformEdges` lists. At an edge the value
 * depends on which side is asked for: `after` is the right-hand limit (the new level), `before` the
 * left-hand limit. The transient solver uses `before` to arrive at an edge and `after` to restart from it.
 */

export const WAVE_SHAPES = ['sine', 'square', 'triangle', 'sawtooth', 'pulse'] as const;
export type WaveShape = (typeof WAVE_SHAPES)[number];

export type WaveSide = 'before' | 'after';

/** Shapes with jumps in value. The others are continuous. */
const JUMPING: ReadonlySet<WaveShape> = new Set<WaveShape>(['square', 'pulse', 'sawtooth']);

/** How close, in cycles, a time must be to an edge to count as being at it. */
const EDGE_TOLERANCE = 1e-9;

export const DEFAULT_DUTY_PERCENT = 50;

const DEG = Math.PI / 180;

export interface WaveformParams {
  shape: WaveShape;
  amplitude: number;
  frequency: number;
  /** Degrees. */
  phase: number;
  offset: number;
  /** Fraction of the cycle, 0 to 1 (not percent). */
  duty: number;
}

type Params = Readonly<Record<string, number | boolean | string>>;

export function isWaveShape(value: unknown): value is WaveShape {
  return typeof value === 'string' && (WAVE_SHAPES as readonly string[]).includes(value);
}

/** Read the waveform of a source from its parameters. A missing `shape` is a sine. */
export function waveformOf(params: Params): WaveformParams {
  const shape = params['shape'];
  const duty = params['duty'];
  return {
    shape: isWaveShape(shape) ? shape : 'sine',
    amplitude: (params['amplitude'] as number | undefined) ?? 0,
    frequency: (params['frequency'] as number | undefined) ?? 1,
    phase: (params['phase'] as number | undefined) ?? 0,
    offset: (params['dcOffset'] as number | undefined) ?? 0,
    duty: (typeof duty === 'number' ? duty : DEFAULT_DUTY_PERCENT) / 100,
  };
}

/** Whether a source's waveform is a plain sine, so that its phasor describes it completely. */
export function isSinusoidal(params: Params): boolean {
  return waveformOf(params).shape === 'sine';
}

/**
 * Value of a source at time `t`. `side` only matters at a jump. A time within `snap` seconds of a jump
 * counts as being at it, which lets a solver whose time points carry rounding errors still arrive at
 * and leave an edge from the right sides.
 */
export function waveformValue(
  wave: WaveformParams,
  time: number,
  side: WaveSide = 'after',
  snap = 0,
): number {
  const { shape, amplitude: A, offset: O, duty } = wave;
  if (shape === 'sine') {
    return O + A * Math.cos(2 * Math.PI * wave.frequency * time + wave.phase * DEG);
  }
  const x = wave.frequency * time + wave.phase / 360;
  const eps = Math.max(EDGE_TOLERANCE, wave.frequency * snap);
  let u = x - Math.floor(x);
  // At the start of a cycle: the end of the previous one (u = 1) from the left, the start (u = 0) from the right.
  if (u < eps || u > 1 - eps) u = side === 'after' ? 0 : 1;
  switch (shape) {
    case 'square':
    case 'pulse': {
      let high: boolean;
      if (Math.abs(u - duty) <= eps) high = side === 'before';
      else high = u < duty;
      return shape === 'square' ? O + (high ? A : -A) : O + (high ? A : 0);
    }
    case 'triangle': {
      const w = u < 0.5 ? u : u - 1;
      return O + A * (1 - 4 * Math.abs(w));
    }
    case 'sawtooth':
      return O + A * (2 * u - 1);
  }
}

/**
 * Times in `(0, stopTime]` at which a jumping waveform jumps, in increasing order. Empty for the
 * continuous shapes. A jump at t = 0 itself is not listed: the start-up state already takes the
 * right-hand value there. At most `limit + 1` times are returned, so a caller can tell that there are too many.
 */
export function waveformEdges(wave: WaveformParams, stopTime: number, limit = Infinity): number[] {
  if (!JUMPING.has(wave.shape)) return [];
  const fractions = wave.shape === 'sawtooth' ? [0] : [0, wave.duty];
  const period = 1 / wave.frequency;
  const shift = wave.phase / 360;
  const times: number[] = [];
  const first = Math.floor(shift) - 1;
  const last = Math.ceil(wave.frequency * stopTime + shift) + 1;
  for (let k = first; k <= last; k += 1) {
    for (const fraction of fractions) {
      const t = (k + fraction) * period - shift * period;
      if (t > stopTime * 1e-12 && t <= stopTime * (1 + 1e-12)) times.push(t);
      if (times.length > limit) return times.sort((a, b) => a - b);
    }
  }
  return times.sort((a, b) => a - b);
}

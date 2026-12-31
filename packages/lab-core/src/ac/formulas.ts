/**
 * The closed forms of the AC laboratory (docs/AC_LAB.md): what a textbook gives for a waveform, an RC, RL or RLC circuit and
 * the power in it. Nothing here calls the engine or reads the bench, so a test or an experiment can compare what the
 * simulation shows with what these say, and a disagreement is a finding about one of them and not an echo of the other.
 * Frequencies are in hertz, angles in degrees, impedances in ohms.
 */

export const TAU = 2 * Math.PI;
const DEG = 180 / Math.PI;

/** Angular frequency: omega = 2 pi f. */
export const omega = (f: number): number => TAU * f;
/** The period of a frequency. */
export const period = (f: number): number => 1 / f;

// ---------------------------------------------------------------------------------------------------------------
// Complex numbers, only as many as the formulas need

export interface Cx {
  re: number;
  im: number;
}
export const cx = (re: number, im = 0): Cx => ({ re, im });
export const cadd = (a: Cx, b: Cx): Cx => cx(a.re + b.re, a.im + b.im);
export const cmul = (a: Cx, b: Cx): Cx => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
export const cdiv = (a: Cx, b: Cx): Cx => {
  const d = b.re * b.re + b.im * b.im;
  return cx((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d);
};
export const cabs = (a: Cx): number => Math.hypot(a.re, a.im);
/** The angle of a complex number in degrees, from -180 to 180. */
export const cangle = (a: Cx): number => Math.atan2(a.im, a.re) * DEG;
/** The parallel of two impedances: Z1 Z2 / (Z1 + Z2). */
export const parallel = (a: Cx, b: Cx): Cx => cdiv(cmul(a, b), cadd(a, b));

// ---------------------------------------------------------------------------------------------------------------
// Waveforms

export type Shape = 'sine' | 'square' | 'triangle' | 'sawtooth' | 'pulse';

export interface Wave {
  shape: Shape;
  /** The amplitude of the shape: the peak of the AC part, as the generator's amplitude is. */
  amplitude: number;
  offset?: number;
  /** The fraction of the period that a square wave or pulse is high, from 0 to 1. */
  duty?: number;
}

export interface WaveStats {
  max: number;
  min: number;
  /** The greatest distance from zero. */
  peak: number;
  peakToPeak: number;
  mean: number;
  /** The root of the mean of the square of the whole wave, offset included. */
  rms: number;
  /** The RMS of the wave with its mean taken away: what a meter in an AC mode reads. */
  acRms: number;
  /** The mean of the size of the wave (rectified mean). */
  meanAbs: number;
  /** RMS over the rectified mean: 1.1107 for a sine. */
  formFactor: number;
  /** Peak over RMS: 1.4142 for a sine. */
  crestFactor: number;
}

/**
 * What a wave has, worked out by integrating its shape over a period. The unit shape f goes between -1 and 1 (0 and 1 for a pulse),
 * and its mean and mean square are the closed forms below; the wave is `offset + amplitude f`.
 *   sine           mean 0     mean square 1/2
 *   square, duty D mean 2D-1  mean square 1
 *   triangle       mean 0     mean square 1/3
 *   sawtooth       mean 0     mean square 1/3
 *   pulse, duty D  mean D     mean square D
 */
export function waveStats(wave: Wave): WaveStats {
  const a = Math.abs(wave.amplitude);
  const o = wave.offset ?? 0;
  const d = wave.duty ?? 0.5;
  let fMean: number;
  let fSquare: number;
  let lo: number;
  let hi: number;
  switch (wave.shape) {
    case 'sine':
      [fMean, fSquare, lo, hi] = [0, 0.5, -1, 1];
      break;
    case 'square':
      [fMean, fSquare, lo, hi] = [2 * d - 1, 1, -1, 1];
      break;
    case 'triangle':
    case 'sawtooth':
      [fMean, fSquare, lo, hi] = [0, 1 / 3, -1, 1];
      break;
    case 'pulse':
      [fMean, fSquare, lo, hi] = [d, d, 0, 1];
      break;
  }
  const mean = o + wave.amplitude * fMean;
  const meanSquare = o * o + 2 * o * wave.amplitude * fMean + a * a * fSquare;
  const rms = Math.sqrt(meanSquare);
  const acRms = Math.sqrt(Math.max(0, a * a * (fSquare - fMean * fMean)));
  const max = o + (wave.amplitude >= 0 ? a * hi : a * -lo);
  const min = o + (wave.amplitude >= 0 ? a * lo : a * -hi);
  // The mean of the size, for a wave with no offset: the form factor of the table of waveforms.
  const meanAbs =
    wave.shape === 'sine' && o === 0
      ? (2 * a) / Math.PI
      : wave.shape === 'triangle' && o === 0
        ? a / 2
        : wave.shape === 'sawtooth' && o === 0
          ? a / 2
          : wave.shape === 'square' && o === 0
            ? a
            : numericMeanAbs(wave);
  return {
    max,
    min,
    peak: Math.max(Math.abs(max), Math.abs(min)),
    peakToPeak: max - min,
    mean,
    rms,
    acRms,
    meanAbs,
    formFactor: meanAbs === 0 ? Infinity : rms / meanAbs,
    crestFactor: rms === 0 ? Infinity : Math.max(Math.abs(max), Math.abs(min)) / rms,
  };
}

/** The value of the wave at a fraction of its period, from 0 to 1, starting where the engine's generator starts each shape. */
export function waveAt(wave: Wave, u: number): number {
  const o = wave.offset ?? 0;
  const d = wave.duty ?? 0.5;
  const x = u - Math.floor(u);
  switch (wave.shape) {
    case 'sine':
      return o + wave.amplitude * Math.sin(TAU * x);
    case 'square':
      return o + (x < d ? wave.amplitude : -wave.amplitude);
    case 'pulse':
      return o + (x < d ? wave.amplitude : 0);
    case 'triangle': {
      const w = x < 0.25 ? x : x < 0.75 ? 0.5 - x : x - 1;
      return o + wave.amplitude * 4 * w;
    }
    case 'sawtooth':
      return o + wave.amplitude * (2 * x - 1);
  }
}

/** The mean of |wave| over a period by the midpoint rule, for the shapes with an offset that has no closed form here. */
function numericMeanAbs(wave: Wave): number {
  const n = 20000;
  let sum = 0;
  for (let i = 0; i < n; i += 1) sum += Math.abs(waveAt(wave, (i + 0.5) / n));
  return sum / n;
}

/** The peak of a sine from its RMS, and its RMS from its peak. */
export const peakFromRms = (rms: number): number => rms * Math.SQRT2;
export const rmsFromPeak = (peak: number): number => peak / Math.SQRT2;

/**
 * The phase difference of two waves of one frequency, from the time between the same points of each: 360 degrees times the delay
 * over the period. Positive when the second is ahead of the first, that is, when it reaches the point earlier.
 */
export const phaseFromDelay = (delay: number, frequency: number): number =>
  -360 * frequency * delay;

// ---------------------------------------------------------------------------------------------------------------
// Reactance and impedance

/** The reactance of an inductor: X_L = omega L. */
export const inductiveReactance = (f: number, l: number): number => omega(f) * l;
/** The reactance of a capacitor, as a positive number: X_C = 1 / (omega C). */
export const capacitiveReactance = (f: number, c: number): number => 1 / (omega(f) * c);

/** The impedances of the three parts: R, jwL and 1 / (jwC). */
export const zR = (r: number): Cx => cx(r, 0);
export const zL = (f: number, l: number): Cx => cx(0, omega(f) * l);
export const zC = (f: number, c: number): Cx => cx(0, -1 / (omega(f) * c));

export interface Branch {
  /** The impedance of the circuit as seen by the source. */
  z: Cx;
  magnitude: number;
  /** The angle of the voltage ahead of the current, in degrees: positive when the circuit is inductive. */
  phase: number;
}

const branch = (z: Cx): Branch => ({ z, magnitude: cabs(z), phase: cangle(z) });

export const rcSeries = (r: number, c: number, f: number): Branch => branch(cadd(zR(r), zC(f, c)));
export const rlSeries = (r: number, l: number, f: number): Branch => branch(cadd(zR(r), zL(f, l)));
export const rlcSeries = (r: number, l: number, c: number, f: number): Branch =>
  branch(cadd(zR(r), cadd(zL(f, l), zC(f, c))));
/** R, C in parallel: Z = R / (1 + j w R C). */
export const rcParallel = (r: number, c: number, f: number): Branch =>
  branch(parallel(zR(r), zC(f, c)));
export const rlParallel = (r: number, l: number, f: number): Branch =>
  branch(parallel(zR(r), zL(f, l)));
/** R, L and C in parallel: 1/Z = 1/R + 1/(jwL) + jwC. */
export const rlcParallel = (r: number, l: number, c: number, f: number): Branch =>
  branch(parallel(parallel(zR(r), zL(f, l)), zC(f, c)));

export interface Transfer {
  /** |Vout / Vin| */
  gain: number;
  /** The angle of the output ahead of the input, in degrees. */
  phase: number;
}

const transfer = (h: Cx): Transfer => ({ gain: cabs(h), phase: cangle(h) });

/** The voltage across the capacitor of a series RC, from a source with `source` ohm of its own: 1 / (1 + j w R C). */
export const rcLowPass = (r: number, c: number, f: number, source = 0): Transfer =>
  transfer(cdiv(zC(f, c), cadd(zR(r + source), zC(f, c))));
/** The voltage across the resistor of a series RC: j w R C / (1 + j w R C). */
export const rcHighPass = (r: number, c: number, f: number, source = 0): Transfer =>
  transfer(cdiv(zR(r), cadd(zR(r + source), zC(f, c))));
/** The voltage across the inductor of a series RL: j w L / (R + j w L). */
export const rlHighPass = (r: number, l: number, f: number, source = 0): Transfer =>
  transfer(cdiv(zL(f, l), cadd(zR(r + source), zL(f, l))));
/** The voltage across the resistor of a series RL: R / (R + j w L). */
export const rlLowPass = (r: number, l: number, f: number, source = 0): Transfer =>
  transfer(cdiv(zR(r), cadd(zR(r + source), zL(f, l))));
/**
 * The voltage across the capacitor of a series RLC, from a source with `source` ohm of its own: 1 / (1 - w^2 L C + j w R C).
 * At resonance it is Q times the source's, a quarter of a cycle behind it.
 */
export const rlcAcrossC = (r: number, l: number, c: number, f: number, source = 0): Transfer =>
  transfer(cdiv(zC(f, c), cadd(zR(r + source), cadd(zL(f, l), zC(f, c)))));
/** The voltage across the resistor of a series RLC: it has the phase of the current, and is largest at resonance. */
export const rlcAcrossR = (r: number, l: number, c: number, f: number, source = 0): Transfer =>
  transfer(cdiv(zR(r), cadd(zR(r + source), cadd(zL(f, l), zC(f, c)))));

/** The cut-off frequency of an RC or an RL: where the gain is 1 / sqrt 2 and the phase is 45 degrees. */
export const rcCutoff = (r: number, c: number): number => 1 / (TAU * r * c);
export const rlCutoff = (r: number, l: number): number => r / (TAU * l);

/** The time constants: tau = R C and tau = L / R. */
export const rcTime = (r: number, c: number): number => r * c;
export const rlTime = (r: number, l: number): number => l / r;

// ---------------------------------------------------------------------------------------------------------------
// Resonance

export interface Resonance {
  /** f0 = 1 / (2 pi sqrt(L C)) */
  frequency: number;
  /** The quality factor. */
  q: number;
  /** The bandwidth between the half-power points: f0 / Q. */
  bandwidth: number;
  /** The half-power frequencies, f0 (sqrt(1 + 1/(4 Q^2)) -+ 1/(2 Q)). */
  lower: number;
  upper: number;
}

const bands = (f0: number, q: number): Resonance => ({
  frequency: f0,
  q,
  bandwidth: f0 / q,
  lower: f0 * (Math.sqrt(1 + 1 / (4 * q * q)) - 1 / (2 * q)),
  upper: f0 * (Math.sqrt(1 + 1 / (4 * q * q)) + 1 / (2 * q)),
});

/** The resonant frequency of an L and a C: where the two reactances are equal. */
export const resonantFrequency = (l: number, c: number): number => 1 / (TAU * Math.sqrt(l * c));

/** A series RLC: Q = sqrt(L/C) / R. At resonance the impedance is R, and the voltage across C and L is Q times the source's. */
export const seriesResonance = (r: number, l: number, c: number): Resonance =>
  bands(resonantFrequency(l, c), Math.sqrt(l / c) / r);

/** A parallel RLC: Q = R sqrt(C/L). At resonance the impedance is R and the current in L and C is Q times the source's. */
export const parallelResonance = (r: number, l: number, c: number): Resonance =>
  bands(resonantFrequency(l, c), r * Math.sqrt(c / l));

// ---------------------------------------------------------------------------------------------------------------
// Power

export interface Power {
  /** Real power in watts: V I cos(phi). */
  real: number;
  /** Reactive power in volt-amperes reactive: V I sin(phi), positive for an inductive load. */
  reactive: number;
  /** Apparent power in volt-amperes: V I. */
  apparent: number;
  /** cos(phi), from 0 to 1. */
  powerFactor: number;
}

/** The power from the RMS voltage and current, and the angle of the voltage ahead of the current, in degrees. */
export function acPower(vrms: number, irms: number, phaseDegrees: number): Power {
  const phi = phaseDegrees / DEG;
  const apparent = vrms * irms;
  return {
    real: apparent * Math.cos(phi),
    reactive: apparent * Math.sin(phi),
    apparent,
    powerFactor: Math.abs(Math.cos(phi)),
  };
}

/** The power in a branch driven by a source of `vrms`: I = V / |Z|, phi = the angle of Z. */
export function branchPower(b: Branch, vrms: number): Power {
  return acPower(vrms, vrms / b.magnitude, b.phase);
}

/** The capacitance in parallel that brings a load of real power P at power factor `from` up to `to`, on a supply of `vrms` and `f`. */
export function correctionCapacitance(
  real: number,
  from: number,
  to: number,
  vrms: number,
  f: number,
): number {
  const q1 = real * Math.tan(Math.acos(from));
  const q2 = real * Math.tan(Math.acos(to));
  return (q1 - q2) / (omega(f) * vrms * vrms);
}

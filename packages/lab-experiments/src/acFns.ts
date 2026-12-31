import { ac } from '@eee/lab-core';
import type { ac as AcModule } from '@eee/lab-core';
import type { Fn } from './expr.ts';

/**
 * The functions an expected value of an AC experiment may call (docs/AC_LAB.md). Each is a closed form of `@eee/lab-core`'s `ac`
 * module: nothing here solves a circuit, so a reading that agrees with one agrees with the equations and not with a second run of the
 * same solver. Numbers are in volts, ohms, farads, henries, hertz and degrees; a name in quotes picks which number of a result.
 *
 *   par(a, b, ...)                    resistances in parallel
 *   hypot(a, b)  atand(x)  sqrt(x)  abs(x)  sin(x)  cos(x)  exp(x)  ln(x)   (the angle functions in radians, atand in degrees)
 *   wave('sine', 'rms', amplitude, offset, duty)    what a wave has: 'peak', 'pp', 'mean', 'rms', 'acrms', 'crest', 'form'
 *   rclow('gain', r, c, f, source)    the gain across the capacitor of a series RC (or 'phase', in degrees); rchigh across the resistor
 *   rlhigh('gain', r, l, f, source)   the gain across the inductor of a series RL; rllow across the resistor
 *   xc(f, c)  xl(f, l)                the reactances
 *   rlcc('gain' | 'phase', r, l, c, f, source)   across the capacitor of a series RLC; rlcr across the resistor
 *   rlc('f0' | 'q' | 'bw' | 'lower' | 'upper', r, l, c)      the series resonance
 *   rect('half-wave' | 'full-wave' | 'bridge', 'dc' | 'rms' | 'acrms' | 'peak' | 'ripple' | 'efficiency' | 'piv', vm, vd)
 *   cap('ripple' | 'dc' | 'acrms' | 'factor' | 'conduction', peak, r, c, pulseFrequency, pulsesPerCycle)
 *   rcf('attenuation' | 'drop', rs, c2, rl, f, dcIn)    an RC section behind the capacitor
 *   sawrc('pp' | 'rms', vr, rs, c2, rl, f)   the ripple of a reservoir capacitor, a saw-tooth of vr, after an RC section
 *   xfmr('open' | 'loaded' | 'winding', vprimary, n, k, rp, rs, current)
 */

const n = (x: number | string): number => {
  if (typeof x !== 'number') throw new Error(`${x} is a word where a number is wanted`);
  return x;
};
const word = (x: number | string): string => {
  if (typeof x !== 'string') throw new Error(`${x} is a number where a word is wanted`);
  return x;
};

function pick<T extends object>(what: string, from: T, key: string): number {
  const value = (from as Record<string, unknown>)[key];
  if (typeof value !== 'number') throw new Error(`${what} has no ${key}`);
  return value;
}

const WAVE: Record<string, keyof AcModule.WaveStats> = {
  peak: 'peak',
  pp: 'peakToPeak',
  mean: 'mean',
  rms: 'rms',
  acrms: 'acRms',
  crest: 'crestFactor',
  form: 'formFactor',
  max: 'max',
  min: 'min',
};

export const acFns: Readonly<Record<string, Fn>> = {
  par: (...values) => 1 / values.reduce<number>((sum, v) => sum + 1 / n(v), 0),
  hypot: (a, b) => Math.hypot(n(a), n(b)),
  atand: (x) => (Math.atan(n(x)) * 180) / Math.PI,
  sin: (x) => Math.sin(n(x)),
  cos: (x) => Math.cos(n(x)),
  exp: (x) => Math.exp(n(x)),
  ln: (x) => Math.log(n(x)),
  wave: (shape, key, amplitude, offset = 0, duty = 0.5) =>
    pick(
      'a wave',
      ac.waveStats({
        shape: word(shape) as AcModule.Shape,
        amplitude: n(amplitude),
        offset: n(offset),
        duty: n(duty),
      }),
      WAVE[word(key)] ?? word(key),
    ),
  xc: (f, c) => ac.capacitiveReactance(n(f), n(c)),
  xl: (f, l) => ac.inductiveReactance(n(f), n(l)),
  rclow: (key, r, c, f, source = 0) =>
    pick('a low-pass RC', ac.rcLowPass(n(r), n(c), n(f), n(source)), word(key)),
  rchigh: (key, r, c, f, source = 0) =>
    pick('a high-pass RC', ac.rcHighPass(n(r), n(c), n(f), n(source)), word(key)),
  rlhigh: (key, r, l, f, source = 0) =>
    pick('a high-pass RL', ac.rlHighPass(n(r), n(l), n(f), n(source)), word(key)),
  rllow: (key, r, l, f, source = 0) =>
    pick('a low-pass RL', ac.rlLowPass(n(r), n(l), n(f), n(source)), word(key)),
  rlcc: (key, r, l, c, f, source = 0) =>
    pick('a series RLC', ac.rlcAcrossC(n(r), n(l), n(c), n(f), n(source)), word(key)),
  rlcr: (key, r, l, c, f, source = 0) =>
    pick('a series RLC', ac.rlcAcrossR(n(r), n(l), n(c), n(f), n(source)), word(key)),
  rlc: (key, r, l, c) => {
    const s = ac.seriesResonance(n(r), n(l), n(c));
    const k = word(key);
    return k === 'f0' ? s.frequency : k === 'bw' ? s.bandwidth : pick('a resonance', s, k);
  },
  rect: (kind, key, vm, vd) => {
    const out: AcModule.RectifierOutput = ac.rectifier(
      word(kind) as AcModule.RectifierKind,
      n(vm),
      n(vd),
    );
    const k = word(key);
    return pick('a rectifier', out, k === 'acrms' ? 'acRms' : k);
  },
  cap: (key, peak, r, c, pulseFrequency, pulses = 2) => {
    const f = ac.capacitorFilter(n(peak), n(r), n(c), n(pulseFrequency), pulses === 1 ? 1 : 2);
    const k = word(key);
    return pick(
      'a capacitor filter',
      f,
      k === 'acrms' ? 'acRms' : k === 'factor' ? 'ripplefactor' : k,
    );
  },
  rcf: (key, rs, c2, rl, f, dcIn) =>
    pick(
      'an RC filter',
      ac.rcFilter(n(rs), n(c2), n(rl), n(f), n(dcIn)),
      word(key) === 'drop' ? 'dcDrop' : word(key),
    ),
  sawrc: (key, vr, rs, c2, rl, f) =>
    pick(
      'an RC section on a saw-tooth',
      ac.sawtoothThroughRc(n(vr), n(f), n(rs), n(c2), n(rl)),
      word(key) === 'rms' ? 'acRms' : word(key),
    ),
  xfmr: (key, vprimary, ratio, k, rp, rs, current = 0) =>
    pick(
      'a transformer',
      ac.transformerOutput(n(vprimary), n(ratio), n(k), n(rp), n(rs), n(current)),
      word(key),
    ),
};

/** The names of the functions an expected value of an AC experiment may call. */
export const AC_FUNCTION_NAMES: ReadonlySet<string> = new Set(Object.keys(acFns));

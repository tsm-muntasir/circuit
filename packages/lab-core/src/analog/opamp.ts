import { cabs, cadd, cangle, cdiv, cmul, cx, zC, zR } from '../ac/formulas.ts';
import type { Cx } from '../ac/formulas.ts';

/**
 * The operational amplifier circuits of the analog laboratory, worked out without the engine (docs/ANALOG_LAB.md section 2):
 * the closed-loop gains with a finite open-loop gain and a single pole, the errors of the offset and the bias currents, the
 * limit of the slew rate, the integrator, the differentiator, the summing and difference amplifiers, the comparator and the
 * Schmitt trigger, and the active filters. The feedback algebra is written out from the equations of the nodes, with the amplifier
 * as A(f) = A0 / (1 + j f / fp), fp = GBW / A0, so that what a finite gain or bandwidth does is in every response.
 */

export interface OpAmpFigures {
  /** The open-loop gain at DC, as a ratio. */
  a0: number;
  /** The gain-bandwidth product, in hertz. */
  gbw: number;
}

/** The open-loop gain at a frequency. */
export function openLoop(f: number, a: OpAmpFigures): Cx {
  const fp = a.gbw / a.a0;
  return cdiv(cx(a.a0), cx(1, f / fp));
}

export interface Response {
  gain: number;
  /** The phase of the output ahead of the input, in degrees. */
  phase: number;
  h: Cx;
}

const respond = (h: Cx): Response => ({ gain: cabs(h), phase: cangle(h), h });

/**
 * The inverting configuration with impedances: the input through `zi`, the feedback `zf`. With a gain A at the amplifier,
 * Vout / Vin = -(zf / zi) / (1 + (1 + zf / zi) / A).
 */
export function invertingWith(zi: Cx, zf: Cx, f: number, a: OpAmpFigures): Response {
  const ratio = cdiv(zf, zi);
  const loop = cdiv(cadd(cx(1), ratio), openLoop(f, a));
  return respond(cdiv(cx(-ratio.re, -ratio.im), cadd(cx(1), loop)));
}

/** The non-inverting configuration: Vout / Vin = (1 + zf / zg) / (1 + (1 + zf / zg) / A), `zg` from the inverting input to ground. */
export function nonInvertingWith(zg: Cx, zf: Cx, f: number, a: OpAmpFigures): Response {
  const g = cadd(cx(1), cdiv(zf, zg));
  return respond(cdiv(g, cadd(cx(1), cdiv(g, openLoop(f, a)))));
}

export const invertingAmplifier = (ri: number, rf: number, f: number, a: OpAmpFigures): Response =>
  invertingWith(zR(ri), zR(rf), f, a);
export const nonInvertingAmplifier = (
  rg: number,
  rf: number,
  f: number,
  a: OpAmpFigures,
): Response => nonInvertingWith(zR(rg), zR(rf), f, a);
export const voltageFollower = (f: number, a: OpAmpFigures): Response =>
  nonInvertingWith(zR(1e30), zR(1e-30), f, a);

/** The closed-loop gain at DC: -(Rf/Ri) / (1 + (1 + Rf/Ri) / A0), or the non-inverting one. */
export const invertingGainDc = (ri: number, rf: number, a0: number): number =>
  -(rf / ri) / (1 + (1 + rf / ri) / a0);
export const nonInvertingGainDc = (rg: number, rf: number, a0: number): number =>
  (1 + rf / rg) / (1 + (1 + rf / rg) / a0);

/** The bandwidth of a closed loop whose noise gain is `noiseGain` (1 + Rf/Ri for both amplifiers): GBW / noise gain, in hertz. */
export const closedLoopBandwidth = (gbw: number, noiseGain: number): number => gbw / noiseGain;

/** The input resistance seen by the signal in an inverting amplifier: Ri (the inverting input is a virtual ground). */
export const invertingInputResistance = (ri: number): number => ri;

// ---------------------------------------------------------------------------------------------------------------
// DC errors

export interface InputErrors {
  /** The offset voltage, in volts: the amplifier sees the non-inverting input higher by this. */
  vos: number;
  /** The bias current into the non-inverting and inverting inputs, in amperes (negative: out of the pin). */
  ibp: number;
  ibn: number;
}

/**
 * The output of an amplifier with its signal at zero: Vout = (1 + Rf/Ri)(Vos - Ibp Rp) + Ibn Rf, where `rp` is the resistance from
 * the non-inverting input to ground and `Ri` from the inverting input to ground. The signal's own contribution is added by the caller.
 */
export function outputOffset(e: InputErrors, ri: number, rf: number, rp: number): number {
  return (1 + rf / ri) * (e.vos - e.ibp * rp) + e.ibn * rf;
}

// ---------------------------------------------------------------------------------------------------------------
// Slew rate and swing

/** The highest frequency at which a sine of peak `vp` is not distorted by the slew rate `sr` (volts a second): sr / (2 pi vp). */
export const fullPowerBandwidth = (sr: number, vp: number): number => sr / (2 * Math.PI * vp);

/** The time a step of `dv` volts takes at the slew rate. */
export const slewTime = (dv: number, sr: number): number => Math.abs(dv) / sr;

/** The most the output of the model can swing, given the supply and the margin each side. */
export const outputSwing = (vplus: number, vminus: number, margin: number): [number, number] => [
  vminus + margin,
  vplus - margin,
];

/** The largest output current an amplifier gives into a load `rl` to a clamp of `limit` amperes: the voltage that the load then has. */
export const currentLimitedOutput = (vwanted: number, rl: number, limit: number): number =>
  Math.sign(vwanted) * Math.min(Math.abs(vwanted), limit * rl);

// ---------------------------------------------------------------------------------------------------------------
// Integrator and differentiator

/** The ideal integrator's gain at f: -1 / (j w R C), size 1 / (2 pi f R C), the output 90 degrees ahead of the input (the sign included). */
export const idealIntegrator = (r: number, c: number, f: number, a: OpAmpFigures): Response =>
  invertingWith(zR(r), zC(f, c), f, a);

/** The integrator with a resistor Rf across its capacitor (which keeps the DC gain finite): -Rf / R / (1 + j w Rf C). */
export function leakyIntegrator(
  r: number,
  rf: number,
  c: number,
  f: number,
  a: OpAmpFigures,
): Response {
  const zf = cdiv(cmul(zR(rf), zC(f, c)), cadd(zR(rf), zC(f, c)));
  return invertingWith(zR(r), zf, f, a);
}

/** The differentiator: the input through C (and a series resistor `rs` that limits its high-frequency gain), feedback Rf. */
export const differentiator = (
  c: number,
  rf: number,
  rs: number,
  f: number,
  a: OpAmpFigures,
): Response => invertingWith(cadd(zC(f, c), zR(rs)), zR(rf), f, a);

/** The output of an ideal integrator after `t` seconds of a constant input `vin`, from rest: -vin t / (R C). */
export const integratorRamp = (vin: number, t: number, r: number, c: number): number =>
  (-vin * t) / (r * c);

/** The peak output of an ideal integrator for a square wave of peak `vp` and frequency f: it is a triangle of peak-to-peak vp / (2 f R C). */
export const integratorTrianglePeakToPeak = (vp: number, f: number, r: number, c: number): number =>
  vp / (2 * f * r * c);

/** The output of an ideal differentiator for a ramp of slope `slope` volts a second: -R C slope. */
export const differentiatorOutput = (slope: number, r: number, c: number): number => -r * c * slope;

/** The time for the output of an integrator to reach `limit` volts from a DC input of `vin`, from rest, with an offset `voffset` that adds to the input. */
export function timeToSaturate(
  vin: number,
  voffset: number,
  r: number,
  c: number,
  limit: number,
): number {
  const slope = -(vin + voffset) / (r * c);
  return slope === 0 ? Infinity : limit / Math.abs(slope);
}

// ---------------------------------------------------------------------------------------------------------------
// Summing, difference, comparators

/** The inverting summing amplifier: -Rf (V1 / R1 + V2 / R2 + ...). */
export const summing = (rf: number, inputs: readonly { v: number; r: number }[]): number =>
  -rf * inputs.reduce((sum, x) => sum + x.v / x.r, 0);

/** The difference amplifier with R1, R2 on the inverting side and R3, R4 on the non-inverting side: R4/(R3+R4) (1 + R2/R1) V2 - R2/R1 V1. */
export const difference = (
  r1: number,
  r2: number,
  r3: number,
  r4: number,
  v1: number,
  v2: number,
): number => (r4 / (r3 + r4)) * (1 + r2 / r1) * v2 - (r2 / r1) * v1;

/** The thresholds of the inverting Schmitt trigger: +/- Vsat R1 / (R1 + R2), R1 from the non-inverting input to ground, R2 from it to the output. */
export function schmittInverting(
  r1: number,
  r2: number,
  vhigh: number,
  vlow: number,
): [number, number] {
  const k = r1 / (r1 + r2);
  return [vlow * k, vhigh * k];
}

/**
 * The thresholds of the non-inverting Schmitt trigger: the signal through R1 to the non-inverting input, R2 from the output to it,
 * the inverting input at ground: the output switches when the non-inverting input crosses zero, at Vin = -Vout R1 / R2.
 * Returns [the input that switches it low, the input that switches it high].
 */
export function schmittNonInverting(
  r1: number,
  r2: number,
  vhigh: number,
  vlow: number,
): [number, number] {
  return [(-vhigh * r1) / r2, (-vlow * r1) / r2];
}

/** The output of a comparator: the high level when the non-inverting input is above the inverting one, the low level otherwise. */
export const comparator = (vplus: number, vminus: number, vhigh: number, vlow: number): number =>
  vplus > vminus ? vhigh : vlow;

// ---------------------------------------------------------------------------------------------------------------
// Active filters

/** The first-order inverting low-pass filter: -(Rf / Ri) / (1 + j f / fc), fc = 1 / (2 pi Rf Cf). */
export function lowPassInverting(
  ri: number,
  rf: number,
  cf: number,
  f: number,
  a: OpAmpFigures,
): Response {
  const zf = cdiv(cmul(zR(rf), zC(f, cf)), cadd(zR(rf), zC(f, cf)));
  return invertingWith(zR(ri), zf, f, a);
}
export const lowPassCutoff = (rf: number, cf: number): number => 1 / (2 * Math.PI * rf * cf);

/** The first-order inverting high-pass filter: Ci in series with Ri at the input, Rf for the feedback: -(Rf / Ri) j f / fc / (1 + j f / fc). */
export function highPassInverting(
  ci: number,
  ri: number,
  rf: number,
  f: number,
  a: OpAmpFigures,
): Response {
  return invertingWith(cadd(zR(ri), zC(f, ci)), zR(rf), f, a);
}

/**
 * The Sallen-Key low-pass filter of unity gain, with R1 and R2 in series from the input, C1 from the node between them to the
 * output, C2 from the non-inverting input to ground: H = 1 / (1 + s C2 (R1 + R2) + s^2 R1 R2 C1 C2), taken with an ideal amplifier.
 */
export function sallenKeyLowPass(
  r1: number,
  r2: number,
  c1: number,
  c2: number,
  f: number,
): Response {
  const w = 2 * Math.PI * f;
  const den = cx(1 - w * w * r1 * r2 * c1 * c2, w * c2 * (r1 + r2));
  return respond(cdiv(cx(1), den));
}
export const sallenKeyCutoff = (r1: number, r2: number, c1: number, c2: number): number =>
  1 / (2 * Math.PI * Math.sqrt(r1 * r2 * c1 * c2));
export const sallenKeyQ = (r1: number, r2: number, c1: number, c2: number): number =>
  Math.sqrt(r1 * r2 * c1 * c2) / (c2 * (r1 + r2));

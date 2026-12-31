import { cabs, cadd, cangle, cdiv, cmul, cx } from '../ac/formulas.ts';
import type { Cx } from '../ac/formulas.ts';
import { GMIN, VT } from './diode.ts';

/**
 * The bipolar transistor circuits of the analog laboratory, worked out without the engine (docs/ANALOG_LAB.md section 2). The
 * model is the Ebers-Moll transport model with the Early effect that the simulator has, written here as equations in the
 * collector and base currents and solved by bisection on the voltage of the base-emitter junction, not by the nodal Newton
 * iteration of the engine. The textbook forms of the small-signal gains are given too and held to it in the tests.
 */

export interface Transistor {
  /** The saturation current, in amperes. */
  is: number;
  betaForward: number;
  betaReverse: number;
  /** The Early voltage, in volts. */
  early: number;
}

/** The Early voltage of the simulator's transistors. */
export const EARLY = 100;

export const transistorOf = (m: {
  saturationCurrent: number;
  betaForward: number;
  betaReverse: number;
}): Transistor => ({
  is: m.saturationCurrent,
  betaForward: m.betaForward,
  betaReverse: m.betaReverse,
  early: EARLY,
});

export interface Currents {
  /** Into the collector, the base and the emitter's opposite (all positive for an NPN in the active region), in amperes. */
  ic: number;
  ib: number;
}

/** The currents of an NPN at its base-emitter and base-collector voltages. */
export function currentsAt(vbe: number, vbc: number, t: Transistor): Currents {
  const iF = t.is * (Math.exp(vbe / VT) - 1) + GMIN * vbe;
  const iR = t.is * (Math.exp(vbc / VT) - 1) + GMIN * vbc;
  const early = Math.max(0.1, 1 - vbc / t.early);
  return {
    ic: (iF - iR) * early - iR / t.betaReverse,
    ib: iF / t.betaForward + iR / t.betaReverse,
  };
}

/** The base-emitter voltage that gives a base current `ib` at the collector-emitter voltage `vce`. */
export function vbeForBaseCurrent(ib: number, vce: number, t: Transistor): number {
  let lo = -2;
  let hi = 1.2;
  for (let k = 0; k < 64; k += 1) {
    const mid = (lo + hi) / 2;
    if (currentsAt(mid, mid - vce, t).ib > ib) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

/** The collector current at a fixed base current and collector-emitter voltage: a point of the output characteristic. */
export function collectorCurrent(ib: number, vce: number, t: Transistor): number {
  const vbe = vbeForBaseCurrent(ib, vce, t);
  return currentsAt(vbe, vbe - vce, t).ic;
}

/** The base-emitter voltage at a base current, with the collector held at `vce`: a point of the input characteristic. */
export const baseEmitterVoltage = vbeForBaseCurrent;

/** The collector-emitter voltage at which a transistor with base current `ib` and a collector fed through `rc` from `vcc` settles. */
export function saturatedBy(ib: number, vcc: number, rc: number, t: Transistor): number {
  // The collector voltage falls as the current grows; the current the transistor takes at vce is `collectorCurrent`, the resistor gives (vcc - vce) / rc.
  let lo = 0;
  let hi = vcc;
  for (let k = 0; k < 64; k += 1) {
    const mid = (lo + hi) / 2;
    if (collectorCurrent(ib, mid, t) > (vcc - mid) / rc) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

export interface BiasPoint {
  vb: number;
  ve: number;
  vc: number;
  vbe: number;
  vce: number;
  ib: number;
  ic: number;
  ie: number;
}

/**
 * The bias of a transistor with a divider (`r1` from the supply to the base, `r2` from the base to ground), a collector resistor
 * and an emitter resistor (either may be zero): Kirchhoff's laws on the base loop and the collector loop, solved for the base
 * current by bisection. The base loop is vth - ib rth - vbe - (ib + ic) re = 0.
 */
export function dividerBias(
  vcc: number,
  r1: number,
  r2: number,
  rc: number,
  re: number,
  t: Transistor,
): BiasPoint {
  return baseBias((vcc * r2) / (r1 + r2), (r1 * r2) / (r1 + r2), vcc, rc, re, t);
}

/**
 * The bias of a transistor whose base is fed by a source `vbb` through `rb` and whose collector is fed by `vcc` through `rc`, with
 * an emitter resistor `re`. The base loop is vbb - ib rb - vbe - (ib + ic) re = 0, solved for the base current by bisection.
 */
export function baseBias(
  vbb: number,
  rb: number,
  vcc: number,
  rc: number,
  re: number,
  t: Transistor,
): BiasPoint {
  const at = (ib: number): BiasPoint => {
    // The collector loop: the current the transistor passes at vce against the current the resistors let through,
    // ic (rc + re) + ib re = vcc - vce. The first rises with vce and the second falls, so the crossing is found by bisection.
    let lo = 0;
    let hi = Math.max(vcc, 0.05);
    for (let k = 0; k < 64; k += 1) {
      const mid = (lo + hi) / 2;
      const wanted = (vcc - mid - ib * re) / (rc + re);
      if (collectorCurrent(ib, mid, t) > wanted) hi = mid;
      else lo = mid;
    }
    const vce = (lo + hi) / 2;
    const vbe = vbeForBaseCurrent(ib, vce, t);
    const ic = collectorCurrent(ib, vce, t);
    const ie = ic + ib;
    const ve = ie * re;
    return { vb: ve + vbe, ve, vc: ve + vce, vbe, vce, ib, ic, ie };
  };
  let lo = 0;
  let hi = Math.max(vbb, 0) / Math.max(rb, 1);
  for (let k = 0; k < 64; k += 1) {
    const mid = (lo + hi) / 2;
    const p = at(mid);
    // vbb - ib rb - vb falls as ib grows.
    if (vbb - mid * rb - p.vb > 0) lo = mid;
    else hi = mid;
  }
  return at((lo + hi) / 2);
}

/** The DC load line: the collector current at which the collector-emitter voltage is `vce`, for `vcc`, `rc` and `re`. */
export const loadLineCurrent = (vcc: number, vce: number, rc: number, re: number): number =>
  (vcc - vce) / (rc + re);

/** Where the load line meets the axes: [the collector-emitter voltage at zero current, the current at zero voltage]. */
export const loadLineIntercepts = (vcc: number, rc: number, re: number): [number, number] => [
  vcc,
  vcc / (rc + re),
];

export interface SmallSignal {
  /** The transconductance, in siemens: Ic / Vt. */
  gm: number;
  /** The input resistance of the base, in ohms: beta / gm. */
  rpi: number;
  /** The output resistance from the Early effect, in ohms: (Va + Vce) / Ic. */
  ro: number;
}

export function smallSignal(ic: number, vce: number, beta: number, t: Transistor): SmallSignal {
  const gm = ic / VT;
  return { gm, rpi: beta / gm, ro: (t.early + vce) / ic };
}

/** The voltage gain of a common-emitter stage with the emitter bypassed: -gm (Rc || RL || ro). */
export function commonEmitterGain(s: SmallSignal, rc: number, rl: number): number {
  const parallel = 1 / (1 / rc + (rl === Infinity ? 0 : 1 / rl) + 1 / s.ro);
  return -s.gm * parallel;
}

/** With an unbypassed emitter resistance `re`: -beta Rc' / (rpi + (beta + 1) re), the output resistance of the transistor taken as large. */
export function commonEmitterGainWithEmitter(
  s: SmallSignal,
  beta: number,
  rc: number,
  rl: number,
  re: number,
): number {
  const load = rl === Infinity ? rc : (rc * rl) / (rc + rl);
  return (-beta * load) / (s.rpi + (beta + 1) * re);
}

/**
 * The voltage gain of a common-emitter stage from the base to the output, with any impedance `ze` from the emitter to the common
 * (the emitter resistor, in parallel with the bypass capacitor's) and the transistor's output resistance ro kept. The two nodes,
 * collector and emitter, are solved with complex admittances from the hybrid-pi model:
 *   collector:  (1/Rc' + 1/ro) vc - (gm + 1/ro) ve = -gm vb
 *   emitter:    -(1/ro) vc + (1/ze + 1/rpi + gm + 1/ro) ve = (1/rpi + gm) vb
 * `rc` is the load as the collector sees it, the collector resistor in parallel with whatever follows it.
 */
export function commonEmitterResponse(s: SmallSignal, rc: number, rl: number, ze: Cx): Cx {
  const load = rl === Infinity ? rc : (rc * rl) / (rc + rl);
  const go = 1 / s.ro;
  const gpi = 1 / s.rpi;
  const a11 = cx(1 / load + go);
  const a12 = cx(-(s.gm + go));
  const a21 = cx(-go);
  const a22 = cadd(cdiv(cx(1), ze), cx(gpi + s.gm + go));
  const det = cadd(cmul(a11, a22), cmul(cx(-1), cmul(a12, a21)));
  // vc = (b1 a22 - a12 b2) / det
  const numerator = cadd(cmul(cx(-s.gm), a22), cmul(cx(-1), cmul(a12, cx(gpi + s.gm))));
  return cdiv(numerator, det);
}

export const gainOf = (h: Cx): { gain: number; phase: number } => ({
  gain: cabs(h),
  phase: cangle(h),
});

/** The common-collector (emitter follower) gain: (beta + 1) Re' / (rpi + (beta + 1) Re'), where Re' = Re || RL. */
export function commonCollectorGain(s: SmallSignal, beta: number, re: number, rl: number): number {
  const load = rl === Infinity ? re : (re * rl) / (re + rl);
  return ((beta + 1) * load) / (s.rpi + (beta + 1) * load);
}

/** The common-base voltage gain: gm Rc', for the input at the emitter and the base held at the signal ground. */
export function commonBaseGain(s: SmallSignal, rc: number, rl: number): number {
  const load = rl === Infinity ? rc : (rc * rl) / (rc + rl);
  return s.gm * load;
}

/** The input resistance of the common-base stage as the emitter sees it: about 1 / gm. */
export const commonBaseInputResistance = (s: SmallSignal): number => 1 / s.gm;

/** The input resistance of a common-emitter stage, the divider across the base: R1 || R2 || rpi (emitter bypassed). */
export function commonEmitterInput(r1: number, r2: number, rpi: number): number {
  return 1 / (1 / r1 + 1 / r2 + 1 / rpi);
}

/** The current gain of a stage: the output current into the load over the input current from the source. */
export function currentGain(voltageGain: number, rin: number, rl: number): number {
  return (voltageGain * rin) / rl;
}

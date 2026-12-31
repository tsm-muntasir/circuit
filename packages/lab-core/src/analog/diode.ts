/**
 * The diode circuits of the analog laboratory, worked out without the engine (docs/ANALOG_LAB.md section 2). The equations of
 * the models are the Shockley equation (with a series resistance, and the conductance of 1 pS that every junction of the
 * simulator has across it), and for a Zener diode the same with an exponential breakdown that gives 5 mA at the Zener voltage.
 * A loop with a series resistor is solved here by bisection on the voltage of the junction, a way that has nothing in common
 * with the engine's Newton iteration on the nodal equations; for the plain diode the exact answer in the Lambert W function is
 * given too, and the two are held to each other in the tests.
 */

/** The thermal voltage at 300 K, in volts. */
export const VT = 0.025852;
/** The conductance that every junction has across it, so that a reverse biased one is never open. */
export const GMIN = 1e-12;
/** The current of a Zener diode at its breakdown voltage, and the emission coefficient of its breakdown. */
export const ZENER_TEST_CURRENT = 5e-3;
export const ZENER_EMISSION = 1.5;

export interface Junction {
  /** The saturation current, in amperes. */
  is: number;
  /** The emission coefficient. */
  n: number;
  /** The resistance in series with the junction, in ohms. */
  rs: number;
  /** The breakdown voltage of a Zener diode, in volts. Absent for any other diode. */
  vz?: number;
}

/** The current of the junction alone at the voltage `vd` across it. */
export function junctionCurrent(vd: number, j: Junction): number {
  let i = j.is * (Math.exp(vd / (j.n * VT)) - 1) + GMIN * vd;
  if (j.vz !== undefined) i -= ZENER_TEST_CURRENT * Math.exp(-(vd + j.vz) / (ZENER_EMISSION * VT));
  return i;
}

export interface DiodeOperatingPoint {
  /** The current, positive from the anode to the cathode, in amperes. */
  current: number;
  /** The voltage across the junction itself, in volts. */
  junction: number;
  /** The voltage at the terminals: the junction and its series resistance. */
  terminal: number;
}

/** The point of a diode in series with `r` ohms across `vs` volts (the anode on the plus side). */
export function diodeLoop(vs: number, r: number, j: Junction): DiodeOperatingPoint {
  // The junction voltage vd satisfies vd + (r + rs) i(vd) = vs, and the left side grows with vd.
  const f = (vd: number): number => vd + (r + j.rs) * junctionCurrent(vd, j) - vs;
  let lo = Math.min(vs, 0) - 1;
  let hi = Math.max(vs, 0) + 1;
  // The bracket is widened for a Zener diode, whose breakdown is far below zero.
  while (f(lo) > 0) lo -= 5;
  while (f(hi) < 0) hi += 5;
  for (let k = 0; k < 200; k += 1) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) hi = mid;
    else lo = mid;
  }
  const vd = (lo + hi) / 2;
  const current = junctionCurrent(vd, j);
  return { current, junction: vd, terminal: vd + current * j.rs };
}

/** The voltage across the terminals of a diode that carries `i` amperes forward. */
export function forwardVoltage(i: number, j: Junction): number {
  // Newton on the junction voltage, from the Shockley estimate, with the conductance of the junction taken in.
  let vd = j.n * VT * Math.log1p(i / j.is);
  for (let k = 0; k < 50; k += 1) {
    const g = (j.is * Math.exp(vd / (j.n * VT))) / (j.n * VT) + GMIN;
    const step = (junctionCurrent(vd, j) - i) / g;
    vd -= step;
    if (Math.abs(step) < 1e-15) break;
  }
  return vd + i * j.rs;
}

/** The small-signal resistance of the junction and its series resistance at a current: n Vt / I plus rs. */
export const dynamicResistance = (i: number, j: Junction): number =>
  (j.n * VT) / Math.abs(i) + j.rs;

/** The ideality factor that two points of a forward characteristic give: n = (V2 - V1) / (Vt ln(I2 / I1)), the series resistance taken out. */
export function idealityFromPoints(v1: number, i1: number, v2: number, i2: number, rs = 0): number {
  return (v2 - i2 * rs - (v1 - i1 * rs)) / (VT * Math.log(i2 / i1));
}

/** The principal branch of the Lambert W function for x >= 0 (Halley's method). */
export function lambertW(x: number): number {
  if (x === 0) return 0;
  let w = x < 1 ? x : Math.log(x) - Math.log(Math.log(x) + 1);
  for (let k = 0; k < 60; k += 1) {
    const e = Math.exp(w);
    const f = w * e - x;
    const step = f / (e * (w + 1) - ((w + 2) * f) / (2 * w + 2));
    w -= step;
    if (Math.abs(step) < 1e-15 * (1 + Math.abs(w))) break;
  }
  return w;
}

/**
 * The exact current of an ideal Shockley diode (no GMIN, no breakdown) in series with a resistance `r`, across `vs`:
 * I = (nVt / r) W((Is r / nVt) exp((vs + Is r) / nVt)) - Is. For a very large exponent W is found from its logarithm.
 */
export function diodeLoopExact(vs: number, r: number, is: number, n: number): number {
  const nvt = n * VT;
  const a = (is * r) / nvt;
  const y = (vs + is * r) / nvt;
  let w: number;
  if (y + Math.log(a) < 600) w = lambertW(a * Math.exp(y));
  else {
    // z + ln z = ln a + y, by Newton, for an exponent that would overflow.
    const c = Math.log(a) + y;
    w = c - Math.log(c);
    for (let k = 0; k < 60; k += 1) w -= (w + Math.log(w) - c) / (1 + 1 / w);
  }
  return (nvt / r) * w - is;
}

// ---------------------------------------------------------------------------------------------------------------
// Circuits

export interface ZenerRegulator {
  /** The voltage across the Zener diode and the load, in volts. */
  output: number;
  /** The current in the Zener diode, in amperes (reverse). */
  zener: number;
  /** The current in the load, in amperes. */
  load: number;
}

/**
 * A Zener diode across a load `rl`, fed from `vin` through `rs`. The load and the diode are in parallel, so the loop is solved
 * for the Zener alone against the Thevenin source of `vin`, `rs` and `rl`: vth = vin rl / (rs + rl), rth = rs || rl.
 */
export function zenerRegulator(vin: number, rs: number, rl: number, z: Junction): ZenerRegulator {
  const vth = rl === Infinity ? vin : (vin * rl) / (rs + rl);
  const rth = rl === Infinity ? rs : (rs * rl) / (rs + rl);
  // The diode is reversed: its anode is on the minus side, so the loop has the source with the opposite sign.
  const point = diodeLoop(-vth, rth, z);
  const output = -point.terminal;
  return { output, zener: -point.current, load: rl === Infinity ? 0 : output / rl };
}

/** The line regulation of a regulator: the change of the output for a change of the input, in volts a volt. */
export function lineRegulation(
  regulate: (vin: number) => number,
  from: number,
  to: number,
): number {
  return (regulate(to) - regulate(from)) / (to - from);
}

/** The load regulation: the fall of the output from a light load to a heavy one, in volts. */
export function loadRegulation(
  regulate: (rl: number) => number,
  light: number,
  heavy: number,
): number {
  return regulate(light) - regulate(heavy);
}

/**
 * The output of a parallel clipper at an instant: the signal `vin` through `r` into a node that a diode (anode at the node) holds
 * to `vref` plus its forward voltage. With no load the loop is the diode and the resistor against `vin - vref`.
 */
export function clipperOutput(vin: number, r: number, vref: number, j: Junction): number {
  return vin - r * diodeLoop(vin - vref, r, j).current;
}

/** The output of the clipper that cuts the negative half: the diode's cathode at the node, its anode at `vref`. */
export function negativeClipperOutput(vin: number, r: number, vref: number, j: Junction): number {
  return -clipperOutput(-vin, r, -vref, j);
}

/**
 * The level that a diode clamper puts the waveform at: a capacitor in series, a diode from ground to the output (anode at ground),
 * so that the negative peaks are held to the diode's drop below zero. The capacitor is charged to the peak less the drop at the
 * small current that has to flow to keep up with the load: `peak - drop`, the drop being the forward voltage at `current`.
 * The output then swings from -drop to 2 peak - drop. Returns the DC level (the mean of the output with the load's droop ignored).
 */
export function clamperLevel(peak: number, current: number, j: Junction): number {
  return peak - forwardVoltage(current, j);
}

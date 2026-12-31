import { TAU, cabs, cadd, cdiv, parallel, zC, zR } from './formulas.ts';

/**
 * The closed forms of the rectifier circuits (docs/AC_LAB.md): half-wave, centre-tap full-wave and bridge, with a diode that
 * drops a constant `vd` once it conducts, a capacitor filter and an RC filter, and what a transformer does to the voltage
 * in front of them. Like `formulas.ts`, nothing here calls the engine.
 *
 * The diode is the constant-drop model: it conducts when the wave is above `vd` and the wave less `vd` is what the load sees.
 * With the conduction angle from alpha = asin(vd / vm) to pi - alpha, the mean and the mean square of the output are the
 * integrals worked out in the comments below. A real diode drops a little more at its peak current than at its start, so the
 * simulated values are a little under these, by the amount the experiments' tolerances allow for.
 */

export type RectifierKind = 'half-wave' | 'full-wave' | 'bridge';

export interface RectifierOutput {
  /** The peak of the output pulse: vm less the drop of each diode in the path. */
  peak: number;
  /** The mean of the output: what a DC voltmeter reads. */
  dc: number;
  /** The RMS of the whole output, mean included. */
  rms: number;
  /** The RMS of the output with its mean taken away: what an AC-coupled meter reads. */
  acRms: number;
  /** The ripple factor of the unfiltered output: the AC RMS over the DC. */
  ripple: number;
  /** The ratio of the DC power in the load to the power the output carries: Vdc squared over Vrms squared. */
  efficiency: number;
  /** The form factor and the frequency of the output pulses over that of the supply. */
  formFactor: number;
  pulsesPerCycle: 1 | 2;
  /** The peak inverse voltage that a diode must stand. */
  piv: number;
}

/**
 * The output of a rectifier with a source of peak `vm` (per half of the secondary for the centre tap) and diodes of drop `vd`.
 * With the drop `d` the path has (one diode for the half-wave and the centre tap, two for the bridge) and alpha = asin(d / vm):
 *   half-wave   Vdc = (1/2pi) [2 vm cos(alpha) - d (pi - 2 alpha)]       one pulse a cycle
 *               Vrms^2 = (1/2pi) [vm^2 ((pi - 2alpha)/2 + sin(2alpha)/2) - 4 vm d cos(alpha) + d^2 (pi - 2 alpha)]
 *   full-wave   the same integrals over half a cycle: twice the half-wave values of Vdc and Vrms^2
 * With no drop, Vdc = vm / pi and Vrms = vm / 2 for the half-wave (ripple factor 1.211, efficiency 40.5 %), and
 * Vdc = 2 vm / pi and Vrms = vm / sqrt 2 for the full-wave (ripple factor 0.483, efficiency 81.1 %).
 */
export function rectifier(kind: RectifierKind, vm: number, vd: number): RectifierOutput {
  const drop = kind === 'bridge' ? 2 * vd : vd;
  const alpha = Math.asin(Math.min(1, drop / vm));
  const width = Math.PI - 2 * alpha;
  const cycleMean = (1 / TAU) * (2 * vm * Math.cos(alpha) - drop * width);
  const cycleSquare =
    (1 / TAU) *
    (vm * vm * (width / 2 + Math.sin(2 * alpha) / 2) -
      4 * vm * drop * Math.cos(alpha) +
      drop * drop * width);
  const pulses = kind === 'half-wave' ? 1 : 2;
  const dc = pulses * cycleMean;
  const meanSquare = pulses * cycleSquare;
  const rms = Math.sqrt(meanSquare);
  const acRms = Math.sqrt(Math.max(0, meanSquare - dc * dc));
  return {
    peak: vm - drop,
    dc,
    rms,
    acRms,
    ripple: acRms / dc,
    efficiency: (dc * dc) / meanSquare,
    formFactor: rms / dc,
    pulsesPerCycle: pulses,
    // The diode that is not conducting has the secondary's peak against it, and in the centre-tap circuit also the other half's:
    // the cathode is at the conducting diode's output, less its drop, and the anode at the other end of the secondary.
    piv: kind === 'full-wave' ? 2 * vm - vd : vm - (kind === 'bridge' ? vd : 0),
  };
}

/**
 * The peak inverse voltage of a diode with a capacitor behind it. In the half-wave circuit the capacitor holds the cathode at
 * vm - vd while the anode goes to -vm: 2 vm - vd, twice what it is without it. The centre-tap and bridge circuits have it
 * already, or never have more than vm - vd, with or without a capacitor.
 */
export function pivWithFilter(kind: RectifierKind, vm: number, vd: number): number {
  return kind === 'half-wave' ? 2 * vm - vd : rectifier(kind, vm, vd).piv;
}

export interface CapacitorFilter {
  /** The peak-to-peak ripple. */
  ripple: number;
  /** The mean of the output: the peak less half the ripple. */
  dc: number;
  /** The RMS of the ripple, taken as a triangle: Vr / (2 sqrt 3). */
  acRms: number;
  /** The ripple factor: the RMS of the ripple over the DC. */
  ripplefactor: number;
  /** The frequency of the ripple: the supply's, or twice it. */
  frequency: number;
  /** The fraction of each ripple period that the diodes conduct, charging the capacitor. */
  conduction: number;
}

/**
 * A capacitor `c` across a load `r`, fed by pulses of peak `peak` at `pulseFrequency`. The capacitor is charged to the peak and
 * discharges through the load for the time that the diodes are off, T - tc:
 *   Vr = peak (1 - exp(-(T - tc) / (R C)))
 * where tc is the time the diode conducts about the peak, found from the cap: the wave has fallen from the peak by Vr when it
 * leaves the capacitor, so tc = acos(1 - Vr / peak) / omega (omega of the supply, not of the pulses), and the two equations are iterated. With tc taken as zero the ripple is
 * the familiar I / (f C), a little over what it is.
 */
export function capacitorFilter(
  peak: number,
  r: number,
  c: number,
  pulseFrequency: number,
  pulsesPerCycle: 1 | 2 = 2,
): CapacitorFilter {
  const t = 1 / pulseFrequency;
  // The wave the capacitor follows is the supply's sine: 2 pi f of the supply, which is the pulse frequency over the pulses in a cycle.
  const w = (TAU * pulseFrequency) / pulsesPerCycle;
  let tc = 0;
  let ripple = peak * (1 - Math.exp(-t / (r * c)));
  for (let i = 0; i < 50; i += 1) {
    ripple = peak * (1 - Math.exp(-(t - tc) / (r * c)));
    const next = Math.acos(Math.max(-1, 1 - ripple / peak)) / w;
    if (Math.abs(next - tc) < 1e-12) break;
    tc = next;
  }
  const dc = peak - ripple / 2;
  const acRms = ripple / (2 * Math.sqrt(3));
  return {
    ripple,
    dc,
    acRms,
    ripplefactor: acRms / dc,
    frequency: pulseFrequency,
    conduction: tc / t,
  };
}

/** The ripple of a capacitor filter by the rule of thumb: the load current over the ripple frequency and the capacitance. */
export const rippleApproximation = (current: number, frequency: number, c: number): number =>
  current / (frequency * c);

export interface RcFilter {
  /** The ripple at the output over the ripple at the capacitor in front of it. */
  attenuation: number;
  /** The DC lost in the series resistor: Idc R. */
  dcDrop: number;
}

/**
 * A resistor `rs` from the first capacitor to a second, `c2`, across the load `rl`, at the ripple frequency `f`: a divider of rs
 * against the impedance of c2 in parallel with rl. The DC drop is the load current over rs, and the DC output the first
 * capacitor's DC times rl / (rs + rl).
 */
export function rcFilter(rs: number, c2: number, rl: number, f: number, dcIn: number): RcFilter {
  const z = parallel(zR(rl), zC(f, c2));
  const h = cdiv(z, cadd(zR(rs), z));
  const dcOut = (dcIn * rl) / (rs + rl);
  return { attenuation: cabs(h), dcDrop: dcIn - dcOut };
}

export interface FilteredRipple {
  /** The ripple at the output of the RC section, peak to peak. */
  pp: number;
  /** Its RMS value. */
  acRms: number;
}

/**
 * The ripple of a reservoir capacitor, taken as a saw-tooth that falls by `vr` in each period and jumps back up, passed through
 * the RC section: `rs` in series, `c2` across the load `rl`. The section is a first order low pass of gain g = rl / (rs + rl) and
 * time constant tau = (rs || rl) c2. For the input u = -b t on 0 < t < T (b = vr / T), the steady state of y' = (g u - y) / tau is
 *   y(t) = g (-b t + b tau + K e^(-t / tau)),   K = -b T / (1 - e^(-T / tau)),
 * from the particular solution for a ramp and the one that makes y(0) = y(T). The extremes are at t = 0 and where y' = 0,
 * t* = -tau ln((1 - e^(-T / tau)) tau / T). For T << tau this is vr T / (8 tau) g, the integral of the ramp, and for T >> tau it is g vr.
 */
export function sawtoothThroughRc(
  vr: number,
  f: number,
  rs: number,
  c2: number,
  rl: number,
): FilteredRipple {
  const g = rl / (rs + rl);
  const tau = ((rs * rl) / (rs + rl)) * c2;
  const T = 1 / f;
  const b = vr / T;
  const decay = 1 - Math.exp(-T / tau);
  const K = (-b * T) / decay;
  const y = (t: number): number => g * (-b * t + b * tau + K * Math.exp(-t / tau));
  const tStar = -tau * Math.log((decay * tau) / T);
  const top = y(Math.min(Math.max(tStar, 0), T));
  const bottom = Math.min(y(0), y(T));
  // The RMS of the AC part: the mean and mean square of the closed form, over four thousand points of the period.
  const n = 4000;
  let sum = 0;
  let squares = 0;
  for (let i = 0; i < n; i += 1) {
    const v = y(((i + 0.5) * T) / n);
    sum += v;
    squares += v * v;
  }
  const mean = sum / n;
  return { pp: top - bottom, acRms: Math.sqrt(Math.max(0, squares / n - mean * mean)) };
}

/** The DC at the output of that filter, with the resistor in series with the load. */
export const rcFilterDc = (dcIn: number, rs: number, rl: number): number => (dcIn * rl) / (rs + rl);

// ---------------------------------------------------------------------------------------------------------------
// Transformer

export interface TransformerOutput {
  /** The RMS voltage on the secondary with nothing connected to it: V1 k / n, with the small drop of the magnetising current ignored. */
  open: number;
  /** The RMS voltage with `current` RMS flowing in the secondary: the open-circuit voltage less the drop in the windings. */
  loaded: number;
  /** The resistance of the windings as the secondary sees it: Rs + Rp / n^2. */
  winding: number;
  /** The regulation: the fall from open to loaded, as a fraction of the loaded voltage. */
  regulation: number;
}

/**
 * A transformer of turns ratio `n` (primary to secondary), coupling `k` and winding resistances `rp` and `rs`, on a primary of
 * `vprimary` RMS. Without a load the secondary has k V1 / n. With a current `i` the windings drop i (rs + rp / n^2), taken here in
 * phase with the voltage, which is the case for a resistive load and is an upper bound otherwise.
 */
export function transformerOutput(
  vprimary: number,
  n: number,
  k: number,
  rp: number,
  rs: number,
  current = 0,
): TransformerOutput {
  const open = (vprimary * k) / n;
  const winding = rs + rp / (n * n);
  const loaded = open - current * winding;
  return { open, loaded, winding, regulation: loaded === 0 ? Infinity : (open - loaded) / loaded };
}

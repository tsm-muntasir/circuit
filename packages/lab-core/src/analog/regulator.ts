/**
 * The voltage regulators of the analog laboratory, worked out without the engine (docs/ANALOG_LAB.md section 2): the output of a
 * fixed regulator against its input and load (line and load regulation, the dropout and the current limit), the output of an
 * adjustable one from its two resistors, and the dissipation and the junction temperature.
 */

export { lineRegulation, loadRegulation } from './diode.ts';

export interface RegulatorFigures {
  nominal: number;
  /** The input at which the output is the nominal, in volts. */
  referenceInput: number;
  /** The change of the output for a change of the input, in volts a volt. */
  lineSensitivity: number;
  outputResistance: number;
  dropout: number;
  currentLimit: number;
  quiescentCurrent: number;
}

/**
 * The output of a positive regulator with its input at `vin` and a load that draws `current` amperes. The reference is
 * nominal + line (vin - referenceInput); the output cannot be higher than vin - dropout, nor lower than zero, and the load
 * current takes `outputResistance` of it until the current limit, beyond which the current is held at the limit.
 */
export function regulatorOutput(vin: number, current: number, r: RegulatorFigures): number {
  const reference = r.nominal + r.lineSensitivity * (vin - r.referenceInput);
  const held = Math.max(0, Math.min(reference, vin - r.dropout));
  return held - Math.min(current, r.currentLimit) * r.outputResistance;
}

/**
 * The output into a resistive load `rl`: the regulated voltage behind the output resistance, a divider, until the current it
 * gives would pass the current limit; beyond that the current is held at the limit and the output is `limit rl`.
 */
export function regulatorIntoLoad(vin: number, rl: number, r: RegulatorFigures): number {
  const reference = r.nominal + r.lineSensitivity * (vin - r.referenceInput);
  const held = Math.max(0, Math.min(reference, vin - r.dropout));
  const out = (held * rl) / (rl + r.outputResistance);
  return out / rl > r.currentLimit ? r.currentLimit * rl : out;
}

/** The output of an adjustable regulator: Vout = Vref (1 + R2 / R1) + Iadj R2. */
export const adjustableOutput = (vref: number, r1: number, r2: number, iadj: number): number =>
  vref * (1 + r2 / r1) + iadj * r2;

/** The power in a regulator: (Vin - Vout) Iout plus the supply current's share, Vin Iq. */
export const regulatorPower = (vin: number, vout: number, iout: number, iq: number): number =>
  (vin - vout) * iout + vin * iq;

/** The junction temperature from the power and the thermal resistance to the air, in degrees Celsius. */
export const junctionTemperature = (power: number, thetaJa: number, ambient: number): number =>
  ambient + power * thetaJa;

/** The most power a regulator can dissipate before its junction reaches `limit` degrees. */
export const maxDissipation = (limit: number, ambient: number, thetaJa: number): number =>
  (limit - ambient) / thetaJa;

/** Ripple rejection in decibels: the ripple at the input over the ripple at the output, 20 log of the ratio. */
export const rippleRejectionDb = (inputRipple: number, outputRipple: number): number =>
  20 * Math.log10(inputRipple / outputRipple);

/** The output ripple of a regulator with line sensitivity k for an input ripple: k times it. */
export const outputRipple = (inputRipple: number, lineSensitivity: number): number =>
  inputRipple * lineSensitivity;

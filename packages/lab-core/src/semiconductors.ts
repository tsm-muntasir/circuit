import type { Element } from '@eee/circuit-engine';

/**
 * The semiconductors of the bench as the engine's devices (docs/virtual-lab/02 section 5.3): what each type on the shelf
 * is, as the numbers of its equations. They are the figures of a teaching bench, chosen to give the forward voltage and the
 * gain the data sheet gives at its typical point, not a copy of the manufacturer's model. The series resistance of a
 * diode or an LED is a resistor of its own in the netlist, so the junction itself never has to carry an unlimited current.
 */

export interface DiodeModel {
  saturationCurrent: number;
  emissionCoefficient: number;
  /** The resistance in series with the junction. */
  seriesResistance: number;
}

export const DIODE_MODELS: Readonly<Record<string, DiodeModel>> = {
  '1N4148': { saturationCurrent: 2.52e-9, emissionCoefficient: 1.752, seriesResistance: 0.568 },
  '1N4007': { saturationCurrent: 7.69e-8, emissionCoefficient: 1.45, seriesResistance: 0.0342 },
};

/** The Zener diode's forward behaviour: a small signal diode. Its reverse breakdown is the engine's, at the voltage set. */
export const ZENER_FORWARD: DiodeModel = {
  saturationCurrent: 1e-12,
  emissionCoefficient: 1.2,
  seriesResistance: 1,
};

/** The forward voltage of each colour at 20 mA, and the emission coefficient that gives it a plausible slope. */
export const LED_TYPICAL_CURRENT = 0.02;
export const LED_COLOURS: Readonly<Record<string, { volts: number; emissionCoefficient: number }>> =
  {
    red: { volts: 1.85, emissionCoefficient: 1.9 },
    green: { volts: 2.1, emissionCoefficient: 2 },
    yellow: { volts: 2.0, emissionCoefficient: 2 },
    blue: { volts: 3.0, emissionCoefficient: 2.5 },
    white: { volts: 3.1, emissionCoefficient: 2.5 },
  };
export const LED_SERIES_RESISTANCE = 5;
/** The current an LED is rated for. Its brightness is drawn from the current against this, in a clamped range. */
export const LED_RATED_CURRENT = 0.02;

const VT = 0.025852;

export function ledModel(colour: string): DiodeModel {
  const c = LED_COLOURS[colour] ?? LED_COLOURS['red']!;
  const nvt = c.emissionCoefficient * VT;
  return {
    saturationCurrent: LED_TYPICAL_CURRENT * Math.exp(-c.volts / nvt),
    emissionCoefficient: c.emissionCoefficient,
    seriesResistance: LED_SERIES_RESISTANCE,
  };
}

export const BJT_MODELS: Readonly<
  Record<string, { saturationCurrent: number; betaForward: number; betaReverse: number }>
> = {
  // hFE of the 2N3904 is 100 to 300 at 10 mA and 1 V on the data sheet (onsemi): 200 is the middle of it, and keeps the Early effect inside the limit.
  '2N3904': { saturationCurrent: 6.7e-15, betaForward: 200, betaReverse: 6 },
  BC547: { saturationCurrent: 7e-15, betaForward: 400, betaReverse: 7 },
  '2N3906': { saturationCurrent: 1.4e-15, betaForward: 180, betaReverse: 4 },
  BC557: { saturationCurrent: 2e-14, betaForward: 250, betaReverse: 5 },
};

export const MOSFET_MODELS: Readonly<
  Record<
    string,
    { thresholdVoltage: number; transconductanceParameter: number; channelLengthModulation: number }
  >
> = {
  '2N7000': {
    thresholdVoltage: 2.1,
    transconductanceParameter: 0.1,
    channelLengthModulation: 0.01,
  },
  BS170: { thresholdVoltage: 2.1, transconductanceParameter: 0.12, channelLengthModulation: 0.01 },
};

/** The engine's elements for a junction diode part: its series resistance, then the junction. */
export function diodeElements(
  ref: string,
  type: 'diode' | 'zener' | 'led',
  anode: string,
  cathode: string,
  model: DiodeModel,
  extra: Record<string, number | string> = {},
): { resistor?: Element; device: Element } {
  const inner = model.seriesResistance > 0 ? `x:${ref}.int` : anode;
  const device: Element = {
    id: ref,
    type,
    nodes: { A: inner, K: cathode },
    params: {
      saturationCurrent: model.saturationCurrent,
      emissionCoefficient: model.emissionCoefficient,
      ...extra,
    },
  };
  return model.seriesResistance > 0
    ? {
        resistor: {
          id: `${ref}.Rs`,
          type: 'resistor',
          nodes: { A: anode, B: inner },
          params: { resistance: model.seriesResistance },
        },
        device,
      }
    : { device };
}

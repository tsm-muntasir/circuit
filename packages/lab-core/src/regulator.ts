import type { Element } from '@eee/circuit-engine';
import { Builder, limitedOutput } from './macro.ts';

/**
 * The three-terminal regulators as macro-models of the engine's own parts (docs/virtual-lab/02 section 5.4, docs/ANALOG_LAB.md
 * section 3), in the way of the op-amp (`opamp.ts`): a reference, a clamp, a buffer and an output resistance.
 *
 *   reference   a source of the output voltage above the COM pin (the ADJ pin of an adjustable one), moved by the line voltage:
 *               the input's change times the line sensitivity, through 1 megohm into the clamp node
 *   dropout     a diode from the clamp node to IN less the dropout, so the node cannot rise above IN - dropout,
 *               and one to the COM pin, so that it cannot fall below it
 *   output      a source behind the output resistance (the load regulation), whose current is clamped to the current limit
 *   supply      the quiescent current, as a resistance across IN and COM (for an adjustable one, the current out of ADJ)
 *
 * What is modelled: the output voltage, the line and load regulation (and so the ripple rejection), the loss of regulation when
 * the input falls to within the dropout of the output, the current limit, and the quiescent current. The dissipation is found by
 * `simulate.ts`, which estimates the junction temperature from it and shuts the part down above `shutdownTemperature`.
 * What is not: the foldback of the current limit with the input voltage, the temperature coefficient, the minimum load of an
 * adjustable one, the shutdown's recovery (it stays shut down until the circuit changes). The limits are the typical figures of
 * the data sheet.
 */

export interface RegulatorModel {
  /** The output voltage when regulating, in volts. */
  outputVoltage: number;
  /** How far the input has to be above the output for regulation, in volts. */
  dropout: number;
  /** The output resistance, in ohms, which is the load regulation. */
  outputResistance: number;
  /** The current the regulator itself takes, in amperes, at an input of 10 V. */
  quiescentCurrent: number;
  /** The change of the output for a change of the input, in volts a volt: the line regulation. */
  lineSensitivity: number;
  /** The input at which the output is the nominal, in volts, as the data sheet's test conditions have it. */
  referenceInput: number;
  /** The most current the output can give, in amperes. */
  currentLimit: number;
  /** Degrees Celsius for each watt from the junction to the air, with no heatsink. */
  thermalResistance: number;
  /** The junction temperature at which the output switches off, in degrees Celsius. */
  shutdownTemperature: number;
  /** An adjustable regulator's output is this far above its ADJ pin (`outputVoltage`), and it takes this current from the ADJ pin. */
  adjustCurrent?: number;
}

/** The temperature of the air round the part, in degrees Celsius. */
export const AMBIENT_TEMPERATURE = 25;

export const REGULATOR_MODELS: Readonly<Record<string, RegulatorModel>> = {
  '7805': {
    outputVoltage: 5,
    dropout: 2,
    outputResistance: 0.02,
    quiescentCurrent: 5e-3,
    lineSensitivity: 1.7e-4,
    referenceInput: 10,
    currentLimit: 2.2,
    thermalResistance: 65,
    shutdownTemperature: 150,
  },
  '7812': {
    outputVoltage: 12,
    dropout: 2,
    outputResistance: 0.04,
    quiescentCurrent: 5e-3,
    lineSensitivity: 2.6e-4,
    referenceInput: 19,
    currentLimit: 2.2,
    thermalResistance: 65,
    shutdownTemperature: 150,
  },
  // The 79xx: the output is below the common pin, and the input has to be at least the dropout below the output.
  '7905': {
    outputVoltage: -5,
    dropout: 2,
    outputResistance: 0.02,
    quiescentCurrent: 2e-3,
    lineSensitivity: 1.7e-4,
    referenceInput: -10,
    currentLimit: 2.2,
    thermalResistance: 65,
    shutdownTemperature: 150,
  },
  '7912': {
    outputVoltage: -12,
    dropout: 2,
    outputResistance: 0.04,
    quiescentCurrent: 2e-3,
    lineSensitivity: 2.6e-4,
    referenceInput: -19,
    currentLimit: 2.2,
    thermalResistance: 65,
    shutdownTemperature: 150,
  },
  // The LM317: 1.25 V between OUT and ADJ, 50 microamperes out of ADJ, 0.01 percent a volt of line regulation.
  LM317: {
    outputVoltage: 1.25,
    dropout: 2,
    outputResistance: 0.01,
    quiescentCurrent: 0,
    lineSensitivity: 1e-4,
    referenceInput: 6,
    currentLimit: 2.2,
    thermalResistance: 65,
    shutdownTemperature: 150,
    adjustCurrent: 50e-6,
  },
};

/** The drop of the clamp diode at the microamps that flow in it, by which its source is set beyond the dropout. */
const CLAMP_DROP = 0.49;

export interface RegulatorNodes {
  inp: string;
  com: string;
  out: string;
}

/** The elements of one regulator. `ref` is the name they are given. */
export function regulatorElements(
  ref: string,
  nodes: RegulatorNodes,
  model: RegulatorModel,
): Element[] {
  const b = new Builder(ref);
  const { n } = b;
  const add = b.add.bind(b);
  const diode = { saturationCurrent: 1e-14, emissionCoefficient: 1 };
  if (nodes.inp !== nodes.com && model.quiescentCurrent > 0) {
    add(
      'Rq',
      'resistor',
      { A: nodes.inp, B: nodes.com },
      { resistance: 10 / model.quiescentCurrent },
    );
  }
  if (model.adjustCurrent !== undefined && nodes.inp !== nodes.com) {
    // An adjustable regulator takes a small current out of its ADJ pin, from its input.
    add('Ia', 'dc_current', { A: nodes.inp, B: nodes.com }, { current: model.adjustCurrent });
  }
  // The reference is the nominal at the data sheet's input, and moves by the line sensitivity for each volt away from it.
  const line = model.lineSensitivity;
  add(
    'Vr',
    'dc_voltage',
    { P: n('a'), N: nodes.com },
    { voltage: model.outputVoltage - line * model.referenceInput },
  );
  add('El', 'vcvs', { P: n('ref'), N: n('a'), CP: nodes.inp, CN: nodes.com }, { gain: line });
  add('Rg', 'resistor', { A: n('ref'), B: n('cl') }, { resistance: 1e6 });
  if (model.outputVoltage >= 0) {
    add('Vh', 'dc_voltage', { P: nodes.inp, N: n('hi') }, { voltage: model.dropout + CLAMP_DROP });
    add('Dh', 'diode', { A: n('cl'), K: n('hi') }, diode);
    // Below ground the clamp node cannot go either: with no input there is no output, not a negative one.
    add('Vl', 'dc_voltage', { P: n('lo'), N: nodes.com }, { voltage: CLAMP_DROP });
    add('Dl', 'diode', { A: n('lo'), K: n('cl') }, diode);
  } else {
    // The same, mirrored about the common pin: the node cannot fall below the input plus the dropout, nor rise above ground.
    add('Vh', 'dc_voltage', { P: n('hi'), N: nodes.inp }, { voltage: model.dropout + CLAMP_DROP });
    add('Dh', 'diode', { A: n('hi'), K: n('cl') }, diode);
    add('Vl', 'dc_voltage', { P: nodes.com, N: n('lo') }, { voltage: CLAMP_DROP });
    add('Dl', 'diode', { A: n('cl'), K: n('lo') }, diode);
  }
  b.out.push(
    ...limitedOutput(
      ref,
      { control: n('cl'), out: nodes.out, reference: nodes.com, source: nodes.inp },
      model.outputResistance,
      model.currentLimit,
    ),
  );
  return b.out;
}

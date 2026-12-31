import type { Element } from '@eee/circuit-engine';

/**
 * The 78xx three-terminal regulator as a macro-model of the engine's own parts (docs/virtual-lab/02 section 5.4), in the
 * way of the op-amp (`opamp.ts`): a reference, a clamp, a buffer and an output resistance.
 *
 *   reference   a source of the output voltage above the COM pin, through 1 megohm into the clamp node
 *   dropout     a diode from the clamp node to IN less the dropout, so the node cannot rise above IN - dropout,
 *               and one to the COM pin, so that it cannot fall below it
 *   output      a unity buffer from the clamp node, then the output resistance
 *   supply      the quiescent current, as a resistance across IN and COM
 *
 * What is modelled: the output voltage, the loss of regulation when the input falls to within the dropout of it, the
 * output resistance (load regulation) and the quiescent current. What is not: line regulation, ripple rejection, the
 * current limit and thermal shutdown, and the temperature. The limits are the typical figures of the data sheet.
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
}

export const REGULATOR_MODELS: Readonly<Record<string, RegulatorModel>> = {
  '7805': { outputVoltage: 5, dropout: 2, outputResistance: 0.02, quiescentCurrent: 5e-3 },
  '7812': { outputVoltage: 12, dropout: 2, outputResistance: 0.04, quiescentCurrent: 5e-3 },
  // The 79xx: the output is below the common pin, and the input has to be at least the dropout below the output.
  '7905': { outputVoltage: -5, dropout: 2, outputResistance: 0.02, quiescentCurrent: 2e-3 },
  '7912': { outputVoltage: -12, dropout: 2, outputResistance: 0.04, quiescentCurrent: 2e-3 },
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
  const n = (s: string): string => `x:${ref}.${s}`;
  const out: Element[] = [];
  const add = (
    id: string,
    type: Element['type'],
    at: Record<string, string>,
    params: Element['params'],
  ): void => {
    out.push({ id: `${ref}.${id}`, type, nodes: at, params });
  };
  if (nodes.inp !== nodes.com) {
    add(
      'Rq',
      'resistor',
      { A: nodes.inp, B: nodes.com },
      { resistance: 10 / model.quiescentCurrent },
    );
  }
  add('Vr', 'dc_voltage', { P: n('ref'), N: nodes.com }, { voltage: model.outputVoltage });
  add('Rg', 'resistor', { A: n('ref'), B: n('cl') }, { resistance: 1e6 });
  if (model.outputVoltage >= 0) {
    add('Vh', 'dc_voltage', { P: nodes.inp, N: n('hi') }, { voltage: model.dropout + CLAMP_DROP });
    add(
      'Dh',
      'diode',
      { A: n('cl'), K: n('hi') },
      { saturationCurrent: 1e-14, emissionCoefficient: 1 },
    );
    // Below ground the clamp node cannot go either: with no input there is no output, not a negative one.
    add('Vl', 'dc_voltage', { P: n('lo'), N: nodes.com }, { voltage: CLAMP_DROP });
    add(
      'Dl',
      'diode',
      { A: n('lo'), K: n('cl') },
      { saturationCurrent: 1e-14, emissionCoefficient: 1 },
    );
  } else {
    // The same, mirrored about the common pin: the node cannot fall below the input plus the dropout, nor rise above ground.
    add('Vh', 'dc_voltage', { P: n('hi'), N: nodes.inp }, { voltage: model.dropout + CLAMP_DROP });
    add(
      'Dh',
      'diode',
      { A: n('hi'), K: n('cl') },
      { saturationCurrent: 1e-14, emissionCoefficient: 1 },
    );
    add('Vl', 'dc_voltage', { P: nodes.com, N: n('lo') }, { voltage: CLAMP_DROP });
    add(
      'Dl',
      'diode',
      { A: n('cl'), K: n('lo') },
      { saturationCurrent: 1e-14, emissionCoefficient: 1 },
    );
  }
  add('E1', 'vcvs', { P: n('o'), N: nodes.com, CP: n('cl'), CN: nodes.com }, { gain: 1 });
  add('Ro', 'resistor', { A: n('o'), B: nodes.out }, { resistance: model.outputResistance });
  return out;
}

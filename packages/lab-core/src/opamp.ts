import type { Element } from '@eee/circuit-engine';

/**
 * The op-amp as a macro-model of the engine's own parts (docs/virtual-lab/02 section 5.4). Nothing in it is a new kind of
 * element: a voltage-controlled source gives the open-loop gain, a resistor and a capacitor give the dominant pole, two
 * diodes against the supply pins give the limits of the swing, and a buffer with a resistance in series is the output.
 *
 *   level   mid-supply, as a source: V- + (V+ - V-) / 2
 *   gain    level + A0 (V(in+) - V(in-))
 *   pole    1 megohm into the clamp node, with a capacitor that puts the pole at GBW / A0 (the integrator of the model)
 *   clamp   diodes from that node to V+ less the swing margin, and to V- plus it
 *   output  a unity buffer, then the output resistance
 *
 * What is modelled: gain, input resistance, gain-bandwidth, output resistance, the swing to within a margin of the supply,
 * and a quiescent current. What is not: offset, bias current, slew rate, output current limit, common-mode range. The
 * datasheet figures that are modelled are shown on the part.
 */

export interface OpAmpModel {
  openLoopGain: number;
  /** Gain-bandwidth product, in hertz. */
  gainBandwidth: number;
  inputResistance: number;
  outputResistance: number;
  /** How far the output stays from each supply pin, in volts, at light load. */
  swingMargin: number;
  /** The supply current, as the resistance across the supply pins at which it flows. */
  quiescentCurrent: number;
}

export const OPAMP_MODELS: Readonly<Record<string, OpAmpModel>> = {
  LM741: {
    openLoopGain: 2e5,
    gainBandwidth: 1e6,
    inputResistance: 2e6,
    outputResistance: 75,
    swingMargin: 1.5,
    quiescentCurrent: 1.7e-3,
  },
  // The LM324 is four LM358-like amplifiers: 100 V/mV, 1.2 MHz, 0.7 mA for the package, a swing to 1.5 V below the supply.
  LM324: {
    openLoopGain: 1e5,
    gainBandwidth: 1.2e6,
    inputResistance: 1e6,
    outputResistance: 50,
    swingMargin: 1.5,
    quiescentCurrent: 0.7e-3,
  },
  LM358: {
    openLoopGain: 1e5,
    gainBandwidth: 1e6,
    inputResistance: 1e6,
    outputResistance: 50,
    swingMargin: 1.5,
    quiescentCurrent: 0.7e-3,
  },
};

/** The diode drop at the microamps that flow in the clamp, in volts, which the clamp sources are set beyond the margin by. */
const CLAMP_DROP = 0.55;

export interface OpAmpNodes {
  inp: string;
  inn: string;
  out: string;
  vp: string;
  vn: string;
}

/** The elements of one op-amp. `ref` is the name the elements are given, `supplyShared` leaves the quiescent current to the first unit of a dual. */
export function opampElements(
  ref: string,
  nodes: OpAmpNodes,
  model: OpAmpModel,
  options: { dynamic: boolean; supplyCurrent: boolean },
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
  add('Rin', 'resistor', { A: nodes.inp, B: nodes.inn }, { resistance: model.inputResistance });
  if (options.supplyCurrent) {
    // The supply current is the current in a resistance that is its share of the supply at the nominal voltage.
    add('Rq', 'resistor', { A: nodes.vp, B: nodes.vn }, { resistance: 9 / model.quiescentCurrent });
  }
  add('E1', 'vcvs', { P: n('lvl'), N: nodes.vn, CP: nodes.vp, CN: nodes.vn }, { gain: 0.5 });
  add(
    'E2',
    'vcvs',
    { P: n('g'), N: n('lvl'), CP: nodes.inp, CN: nodes.inn },
    { gain: model.openLoopGain },
  );
  add('Rg', 'resistor', { A: n('g'), B: n('cl') }, { resistance: 1e6 });
  if (options.dynamic) {
    add(
      'Cp',
      'capacitor',
      { A: n('cl'), B: n('lvl') },
      { capacitance: model.openLoopGain / (2 * Math.PI * model.gainBandwidth * 1e6) },
    );
  }
  const clamp = model.swingMargin + CLAMP_DROP;
  const diode = { saturationCurrent: 1e-14, emissionCoefficient: 1 };
  add('Vh', 'dc_voltage', { P: nodes.vp, N: n('hi') }, { voltage: clamp });
  add('Dh', 'diode', { A: n('cl'), K: n('hi') }, diode);
  add('Vl', 'dc_voltage', { P: n('lo'), N: nodes.vn }, { voltage: clamp });
  add('Dl', 'diode', { A: n('lo'), K: n('cl') }, diode);
  add('E3', 'vcvs', { P: n('o'), N: nodes.vn, CP: n('cl'), CN: nodes.vn }, { gain: 1 });
  add('Ro', 'resistor', { A: n('o'), B: nodes.out }, { resistance: model.outputResistance });
  return out;
}

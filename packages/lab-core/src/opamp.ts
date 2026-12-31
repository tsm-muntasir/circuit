import type { Element } from '@eee/circuit-engine';
import { Builder, clamp, limitedOutput } from './macro.ts';

/**
 * The op-amp as a macro-model of the engine's own parts (docs/virtual-lab/02 section 5.4, docs/ANALOG_LAB.md section 3). Nothing
 * in it is a new kind of element.
 *
 *   input      the differential resistance, an offset voltage in series with the non-inverting input, and the bias currents
 *   level      mid-supply, as a source: V- + (V+ - V-) / 2
 *   slew       the difference of the inputs is clamped to SR / (2 pi GBW) (after a gain, so that the knee is sharp), which is
 *              what the input pair of a real amplifier does: the current it can give the compensation capacitor is limited
 *   gain       level + A0 (the clamped difference)
 *   pole       1 megohm into the clamp node, with a capacitor that puts the pole at GBW / A0 (the integrator of the model)
 *   swing      diodes from that node to V+ less the swing margin, and to V- plus it
 *   output     a source behind the output resistance, whose current is clamped to the short-circuit current
 *
 * What is modelled: gain, input resistance, gain-bandwidth, input offset voltage, input bias and offset currents, slew rate,
 * output resistance, the swing to within a margin of the supply, the output current limit and a quiescent current. What is not:
 * common-mode range and rejection, supply rejection, noise, drift with temperature, the output's dependence on its load for
 * the swing (the margin is a constant). The figures are the typical ones of the data sheet.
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
  /** The input offset voltage, in volts: what the inputs must differ by for the output to be at mid-supply. */
  inputOffset: number;
  /** The mean of the two input bias currents, in amperes: into the pins for an NPN input stage, out of them (negative) for a PNP one. */
  biasCurrent: number;
  /** The difference of the two bias currents, in amperes. */
  offsetCurrent: number;
  /** The most the output can change in a second, in volts. */
  slewRate: number;
  /** The most current the output can give or take, in amperes. */
  outputCurrentLimit: number;
}

export const OPAMP_MODELS: Readonly<Record<string, OpAmpModel>> = {
  LM741: {
    openLoopGain: 2e5,
    gainBandwidth: 1e6,
    inputResistance: 2e6,
    outputResistance: 75,
    swingMargin: 1.5,
    quiescentCurrent: 1.7e-3,
    inputOffset: 1e-3,
    biasCurrent: 80e-9,
    offsetCurrent: 20e-9,
    slewRate: 0.5e6,
    outputCurrentLimit: 25e-3,
  },
  // The LM324 is four LM358-like amplifiers: 100 V/mV, 1.2 MHz, 0.7 mA for the package, a swing to 1.5 V below the supply.
  LM324: {
    openLoopGain: 1e5,
    gainBandwidth: 1.2e6,
    inputResistance: 1e6,
    outputResistance: 50,
    swingMargin: 1.5,
    quiescentCurrent: 0.7e-3,
    inputOffset: 2e-3,
    biasCurrent: -45e-9,
    offsetCurrent: 5e-9,
    slewRate: 0.3e6,
    outputCurrentLimit: 40e-3,
  },
  LM358: {
    openLoopGain: 1e5,
    gainBandwidth: 1e6,
    inputResistance: 1e6,
    outputResistance: 50,
    swingMargin: 1.5,
    quiescentCurrent: 0.7e-3,
    inputOffset: 2e-3,
    biasCurrent: -45e-9,
    offsetCurrent: 5e-9,
    slewRate: 0.3e6,
    outputCurrentLimit: 40e-3,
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
  options: {
    dynamic: boolean;
    supplyCurrent: boolean;
    /** Whether each input has anything joined to it. A bias current into a pin that is open would run it up to a rail. */
    connected?: { inp: boolean; inn: boolean; out: boolean };
  },
): Element[] {
  const b = new Builder(ref);
  const { n, add } = { n: b.n, add: b.add.bind(b) };
  const connected = options.connected ?? { inp: true, inn: true, out: true };
  add('Rin', 'resistor', { A: nodes.inp, B: nodes.inn }, { resistance: model.inputResistance });
  if (options.supplyCurrent) {
    // The supply current is the current in a resistance that is its share of the supply at the nominal voltage.
    add('Rq', 'resistor', { A: nodes.vp, B: nodes.vn }, { resistance: 9 / model.quiescentCurrent });
  }
  // The bias currents: each input takes (or gives) its own, from the negative supply pin.
  for (const [pin, name, current] of [
    [nodes.inp, 'Ibp', model.biasCurrent + model.offsetCurrent / 2],
    [nodes.inn, 'Ibn', model.biasCurrent - model.offsetCurrent / 2],
  ] as const) {
    const wired = name === 'Ibp' ? connected.inp : connected.inn;
    if (!wired || current === 0) continue;
    add(name, 'dc_current', current > 0 ? { A: pin, B: nodes.vn } : { A: nodes.vn, B: pin }, {
      current: Math.abs(current),
    });
  }
  // The offset: the amplifier sees the non-inverting input higher by `inputOffset`.
  let plus = nodes.inp;
  if (model.inputOffset !== 0 && connected.inp) {
    plus = n('pi');
    add('Vos', 'dc_voltage', { P: plus, N: nodes.inp }, { voltage: model.inputOffset });
  }
  add('E1', 'vcvs', { P: n('lvl'), N: nodes.vn, CP: nodes.vp, CN: nodes.vn }, { gain: 0.5 });
  let controlP = plus;
  let controlN = nodes.inn;
  let stage = model.openLoopGain;
  if (options.dynamic && model.slewRate > 0) {
    // The most the input pair can be driven by before the output stops following: SR / (2 pi GBW).
    const limit = model.slewRate / (2 * Math.PI * model.gainBandwidth);
    const gain = 6 / limit;
    const held = clamp(b, 's', { cp: plus, cn: nodes.inn }, n('lvl'), gain);
    controlP = held;
    controlN = n('lvl');
    stage = model.openLoopGain / gain;
  }
  add('E2', 'vcvs', { P: n('g'), N: n('lvl'), CP: controlP, CN: controlN }, { gain: stage });
  add('Rg', 'resistor', { A: n('g'), B: n('cl') }, { resistance: 1e6 });
  if (options.dynamic) {
    add(
      'Cp',
      'capacitor',
      { A: n('cl'), B: n('lvl') },
      { capacitance: model.openLoopGain / (2 * Math.PI * model.gainBandwidth * 1e6) },
    );
  }
  const margin = model.swingMargin + CLAMP_DROP;
  const diode = { saturationCurrent: 1e-14, emissionCoefficient: 1 };
  add('Vh', 'dc_voltage', { P: nodes.vp, N: n('hi') }, { voltage: margin });
  add('Dh', 'diode', { A: n('cl'), K: n('hi') }, diode);
  add('Vl', 'dc_voltage', { P: n('lo'), N: nodes.vn }, { voltage: margin });
  add('Dl', 'diode', { A: n('lo'), K: n('cl') }, diode);
  if (connected.out) {
    b.out.push(
      ...limitedOutput(
        ref,
        { control: n('cl'), out: nodes.out, reference: nodes.vn },
        model.outputResistance,
        model.outputCurrentLimit,
      ),
    );
  } else {
    // An output with nothing joined to it has no current to limit: the plain buffer and its resistance.
    add('E3', 'vcvs', { P: n('o'), N: nodes.vn, CP: n('cl'), CN: nodes.vn }, { gain: 1 });
    add('Ro', 'resistor', { A: n('o'), B: nodes.out }, { resistance: model.outputResistance });
  }
  return b.out;
}

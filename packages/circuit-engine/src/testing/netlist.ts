import { GROUND_NODE } from '../compile/circuit.ts';
import type { Circuit, Element } from '../compile/circuit.ts';
import { naturalCompare } from '../compile/naturalCompare.ts';
import type { ElementType } from '../model/elements.ts';

/** Test helpers: write a netlist directly, without drawing it. Node "0" is ground. */

export function circuit(...elements: Element[]): Circuit {
  const nodes = new Set<string>([GROUND_NODE]);
  for (const element of elements) for (const node of Object.values(element.nodes)) nodes.add(node);
  const sorted = [...nodes].filter((n) => n !== GROUND_NODE).sort(naturalCompare);
  const sourceMap = Object.fromEntries(elements.map((e) => [e.id, e.id]));
  return {
    id: 'test',
    ground: GROUND_NODE,
    nodes: [GROUND_NODE, ...sorted],
    elements: [...elements],
    ports: [],
    sourceMap,
    nodeLabels: {},
  };
}

function element(
  id: string,
  type: ElementType,
  nodes: Record<string, string>,
  params: Record<string, number | boolean | string> = {},
  controller?: string,
): Element {
  const e: Element = { id, type, nodes, params };
  if (controller !== undefined) e.control = { kind: 'current', elementId: controller };
  return e;
}

export const R = (id: string, a: string, b: string, ohms: number): Element =>
  element(id, 'resistor', { A: a, B: b }, { resistance: ohms });
export const C = (id: string, a: string, b: string, farads: number): Element =>
  element(id, 'capacitor', { A: a, B: b }, { capacitance: farads });
export const L = (id: string, a: string, b: string, henries: number): Element =>
  element(id, 'inductor', { A: a, B: b }, { inductance: henries });
/** Voltage source: V(p) - V(n) = volts. */
export const V = (id: string, p: string, n: string, volts: number): Element =>
  element(id, 'dc_voltage', { P: p, N: n }, { voltage: volts });
/** Current source driving `amps` from node a, through the source, into node b. */
export const I = (id: string, a: string, b: string, amps: number): Element =>
  element(id, 'dc_current', { A: a, B: b }, { current: amps });
export const E = (
  id: string,
  p: string,
  n: string,
  cp: string,
  cn: string,
  gain: number,
): Element => element(id, 'vcvs', { P: p, N: n, CP: cp, CN: cn }, { gain });
export const G = (id: string, p: string, n: string, cp: string, cn: string, gm: number): Element =>
  element(id, 'vccs', { P: p, N: n, CP: cp, CN: cn }, { transconductance: gm });
export const H = (id: string, p: string, n: string, controller: string, ohms: number): Element =>
  element(id, 'ccvs', { P: p, N: n }, { transresistance: ohms }, controller);
export const F = (id: string, a: string, b: string, controller: string, gain: number): Element =>
  element(id, 'cccs', { A: a, B: b }, { gain }, controller);
export const OPAMP = (id: string, inp: string, inn: string, out: string): Element =>
  element(id, 'opamp_ideal', { INP: inp, INN: inn, OUT: out });
export const AMP = (id: string, input: string, out: string, gain: number): Element =>
  element(id, 'amplifier_ideal', { IN: input, OUT: out }, { gain });
export const D = (id: string, a: string, k: string): Element =>
  element(id, 'diode', { A: a, K: k }, { saturationCurrent: 1e-14, emissionCoefficient: 1 });

export const DZ = (id: string, a: string, k: string, breakdownVoltage = 5.1): Element =>
  element(
    id,
    'zener',
    { A: a, K: k },
    { breakdownVoltage, saturationCurrent: 1e-14, emissionCoefficient: 1 },
  );
export const LEDEL = (
  id: string,
  a: string,
  k: string,
  saturationCurrent = 1e-18,
  emissionCoefficient = 2,
): Element =>
  element(id, 'led', { A: a, K: k }, { color: 'red', saturationCurrent, emissionCoefficient });
export const BJT = (
  id: string,
  type: 'bjt_npn' | 'bjt_pnp',
  c: string,
  b: string,
  e: string,
  params: Record<string, number> = {},
): Element =>
  element(
    id,
    type,
    { C: c, B: b, E: e },
    { saturationCurrent: 1e-14, betaForward: 100, betaReverse: 1, ...params },
  );
export const MOS = (
  id: string,
  type: 'mosfet_n' | 'mosfet_p',
  d: string,
  g: string,
  s: string,
  params: Record<string, number> = {},
): Element =>
  element(
    id,
    type,
    { D: d, G: g, S: s },
    { thresholdVoltage: 1, transconductanceParameter: 2e-3, channelLengthModulation: 0, ...params },
  );

/** AC voltage source: peak `amplitude` volts at `frequency` Hz and `phaseDeg` degrees, plus an optional DC offset. */
export const VAC = (
  id: string,
  p: string,
  n: string,
  amplitude: number,
  frequency: number,
  phaseDeg = 0,
  dcOffset = 0,
): Element =>
  element(id, 'ac_voltage', { P: p, N: n }, { amplitude, frequency, phase: phaseDeg, dcOffset });
/** Voltage source with a waveform other than a sine: `shape`, peak `amplitude`, `frequency`, and optionally phase, DC offset and duty (percent). */
export const VWAVE = (
  id: string,
  p: string,
  n: string,
  shape: string,
  amplitude: number,
  frequency: number,
  options: { phaseDeg?: number; dcOffset?: number; duty?: number } = {},
): Element =>
  element(
    id,
    'ac_voltage',
    { P: p, N: n },
    {
      amplitude,
      frequency,
      phase: options.phaseDeg ?? 0,
      dcOffset: options.dcOffset ?? 0,
      shape,
      duty: options.duty ?? 50,
    },
  );
/** AC current source, driving current from node a through the source into node b. */
export const IAC = (
  id: string,
  a: string,
  b: string,
  amplitude: number,
  frequency: number,
  phaseDeg = 0,
  dcOffset = 0,
): Element =>
  element(id, 'ac_current', { A: a, B: b }, { amplitude, frequency, phase: phaseDeg, dcOffset });
/** Capacitor with an initial voltage V(a) - V(b). */
export const CI = (
  id: string,
  a: string,
  b: string,
  farads: number,
  initialVoltage: number,
): Element => element(id, 'capacitor', { A: a, B: b }, { capacitance: farads, initialVoltage });
/** Inductor with an initial current into terminal a. */
export const LI = (
  id: string,
  a: string,
  b: string,
  henries: number,
  initialCurrent: number,
): Element => element(id, 'inductor', { A: a, B: b }, { inductance: henries, initialCurrent });
/** Coupled inductors: winding 1 between a1 and b1, winding 2 between a2 and b2. */
export const K = (
  id: string,
  a1: string,
  b1: string,
  a2: string,
  b2: string,
  l1: number,
  l2: number,
  coupling: number,
): Element =>
  element(
    id,
    'coupled_inductors',
    { A1: a1, B1: b1, A2: a2, B2: b2 },
    { inductance1: l1, inductance2: l2, coupling },
  );
/** Ideal transformer with turns ratio N1:N2. */
export const XFMR = (
  id: string,
  p1: string,
  p2: string,
  s1: string,
  s2: string,
  turnsRatio: number,
): Element => element(id, 'transformer_ideal', { P1: p1, P2: p2, S1: s1, S2: s2 }, { turnsRatio });

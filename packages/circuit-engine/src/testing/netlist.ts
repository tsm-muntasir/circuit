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

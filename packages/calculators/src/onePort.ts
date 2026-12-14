import { GROUND_NODE, solveAC } from '@eee/circuit-engine';
import type { Circuit, Complex, Element } from '@eee/circuit-engine';

/**
 * Cross-checks use the circuit engine: build the circuit the user described, solve it, and compare
 * with the formula. These helpers build the small circuits.
 */

export const PORT = 'p';

export function resistor(id: string, a: string, b: string, ohms: number): Element {
  return { id, type: 'resistor', nodes: { A: a, B: b }, params: { resistance: ohms } };
}
export function capacitor(id: string, a: string, b: string, farads: number): Element {
  return { id, type: 'capacitor', nodes: { A: a, B: b }, params: { capacitance: farads } };
}
export function inductor(id: string, a: string, b: string, henries: number): Element {
  return { id, type: 'inductor', nodes: { A: a, B: b }, params: { inductance: henries } };
}
/** AC voltage source with a peak amplitude, in volts, at the given frequency and phase in degrees. */
export function voltageSource(
  id: string,
  p: string,
  n: string,
  peak: number,
  frequencyHz: number,
  phaseDeg = 0,
): Element {
  return {
    id,
    type: 'ac_voltage',
    nodes: { P: p, N: n },
    params: { amplitude: peak, frequency: frequencyHz, phase: phaseDeg, dcOffset: 0 },
  };
}
function currentSource(
  id: string,
  a: string,
  b: string,
  peak: number,
  frequencyHz: number,
): Element {
  return {
    id,
    type: 'ac_current',
    nodes: { A: a, B: b },
    params: { amplitude: peak, frequency: frequencyHz, phase: 0, dcOffset: 0 },
  };
}

export function circuitOf(elements: readonly Element[]): Circuit {
  const nodes = new Set<string>();
  for (const element of elements) for (const node of Object.values(element.nodes)) nodes.add(node);
  nodes.delete(GROUND_NODE);
  return {
    id: 'calculator',
    ground: GROUND_NODE,
    nodes: [GROUND_NODE, ...[...nodes].sort()],
    elements: [...elements],
    ports: [],
    sourceMap: Object.fromEntries(elements.map((e) => [e.id, e.id])),
    nodeLabels: {},
  };
}

/**
 * Impedance of a one-port, measured the way a bench instrument does: drive 1 A into node `p` and read the
 * voltage. `branches` connect to node `p` and to ground. Returns `undefined` when the circuit cannot be
 * solved (for example an undamped parallel LC at resonance).
 */
export function onePortImpedance(
  branches: readonly Element[],
  frequencyHz: number,
): Complex | undefined {
  const circuit = circuitOf([
    ...branches,
    currentSource('Iprobe', GROUND_NODE, PORT, 1, frequencyHz),
  ]);
  const result = solveAC(circuit, { frequencyHz });
  if (result.status !== 'ok' || !result.verification.verified) return undefined;
  return result.nodeVoltages[PORT];
}

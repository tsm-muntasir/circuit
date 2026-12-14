import type { Circuit, Element, ElementId, NodeId } from '../compile/circuit.ts';

/**
 * Pure transformations of a circuit, used by the theorem solvers to build the networks they
 * analyse: sources switched off, a load removed, a test source added.
 */

/** Independent sources, which a theorem may switch off. Dependent sources are never switched off. */
export function isIndependentSource(element: Element): boolean {
  return (
    element.type === 'dc_voltage' ||
    element.type === 'dc_current' ||
    element.type === 'ac_voltage' ||
    element.type === 'ac_current'
  );
}

/** A copy of the element with its DC value set to zero: a short circuit for a voltage source, an open circuit for a current source. */
function zeroed(element: Element): Element {
  switch (element.type) {
    case 'dc_voltage':
      return { ...element, params: { ...element.params, voltage: 0 } };
    case 'dc_current':
      return { ...element, params: { ...element.params, current: 0 } };
    case 'ac_voltage':
    case 'ac_current':
      return { ...element, params: { ...element.params, dcOffset: 0 } };
    default:
      return element;
  }
}

/**
 * Switch off independent sources. Voltage sources become 0 V (a short circuit) and current
 * sources become 0 A (an open circuit). They stay in the circuit, so their currents can still
 * be measured and controlled sources that refer to them keep working. `keep` lists sources to leave on.
 */
export function deactivateSources(
  circuit: Circuit,
  keep: ReadonlySet<ElementId> = new Set(),
): Circuit {
  return {
    ...circuit,
    elements: circuit.elements.map((e) =>
      isIndependentSource(e) && !keep.has(e.id) ? zeroed(e) : e,
    ),
  };
}

export function withoutElement(circuit: Circuit, id: ElementId): Circuit {
  return { ...circuit, elements: circuit.elements.filter((e) => e.id !== id) };
}

export function withElements(circuit: Circuit, ...added: Element[]): Circuit {
  const nodes = new Set<NodeId>(circuit.nodes);
  for (const element of added) for (const node of Object.values(element.nodes)) nodes.add(node);
  return {
    ...circuit,
    nodes: [...circuit.nodes, ...[...nodes].filter((n) => !circuit.nodes.includes(n))],
    elements: [...circuit.elements, ...added],
  };
}

/** Value of an independent source at DC, in volts or amperes. */
export function sourceValue(element: Element): number {
  switch (element.type) {
    case 'dc_voltage':
      return element.params['voltage'] as number;
    case 'dc_current':
      return element.params['current'] as number;
    case 'ac_voltage':
    case 'ac_current':
      return (element.params['dcOffset'] as number | undefined) ?? 0;
    default:
      return 0;
  }
}

/** Small element constructors for the circuits the solvers build internally. */
export function makeResistor(id: ElementId, a: NodeId, b: NodeId, ohms: number): Element {
  return { id, type: 'resistor', nodes: { A: a, B: b }, params: { resistance: ohms } };
}

/** Voltage source with `V(p) - V(n) = volts`. */
export function makeVoltageSource(id: ElementId, p: NodeId, n: NodeId, volts: number): Element {
  return { id, type: 'dc_voltage', nodes: { P: p, N: n }, params: { voltage: volts } };
}

/** Current source driving `amps` from node a, through the source, into node b. */
export function makeCurrentSource(id: ElementId, a: NodeId, b: NodeId, amps: number): Element {
  return { id, type: 'dc_current', nodes: { A: a, B: b }, params: { current: amps } };
}

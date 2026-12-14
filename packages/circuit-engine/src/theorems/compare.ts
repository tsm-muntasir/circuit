import type { DCSolved } from '../analysis/types.ts';
import type { Circuit, ElementId, NodeId } from '../compile/circuit.ts';
import { NOISE_FLOOR } from '../verify/report.ts';

/**
 * Largest relative difference between two solutions of circuits that should behave alike.
 * Compares the named nodes and the named elements (the others may differ, because the
 * transformation changed or removed them). Voltages are measured against the largest voltage
 * and currents against the largest current, so near-zero values do not blow up the ratio.
 */
export function worstDifference(
  a: DCSolved,
  b: DCSolved,
  nodes: readonly NodeId[],
  elements: readonly ElementId[],
): { voltage: number; current: number } {
  const voltageScale = Math.max(
    NOISE_FLOOR,
    ...nodes.map((n) => Math.abs(a.nodeVoltages[n]!)),
    ...nodes.map((n) => Math.abs(b.nodeVoltages[n]!)),
  );
  const currentScale = Math.max(
    NOISE_FLOOR,
    ...elements.map((e) => Math.abs(a.elements[e]!.current)),
    ...elements.map((e) => Math.abs(b.elements[e]!.current)),
  );
  const voltage = Math.max(
    0,
    ...nodes.map((n) => Math.abs(a.nodeVoltages[n]! - b.nodeVoltages[n]!) / voltageScale),
  );
  const current = Math.max(
    0,
    ...elements.map(
      (e) => Math.abs(a.elements[e]!.current - b.elements[e]!.current) / currentScale,
    ),
  );
  return { voltage, current };
}

/** A node name that is not used in the circuit. */
export function freshNode(circuit: Circuit, prefix: string): NodeId {
  for (let k = 1; ; k += 1) {
    const name = `${prefix}${k}`;
    if (!circuit.nodes.includes(name)) return name;
  }
}

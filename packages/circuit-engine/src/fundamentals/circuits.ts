import type { Circuit, Element } from '../compile/circuit.ts';
import { makeCurrentSource, makeResistor, makeVoltageSource } from '../analysis/circuitOps.ts';

export function circuitOf(...elements: Element[]): Circuit {
  const nodes = new Set<string>(['0']);
  for (const element of elements) for (const node of Object.values(element.nodes)) nodes.add(node);
  return {
    id: 'generated',
    ground: '0',
    nodes: ['0', ...[...nodes].filter((n) => n !== '0')],
    elements,
    ports: [],
    sourceMap: {},
    nodeLabels: {},
  };
}

/** A voltage source feeding resistors R1..Rn in series, returning to ground. */
export function seriesCircuit(volts: number, resistances: readonly number[]): Circuit {
  const n = resistances.length;
  const node = (k: number): string => (k === 0 ? 'top' : k === n ? '0' : `m${k}`);
  return circuitOf(
    makeVoltageSource('Vs', 'top', '0', volts),
    ...resistances.map((r, k) => makeResistor(`R${k + 1}`, node(k), node(k + 1), r)),
  );
}

/** A current source feeding resistors R1..Rn in parallel, all from one node to ground. */
export function parallelCircuit(amps: number, resistances: readonly number[]): Circuit {
  return circuitOf(
    makeCurrentSource('Is', '0', 'top', amps),
    ...resistances.map((r, k) => makeResistor(`R${k + 1}`, 'top', '0', r)),
  );
}

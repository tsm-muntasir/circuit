import { GROUND_NODE } from '../compile/circuit.ts';
import type { Circuit, Element, NodeId } from '../compile/circuit.ts';
import { DisjointSets } from '../compile/dsu.ts';
import { createDiagnostic } from '../diagnostics/diagnostics.ts';
import type { Diagnostic } from '../diagnostics/diagnostics.ts';
import { COMPONENT_DEFS } from '../model/elements.ts';
import { DC_SUPPORTED_TYPES } from '../mna/assemble.ts';

type Pair = readonly [NodeId, NodeId];

function node(element: Element, terminal: string): NodeId {
  return element.nodes[terminal]!;
}

/** Elements that tie two node voltages together with a fixed relation (a "voltage constraint"). */
function voltageConstraints(element: Element): Pair[] {
  switch (element.type) {
    case 'dc_voltage':
    case 'ac_voltage':
    case 'vcvs':
    case 'ccvs':
      return [[node(element, 'P'), node(element, 'N')]];
    case 'inductor':
    case 'short':
      return [[node(element, 'A'), node(element, 'B')]];
    case 'switch':
      return element.params['closed'] === true ? [[node(element, 'A'), node(element, 'B')]] : [];
    case 'coupled_inductors':
      return [
        [node(element, 'A1'), node(element, 'B1')],
        [node(element, 'A2'), node(element, 'B2')],
      ];
    case 'amplifier_ideal':
      return [[node(element, 'OUT'), GROUND_NODE]];
    case 'opamp_ideal':
      return [[node(element, 'INP'), node(element, 'INN')]];
    default:
      return [];
  }
}

/** Connections that fix a node's DC voltage relative to its neighbour: constraints plus resistors. */
function potentialEdges(element: Element): Pair[] {
  if (element.type === 'resistor') return [[node(element, 'A'), node(element, 'B')]];
  return voltageConstraints(element);
}

/** Every physical connection, including ones that carry no DC current (capacitors, current sources, open switches). */
function physicalEdges(element: Element): Pair[] {
  switch (element.type) {
    case 'capacitor':
    case 'dc_current':
    case 'ac_current':
    case 'switch':
      return [[node(element, 'A'), node(element, 'B')]];
    case 'vccs':
      return [[node(element, 'P'), node(element, 'N')]];
    case 'cccs':
      return [[node(element, 'A'), node(element, 'B')]];
    default:
      return potentialEdges(element);
  }
}

const INDEPENDENT_CURRENT: ReadonlySet<string> = new Set(['dc_current', 'ac_current']);
const DEPENDENT_CURRENT: ReadonlySet<string> = new Set(['vccs', 'cccs']);

function currentSourceEnds(element: Element): Pair | undefined {
  if (INDEPENDENT_CURRENT.has(element.type) || element.type === 'cccs') {
    return [node(element, 'A'), node(element, 'B')];
  }
  if (element.type === 'vccs') return [node(element, 'P'), node(element, 'N')];
  return undefined;
}

function buildSets(circuit: Circuit, edges: (e: Element) => Pair[]): DisjointSets {
  const sets = new DisjointSets();
  for (const n of circuit.nodes) sets.add(n);
  for (const element of circuit.elements) {
    for (const [a, b] of edges(element)) {
      sets.add(a);
      sets.add(b);
      sets.union(a, b);
    }
  }
  return sets;
}

/**
 * Structural checks for a DC solve. They run before any matrix is built, so a problem is
 * reported by its cause (a loop of voltage sources, a node with no path to ground) and not as
 * "the matrix is singular" (docs/03 section 6).
 *
 * Returns errors only. An empty list means the structure looks solvable. The numeric solver
 * still reports any singularity that structure cannot predict.
 */
export function checkDcStructure(circuit: Circuit): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];

  // Unsupported parts first: nothing else is meaningful if a part cannot be modelled.
  for (const element of circuit.elements) {
    if (!DC_SUPPORTED_TYPES.has(element.type)) {
      const release = COMPONENT_DEFS[element.type].release;
      diagnostics.push(
        createDiagnostic(
          'E_UNSUPPORTED_ELEMENT',
          `${element.id} (${COMPONENT_DEFS[element.type].label}) cannot be solved in a DC analysis yet. Support is planned for release ${release}.`,
          { elementIds: [element.id] },
        ),
      );
    }
  }
  if (diagnostics.length > 0) return diagnostics;

  // Floating networks and nodes with no DC path to ground.
  const physical = buildSets(circuit, physicalEdges);
  const potential = buildSets(circuit, potentialEdges);

  const groupBy = (sets: DisjointSets, pick: (n: NodeId) => boolean): Map<string, NodeId[]> => {
    const groups = new Map<string, NodeId[]>();
    for (const n of circuit.nodes) {
      if (!pick(n)) continue;
      const root = sets.find(n);
      groups.set(root, [...(groups.get(root) ?? []), n]);
    }
    return groups;
  };
  const touching = (nodes: readonly NodeId[]): string[] =>
    circuit.elements
      .filter((e) => Object.values(e.nodes).some((n) => nodes.includes(n)))
      .map((e) => e.id);

  const floating = groupBy(
    physical,
    (n) => n !== GROUND_NODE && !physical.connected(n, GROUND_NODE),
  );
  for (const nodes of floating.values()) {
    diagnostics.push(
      createDiagnostic(
        'E_FLOATING_NETWORK',
        `Nodes ${nodes.join(', ')} are not connected to ground, so their voltages are undefined.`,
        {
          nodeIds: nodes,
          elementIds: touching(nodes),
          suggestion: 'Connect this part of the circuit to the ground symbol.',
        },
      ),
    );
  }
  if (diagnostics.length > 0) return diagnostics;

  const islands = groupBy(
    potential,
    (n) => n !== GROUND_NODE && !potential.connected(n, GROUND_NODE),
  );
  for (const nodes of islands.values()) {
    const inside = new Set(nodes);
    let injected: string[] = [];
    let dependent = false;
    for (const element of circuit.elements) {
      const ends = currentSourceEnds(element);
      if (ends === undefined) continue;
      const crossing = inside.has(ends[0]) !== inside.has(ends[1]);
      if (!crossing) continue;
      if (INDEPENDENT_CURRENT.has(element.type)) injected = [...injected, element.id];
      else if (DEPENDENT_CURRENT.has(element.type)) dependent = true;
    }
    if (injected.length > 0) {
      diagnostics.push(
        createDiagnostic(
          'E_ISOURCE_CUTSET',
          `${injected.join(', ')} forces current into nodes ${nodes.join(', ')}, which have no other DC path to ground. KCL cannot be satisfied.`,
          {
            nodeIds: nodes,
            elementIds: injected,
            suggestion:
              'Add a resistor from these nodes to ground, or remove the series capacitor.',
          },
        ),
      );
    } else if (!dependent) {
      diagnostics.push(
        createDiagnostic(
          'E_NO_DC_PATH',
          `Nodes ${nodes.join(', ')} connect to ground only through capacitors or open switches, so their DC voltage is undefined.`,
          {
            nodeIds: nodes,
            elementIds: touching(nodes),
            suggestion: 'Add a DC path to ground, for example a large resistor.',
          },
        ),
      );
    }
  }
  if (diagnostics.length > 0) return diagnostics;

  // Loops of voltage constraints.
  const loops = new DisjointSets();
  for (const n of circuit.nodes) loops.add(n);
  const membersByRoot = new Map<string, Set<string>>();
  const flagged = new Set<string>();
  for (const element of circuit.elements) {
    for (const [a, b] of voltageConstraints(element)) {
      loops.add(a);
      loops.add(b);
      const rootA = loops.find(a);
      const rootB = loops.find(b);
      const members = new Set([
        ...(membersByRoot.get(rootA) ?? []),
        ...(membersByRoot.get(rootB) ?? []),
        element.id,
      ]);
      if (rootA === rootB) flagged.add(rootA);
      else loops.union(a, b);
      membersByRoot.set(loops.find(a), members);
    }
  }
  const finalRoots = new Set([...flagged].map((root) => loops.find(root)));
  for (const root of finalRoots) {
    const ids = [...(membersByRoot.get(root) ?? [])];
    diagnostics.push(
      createDiagnostic(
        'E_VSOURCE_LOOP',
        `${ids.join(', ')} form a loop of voltage sources (or parts that fix a voltage). Their voltages cannot all be satisfied, or their currents are not determined.`,
        {
          elementIds: ids,
          suggestion: 'Add a series resistance to one of the sources.',
        },
      ),
    );
  }
  return diagnostics;
}

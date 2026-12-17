import { GROUND_NODE } from '../compile/circuit.ts';
import type { Circuit, Element, NodeId } from '../compile/circuit.ts';
import { DisjointSets } from '../compile/dsu.ts';
import { createDiagnostic } from '../diagnostics/diagnostics.ts';
import type { Diagnostic } from '../diagnostics/diagnostics.ts';
import { COMPONENT_DEFS } from '../model/elements.ts';
import { isSinusoidal } from '../model/waveform.ts';
import { LINEAR_SUPPORTED_TYPES } from '../mna/linear.ts';

type Pair = readonly [NodeId, NodeId];

const at = (element: Element, terminal: string): NodeId => element.nodes[terminal]!;

/** Parts that force a fixed relation between two node voltages, whatever the frequency. */
function voltageConstraints(element: Element): Pair[] {
  switch (element.type) {
    case 'dc_voltage':
    case 'ac_voltage':
    case 'vcvs':
    case 'ccvs':
      return [[at(element, 'P'), at(element, 'N')]];
    case 'short':
      return [[at(element, 'A'), at(element, 'B')]];
    case 'switch':
      return element.params['closed'] === true ? [[at(element, 'A'), at(element, 'B')]] : [];
    case 'amplifier_ideal':
      return [[at(element, 'OUT'), GROUND_NODE]];
    case 'opamp_ideal':
      return [[at(element, 'INP'), at(element, 'INN')]];
    default:
      return [];
  }
}

/**
 * Connections that tie a node's voltage to its neighbour: constraints, impedances, and the two
 * windings of a transformer or coupled pair, each on its own. The windings are not tied to each
 * other, because the coupling fixes a voltage difference on one side, not a potential.
 */
function potentialEdges(element: Element): Pair[] {
  switch (element.type) {
    case 'resistor':
    case 'capacitor':
    case 'inductor':
      return [[at(element, 'A'), at(element, 'B')]];
    case 'coupled_inductors':
      return [
        [at(element, 'A1'), at(element, 'B1')],
        [at(element, 'A2'), at(element, 'B2')],
      ];
    case 'transformer_ideal':
      return [
        [at(element, 'P1'), at(element, 'P2')],
        [at(element, 'S1'), at(element, 'S2')],
      ];
    default:
      return voltageConstraints(element);
  }
}

function physicalEdges(element: Element): Pair[] {
  switch (element.type) {
    case 'dc_current':
    case 'ac_current':
    case 'cccs':
      return [[at(element, 'A'), at(element, 'B')]];
    case 'vccs':
      return [[at(element, 'P'), at(element, 'N')]];
    case 'switch':
      return [[at(element, 'A'), at(element, 'B')]];
    default:
      return potentialEdges(element);
  }
}

function currentSourceEnds(element: Element): Pair | undefined {
  switch (element.type) {
    case 'dc_current':
    case 'ac_current':
    case 'cccs':
      return [at(element, 'A'), at(element, 'B')];
    case 'vccs':
      return [at(element, 'P'), at(element, 'N')];
    default:
      return undefined;
  }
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
 * Structural checks before an AC or transient solve, reported by cause. Errors only.
 * An empty list means the structure looks solvable; the numeric solve still reports any
 * singularity that structure cannot predict.
 *
 * Unlike DC, a capacitor is a connection here, so there is no "no DC path" error. A transformer
 * or coupled pair does not connect its two sides, so a secondary side with no ground reference is
 * reported as a floating network.
 */
export function checkAcStructure(circuit: Circuit): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];

  for (const element of circuit.elements) {
    if (!LINEAR_SUPPORTED_TYPES.has(element.type)) {
      const release = COMPONENT_DEFS[element.type].release;
      diagnostics.push(
        createDiagnostic(
          'E_UNSUPPORTED_ELEMENT',
          `${element.id} (${COMPONENT_DEFS[element.type].label}) cannot be solved in an AC or transient analysis yet. Support is planned for release ${release}.`,
          { elementIds: [element.id] },
        ),
      );
    }
  }
  if (diagnostics.length > 0) return diagnostics;

  const touching = (nodes: readonly NodeId[]): string[] =>
    circuit.elements
      .filter((e) => Object.values(e.nodes).some((n) => nodes.includes(n)))
      .map((e) => e.id);
  const groupsOf = (sets: DisjointSets): NodeId[][] => {
    const groups = new Map<string, NodeId[]>();
    for (const n of circuit.nodes) {
      if (n === GROUND_NODE || sets.connected(n, GROUND_NODE)) continue;
      const root = sets.find(n);
      groups.set(root, [...(groups.get(root) ?? []), n]);
    }
    return [...groups.values()];
  };

  const hasWinding = (nodes: readonly NodeId[]): boolean =>
    circuit.elements.some(
      (e) =>
        (e.type === 'transformer_ideal' || e.type === 'coupled_inductors') &&
        Object.values(e.nodes).some((n) => nodes.includes(n)),
    );

  for (const nodes of groupsOf(buildSets(circuit, physicalEdges))) {
    diagnostics.push(
      createDiagnostic(
        'E_FLOATING_NETWORK',
        `Nodes ${nodes.join(', ')} are not connected to ground, so their voltages are undefined.${
          hasWinding(nodes)
            ? ' A transformer or coupled inductor does not connect its two sides, so each side needs its own ground reference.'
            : ''
        }`,
        {
          nodeIds: nodes,
          elementIds: touching(nodes),
          suggestion: 'Connect this part of the circuit to the ground symbol.',
        },
      ),
    );
  }
  if (diagnostics.length > 0) return diagnostics;

  for (const nodes of groupsOf(buildSets(circuit, potentialEdges))) {
    const inside = new Set(nodes);
    const injected: string[] = [];
    for (const element of circuit.elements) {
      const ends = currentSourceEnds(element);
      if (ends === undefined || inside.has(ends[0]) === inside.has(ends[1])) continue;
      if (element.type === 'dc_current' || element.type === 'ac_current') injected.push(element.id);
    }
    if (injected.length > 0) {
      diagnostics.push(
        createDiagnostic(
          'E_ISOURCE_CUTSET',
          `${injected.join(', ')} forces current into nodes ${nodes.join(', ')}, which have no other path to ground. KCL cannot be satisfied.`,
          {
            nodeIds: nodes,
            elementIds: injected,
            suggestion: 'Add a resistor or other element from these nodes to ground.',
          },
        ),
      );
    }
  }
  if (diagnostics.length > 0) return diagnostics;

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
  for (const root of new Set([...flagged].map((r) => loops.find(r)))) {
    const ids = [...(membersByRoot.get(root) ?? [])];
    diagnostics.push(
      createDiagnostic(
        'E_VSOURCE_LOOP',
        `${ids.join(', ')} form a loop of voltage sources (or parts that fix a voltage). Their voltages cannot all be satisfied, or their currents are not determined.`,
        { elementIds: ids, suggestion: 'Add a series impedance to one of the sources.' },
      ),
    );
  }
  return diagnostics;
}

/**
 * A phasor describes a sine and nothing else. Refuse a source with another waveform, rather than read
 * its amplitude as if it were a sine; the transient analysis solves those.
 */
export function checkSinusoidalSources(circuit: Circuit): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const element of circuit.elements) {
    if (element.type !== 'ac_voltage' && element.type !== 'ac_current') continue;
    if (isSinusoidal(element.params)) continue;
    out.push(
      createDiagnostic(
        'E_UNSUPPORTED_ELEMENT',
        `${element.id} is a ${String(element.params['shape'])} wave, and a phasor analysis describes sine waves only.`,
        {
          elementIds: [element.id],
          suggestion: 'Use the transient analysis, or set the waveform to sine.',
        },
      ),
    );
  }
  return out;
}

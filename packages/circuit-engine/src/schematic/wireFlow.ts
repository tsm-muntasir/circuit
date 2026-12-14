import { COMPONENT_DEFS } from '../model/elements.ts';
import { endpointKey } from './types.ts';
import type { Endpoint, SchematicDocument } from './types.ts';

/**
 * Which way, and how much, current flows in each drawn wire.
 *
 * The solvers give the current in every part, not in every wire. A wire's current follows from Kirchhoff's current
 * law on the drawing's wire network, but only where the drawing determines it:
 *
 * - Wires and junctions that join terminals form a graph. If that graph has no loop, the current in a wire is the
 *   total current that the terminals on one side of it push into the network.
 * - A ground symbol (or a part with more than two terminals) has a current the solvers do not report. One such
 *   terminal in a network takes up whatever balances the rest. Two or more make the split ambiguous.
 * - A network with no unknown terminal must balance by itself, which holds only if it contains every terminal of
 *   its node. If a net label or a ground symbol ties it to terminals elsewhere, it need not balance on its own.
 *
 * Wires that the drawing does not determine are listed in `undetermined`, and the Simulation Lab draws them
 * without flow rather than guess.
 *
 * The result is linear in the part currents, so it is worked out once per drawing as a list of terms, and each time
 * step then costs one multiply-add per term.
 */

/** One part's contribution to a wire's current. The current is positive from the wire's `from` to its `to` end. */
export interface FlowTerm {
  /** The part's reference, which is also the element id in the solvers' results. */
  ref: string;
  /** Multiples of the current into the part's first terminal. */
  coefficient: number;
}

export interface WireFlows {
  /** Wire id to the terms whose sum is the wire's current. */
  terms: Record<string, FlowTerm[]>;
  /** Wires whose current the drawing does not determine. */
  undetermined: string[];
}

type Supply = Map<string, number>;

function add(into: Supply, from: Supply, factor: number): void {
  for (const [ref, c] of from) {
    const next = (into.get(ref) ?? 0) + c * factor;
    if (next === 0) into.delete(ref);
    else into.set(ref, next);
  }
}

/**
 * @param terminalNodes `"<componentId>.<terminal>"` to node, from `compile()`.
 */
export function deriveWireFlows(
  doc: SchematicDocument,
  terminalNodes: Readonly<Record<string, string>>,
): WireFlows {
  // Vertices are the endpoints that wires join. A vertex's `supply` is the current it pushes into the wires, as a
  // combination of part currents: a part's current into its first terminal is I, so that terminal supplies -I and
  // the second terminal supplies +I.
  const supplies = new Map<string, Supply>();
  const unknown = new Set<string>();
  const nodeOf = new Map<string, string | undefined>();
  const terminalsOfNode = new Map<string, number>();

  for (const part of Object.values(doc.components)) {
    const terminals = COMPONENT_DEFS[part.type].terminals;
    const twoTerminal = terminals.length === 2 && part.type !== 'open';
    terminals.forEach((terminal, index) => {
      const key = endpointKey({ kind: 'terminal', componentId: part.id, terminal });
      const node = terminalNodes[`${part.id}.${terminal}`];
      nodeOf.set(key, node);
      if (node !== undefined) terminalsOfNode.set(node, (terminalsOfNode.get(node) ?? 0) + 1);
      if (part.type === 'open') {
        supplies.set(key, new Map());
      } else if (twoTerminal) {
        supplies.set(key, new Map([[part.ref, index === 0 ? -1 : 1]]));
      } else {
        unknown.add(key);
        supplies.set(key, new Map());
      }
    });
  }
  for (const junction of Object.values(doc.junctions)) {
    supplies.set(endpointKey({ kind: 'junction', junctionId: junction.id }), new Map());
  }

  // Adjacency over wires whose ends both exist.
  interface Edge {
    wireId: string;
    from: string;
    to: string;
  }
  const edges: Edge[] = [];
  const adjacent = new Map<string, Edge[]>();
  const endpointKeyOf = (e: Endpoint): string => endpointKey(e);
  for (const wire of Object.values(doc.wires)) {
    const from = endpointKeyOf(wire.from);
    const to = endpointKeyOf(wire.to);
    if (!supplies.has(from) || !supplies.has(to)) continue;
    const edge = { wireId: wire.id, from, to };
    edges.push(edge);
    for (const key of [from, to]) adjacent.set(key, [...(adjacent.get(key) ?? []), edge]);
  }

  const terms: Record<string, FlowTerm[]> = {};
  const undetermined: string[] = [];
  const seen = new Set<string>();

  for (const start of adjacent.keys()) {
    if (seen.has(start)) continue;

    // One connected network of wires: gather its vertices and edges by a walk.
    const vertices: string[] = [];
    const queue = [start];
    seen.add(start);
    const networkEdges = new Set<Edge>();
    while (queue.length > 0) {
      const key = queue.pop()!;
      vertices.push(key);
      for (const edge of adjacent.get(key) ?? []) {
        networkEdges.add(edge);
        const other = edge.from === key ? edge.to : edge.from;
        if (!seen.has(other)) {
          seen.add(other);
          queue.push(other);
        }
      }
    }
    const wiresHere = [...networkEdges].map((e) => e.wireId);

    const unknownHere = vertices.filter((v) => unknown.has(v));
    const looped = networkEdges.size >= vertices.length; // a tree has one edge fewer than vertices
    let determined = !looped && unknownHere.length <= 1;
    if (determined && unknownHere.length === 0) {
      // Must balance by itself: it needs every terminal of each node it touches.
      const mine = new Map<string, number>();
      for (const v of vertices) {
        const node = nodeOf.get(v);
        if (node !== undefined) mine.set(node, (mine.get(node) ?? 0) + 1);
      }
      determined = [...mine].every(([node, count]) => terminalsOfNode.get(node) === count);
    }
    if (!determined) {
      undetermined.push(...wiresHere);
      continue;
    }

    // The unknown terminal, if any, supplies whatever balances the rest.
    const supply = new Map<string, Supply>();
    for (const v of vertices) supply.set(v, new Map(supplies.get(v)));
    if (unknownHere.length === 1) {
      const total: Supply = new Map();
      for (const v of vertices) add(total, supply.get(v)!, 1);
      add(supply.get(unknownHere[0]!)!, total, -1);
    }

    // Root the tree at the first vertex and add up each subtree, from the leaves in.
    const root = vertices[0]!;
    const parentEdge = new Map<string, Edge>();
    const order: string[] = [];
    const visited = new Set<string>([root]);
    const stack = [root];
    while (stack.length > 0) {
      const key = stack.pop()!;
      order.push(key);
      for (const edge of adjacent.get(key) ?? []) {
        const other = edge.from === key ? edge.to : edge.from;
        if (visited.has(other)) continue;
        visited.add(other);
        parentEdge.set(other, edge);
        stack.push(other);
      }
    }
    const subtree = new Map<string, Supply>();
    for (const v of order) subtree.set(v, new Map(supply.get(v)));
    for (const v of [...order].reverse()) {
      const edge = parentEdge.get(v);
      if (edge === undefined) continue;
      const parent = edge.from === v ? edge.to : edge.from;
      const mine = subtree.get(v)!;
      add(subtree.get(parent)!, mine, 1);
      // The subtree pushes `mine` toward its parent. The wire's positive direction is from -> to.
      const sign = edge.from === v ? 1 : -1;
      terms[edge.wireId] = [...mine].map(([ref, coefficient]) => ({
        ref,
        coefficient: coefficient * sign,
      }));
    }
  }

  // Wires with an unknown end that never reached a vertex (a wire to a missing endpoint) have no entry either.
  for (const wire of Object.values(doc.wires)) {
    if (terms[wire.id] === undefined && !undetermined.includes(wire.id)) undetermined.push(wire.id);
  }
  return { terms, undetermined };
}

/** The current in one wire at one instant, given the current into each part's first terminal. */
export function wireCurrent(
  terms: readonly FlowTerm[],
  currentOf: (ref: string) => number | undefined,
): number {
  let sum = 0;
  for (const { ref, coefficient } of terms) sum += coefficient * (currentOf(ref) ?? 0);
  return sum;
}

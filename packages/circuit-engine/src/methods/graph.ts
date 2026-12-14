import type { Circuit, Element, NodeId } from '../compile/circuit.ts';

/**
 * The circuit as a graph for mesh, loop and branch-current analysis. Each two-terminal element
 * that can carry DC current is an edge, from the node of its first terminal to the node of its
 * second. Capacitors and open switches carry no DC current, so they are left out.
 */
export interface BranchEdge {
  index: number;
  element: Element;
  /** Node of the element's first terminal. The element's current is measured from here. */
  a: NodeId;
  b: NodeId;
}

/** One element in a cycle, and whether the cycle runs through it from first terminal to second (+1) or the other way (-1). */
export interface CycleEdge {
  edge: number;
  sign: 1 | -1;
}
export type Cycle = CycleEdge[];

const FIRST_AND_SECOND: Record<string, [string, string]> = {
  resistor: ['A', 'B'],
  dc_voltage: ['P', 'N'],
  ac_voltage: ['P', 'N'],
  dc_current: ['A', 'B'],
  ac_current: ['A', 'B'],
  short: ['A', 'B'],
  inductor: ['A', 'B'],
  switch: ['A', 'B'],
  capacitor: ['A', 'B'],
};

export const CYCLE_METHOD_TYPES: ReadonlySet<string> = new Set(Object.keys(FIRST_AND_SECOND));

export function buildEdges(circuit: Circuit): { edges: BranchEdge[]; ignored: Element[] } {
  const edges: BranchEdge[] = [];
  const ignored: Element[] = [];
  for (const element of circuit.elements) {
    const terminals = FIRST_AND_SECOND[element.type];
    if (terminals === undefined) continue;
    const carriesDc =
      element.type !== 'capacitor' &&
      !(element.type === 'switch' && element.params['closed'] !== true);
    if (!carriesDc) {
      ignored.push(element);
      continue;
    }
    edges.push({
      index: edges.length,
      element,
      a: element.nodes[terminals[0]]!,
      b: element.nodes[terminals[1]]!,
    });
  }
  return { edges, ignored };
}

interface Tree {
  root: NodeId;
  parent: Map<NodeId, { edge: number; from: NodeId }>;
  depth: Map<NodeId, number>;
  treeEdges: Set<number>;
}

function adjacency(edges: readonly BranchEdge[]): Map<NodeId, { edge: number; other: NodeId }[]> {
  const adjacent = new Map<NodeId, { edge: number; other: NodeId }[]>();
  for (const e of edges) {
    if (e.a === e.b) continue;
    adjacent.set(e.a, [...(adjacent.get(e.a) ?? []), { edge: e.index, other: e.b }]);
    adjacent.set(e.b, [...(adjacent.get(e.b) ?? []), { edge: e.index, other: e.a }]);
  }
  return adjacent;
}

function bfsTree(root: NodeId, adjacent: Map<NodeId, { edge: number; other: NodeId }[]>): Tree {
  const parent = new Map<NodeId, { edge: number; from: NodeId }>();
  const depth = new Map<NodeId, number>([[root, 0]]);
  const treeEdges = new Set<number>();
  const queue: NodeId[] = [root];
  for (let head = 0; head < queue.length; head += 1) {
    const node = queue[head]!;
    for (const { edge, other } of adjacent.get(node) ?? []) {
      if (depth.has(other)) continue;
      depth.set(other, depth.get(node)! + 1);
      parent.set(other, { edge, from: node });
      treeEdges.add(edge);
      queue.push(other);
    }
  }
  return { root, parent, depth, treeEdges };
}

function step(edges: readonly BranchEdge[], edge: number, from: NodeId): CycleEdge {
  return { edge, sign: edges[edge]!.a === from ? 1 : -1 };
}

/** The cycle made by a non-tree edge and the tree path between its ends. Returns the lowest common ancestor too. */
function treeCycle(
  edges: readonly BranchEdge[],
  tree: Tree,
  edge: number,
): { cycle: Cycle; top: NodeId } {
  const e = edges[edge]!;
  let u = e.a;
  let v = e.b;
  const upFromU: { edge: number; child: NodeId; above: NodeId }[] = [];
  const upFromV: { edge: number; child: NodeId; above: NodeId }[] = [];
  while (u !== v) {
    if (tree.depth.get(u)! >= tree.depth.get(v)!) {
      const p = tree.parent.get(u)!;
      upFromU.push({ edge: p.edge, child: u, above: p.from });
      u = p.from;
    } else {
      const p = tree.parent.get(v)!;
      upFromV.push({ edge: p.edge, child: v, above: p.from });
      v = p.from;
    }
  }
  // Walk: top down to the first end, across the extra edge, then up from the second end to the top.
  const cycle: Cycle = [];
  for (const hop of [...upFromU].reverse()) cycle.push(step(edges, hop.edge, hop.above));
  cycle.push(step(edges, edge, e.a));
  for (const hop of upFromV) cycle.push(step(edges, hop.edge, hop.child));
  return { cycle, top: u };
}

function componentsOf(edges: readonly BranchEdge[]): { nodes: NodeId[]; components: number } {
  const adjacent = adjacency(edges);
  const nodes = [...new Set(edges.flatMap((e) => [e.a, e.b]))];
  const seen = new Set<NodeId>();
  let components = 0;
  for (const node of nodes) {
    if (seen.has(node)) continue;
    components += 1;
    const tree = bfsTree(node, adjacent);
    for (const n of tree.depth.keys()) seen.add(n);
  }
  return { nodes, components };
}

/** How many independent loops the circuit has: edges - nodes + components. */
export function loopCount(edges: readonly BranchEdge[]): number {
  const { nodes, components } = componentsOf(edges);
  return edges.length - nodes.length + components;
}

/** One loop for each edge left over after a spanning forest is chosen. Works for any circuit. */
export function fundamentalCycles(edges: readonly BranchEdge[]): Cycle[] {
  const adjacent = adjacency(edges);
  const cycles: Cycle[] = [];
  const treeEdges = new Set<number>();
  const trees: Tree[] = [];
  const seen = new Set<NodeId>();
  for (const node of [...new Set(edges.flatMap((e) => [e.a, e.b]))]) {
    if (seen.has(node)) continue;
    const tree = bfsTree(node, adjacent);
    for (const n of tree.depth.keys()) seen.add(n);
    for (const e of tree.treeEdges) treeEdges.add(e);
    trees.push(tree);
  }
  for (const e of edges) {
    if (e.a === e.b) {
      cycles.push([{ edge: e.index, sign: 1 }]);
      continue;
    }
    if (treeEdges.has(e.index)) continue;
    const tree = trees.find((t) => t.depth.has(e.a))!;
    cycles.push(treeCycle(edges, tree, e.index).cycle);
  }
  return cycles;
}

/**
 * Smallest loops that form a basis (Horton's candidates, chosen shortest first and kept when
 * independent over GF(2)). For a planar circuit these are the windows of the drawing, which are the meshes.
 */
export function minimumCycleBasis(edges: readonly BranchEdge[]): Cycle[] {
  const adjacent = adjacency(edges);
  const wanted = loopCount(edges);
  const candidates = new Map<string, Cycle>();
  const add = (cycle: Cycle): void => {
    const key = cycle
      .map((c) => c.edge)
      .sort((x, y) => x - y)
      .join(',');
    if (!candidates.has(key)) candidates.set(key, cycle);
  };
  for (const e of edges) if (e.a === e.b) add([{ edge: e.index, sign: 1 }]);
  for (const root of new Set(edges.flatMap((e) => [e.a, e.b]))) {
    const tree = bfsTree(root, adjacent);
    for (const e of edges) {
      if (e.a === e.b || tree.treeEdges.has(e.index) || !tree.depth.has(e.a)) continue;
      const { cycle, top } = treeCycle(edges, tree, e.index);
      if (top === root) add(cycle);
    }
  }
  const sorted = [...candidates.values()].sort(
    (x, y) =>
      x.length - y.length ||
      x
        .map((c) => c.edge)
        .sort((p, q) => p - q)
        .join(',')
        .localeCompare(
          y
            .map((c) => c.edge)
            .sort((p, q) => p - q)
            .join(','),
        ),
  );

  const basis: Cycle[] = [];
  const rows: { vector: Uint8Array; pivot: number }[] = [];
  for (const cycle of sorted) {
    if (basis.length === wanted) break;
    const vector = new Uint8Array(edges.length);
    for (const c of cycle) vector[c.edge] = 1;
    for (const row of rows)
      if (vector[row.pivot] === 1)
        for (let k = 0; k < vector.length; k += 1)
          vector[k] = (vector[k]! ^ row.vector[k]!) as number;
    const pivot = vector.findIndex((x) => x === 1);
    if (pivot === -1) continue;
    rows.push({ vector, pivot });
    basis.push(cycle);
  }
  return basis;
}

/** Edges that belong to more than two loops. A planar circuit has a basis with none. */
export function overusedEdges(cycles: readonly Cycle[]): number[] {
  const count = new Map<number, number>();
  for (const cycle of cycles)
    for (const c of cycle) count.set(c.edge, (count.get(c.edge) ?? 0) + 1);
  return [...count].filter(([, n]) => n > 2).map(([edge]) => edge);
}

/** The nodes a cycle passes through, in order, starting from its first node. */
export function cycleNodes(edges: readonly BranchEdge[], cycle: Cycle): NodeId[] {
  return cycle.map((c) => (c.sign === 1 ? edges[c.edge]!.a : edges[c.edge]!.b));
}

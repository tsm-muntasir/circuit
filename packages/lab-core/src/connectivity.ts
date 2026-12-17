import { findBreadboardModel, holeLabel, stripOf } from './breadboard.ts';
import { objectDef } from './catalogue.ts';
import type { BenchDocument, ObjectRef, Seat } from './document.ts';

/**
 * What is connected to what (docs/virtual-lab/04 sections 2.2 and 3).
 *
 * The bench is read as a graph. Its vertices are the conductors of the breadboards (a strip), the leads of parts, the
 * ends of wires and, later, the jacks of instruments. An edge exists only where something is **seated**: a lead in a
 * hole, a wire's pin in a hole, the two ends of one wire (a wire is a conductor). No coordinate is read anywhere in
 * this module. A wire drawn across a hole, a part resting over another, a lead one hair from a hole: none of these is
 * an edge, because none is a seating.
 */

export type EdgeKind =
  'lead-in-hole' | 'wire-in-hole' | 'wire-body' | 'wire-on-terminal' | 'wire-on-jack' | 'earth';

export interface Edge {
  a: string;
  b: string;
  kind: EdgeKind;
}

export interface Graph {
  vertices: Set<string>;
  edges: Edge[];
  /**
   * The seatings of leads that were left out of the edges, when the graph was built with `separateLeads`: the lead and
   * the strip it is in are then two conductors, with the contact between them still to be given a resistance.
   */
  contacts: { partId: string; terminal: string; lead: string; strip: string }[];
}

export interface GraphOptions {
  /** Leave out the tie of the earthed jacks to the earth of the bench, to see what each is on by itself. */
  withoutEarthTie?: boolean;
  /** Keep a lead and the strip it is in apart, for a bench whose contacts have a resistance. */
  separateLeads?: boolean;
}

export const stripVertex = (boardId: string, strip: string): string => `strip:${boardId}/${strip}`;
export const terminalVertex = (partId: string, terminal: string): string =>
  `term:${partId}.${terminal}`;
export const jackVertex = (instrumentId: string, jack: string): string =>
  `jack:${instrumentId}.${jack}`;
/** The earth of the bench. */
export const EARTH_VERTEX = 'earth';
export const wireEndVertex = (wireId: string, end: 'a' | 'b'): string => `wend:${wireId}.${end}`;

/** The vertex a seat puts a wire end on, or undefined for a free end (nothing) or a seat that does not exist. */
function seatVertex(
  doc: BenchDocument,
  seat: Seat,
): { vertex: string; kind: EdgeKind } | undefined {
  switch (seat.kind) {
    case 'hole': {
      const board = doc.boards.find((b) => b.id === seat.boardId);
      const model = board === undefined ? undefined : findBreadboardModel(board.model);
      const strip = model === undefined ? undefined : stripOf(model, seat.hole);
      return strip === undefined
        ? undefined
        : { vertex: stripVertex(seat.boardId, strip), kind: 'wire-in-hole' };
    }
    case 'terminal':
      return doc.parts.some((p) => p.id === seat.partId)
        ? { vertex: terminalVertex(seat.partId, seat.terminal), kind: 'wire-on-terminal' }
        : undefined;
    case 'jack':
      return doc.instruments.some((i) => i.id === seat.instrumentId)
        ? { vertex: jackVertex(seat.instrumentId, seat.jack), kind: 'wire-on-jack' }
        : undefined;
    case 'free':
      return undefined;
  }
}

/** The graph of a bench. Only what is seated appears in it: empty strips are not vertices. */
export function buildGraph(doc: BenchDocument, options: GraphOptions = {}): Graph {
  const vertices = new Set<string>();
  const edges: Edge[] = [];
  const contacts: Graph['contacts'] = [];
  const link = (a: string, b: string, kind: EdgeKind): void => {
    vertices.add(a);
    vertices.add(b);
    edges.push({ a, b, kind });
  };

  for (const part of doc.parts) {
    const seating = part.seating;
    if (seating === undefined) continue;
    const board = doc.boards.find((b) => b.id === seating.boardId);
    const model = board === undefined ? undefined : findBreadboardModel(board.model);
    if (model === undefined) continue;
    for (const [terminal, hole] of Object.entries(seating.holes)) {
      const strip = stripOf(model, hole);
      if (strip === undefined) continue;
      const lead = terminalVertex(part.id, terminal);
      const stripV = stripVertex(seating.boardId, strip);
      if (options.separateLeads === true) {
        vertices.add(lead);
        vertices.add(stripV);
        contacts.push({ partId: part.id, terminal, lead, strip: stripV });
      } else link(lead, stripV, 'lead-in-hole');
    }
  }

  for (const wire of doc.wires) {
    const a = wireEndVertex(wire.id, 'a');
    const b = wireEndVertex(wire.id, 'b');
    link(a, b, 'wire-body');
    for (const [end, seat] of [
      [a, wire.a],
      [b, wire.b],
    ] as const) {
      const on = seatVertex(doc, seat);
      if (on !== undefined) link(end, on.vertex, on.kind);
    }
  }

  // The earth of the bench is one conductor: every earthed jack that has something on it is tied to it.
  for (const instrument of doc.instruments) {
    for (const jack of objectDef(instrument.type)?.terminals ?? []) {
      const vertex = jackVertex(instrument.id, jack.name);
      if (jack.earth === true && vertices.has(vertex) && options.withoutEarthTie !== true)
        link(vertex, EARTH_VERTEX, 'earth');
    }
  }
  return { vertices, edges, contacts };
}

/** Disjoint sets with path compression and union by size. */
class UnionFind {
  private readonly parent = new Map<string, string>();
  private readonly size = new Map<string, number>();

  add(x: string): void {
    if (!this.parent.has(x)) {
      this.parent.set(x, x);
      this.size.set(x, 1);
    }
  }

  find(x: string): string {
    let root = x;
    while (this.parent.get(root) !== root) root = this.parent.get(root)!;
    let cursor = x;
    while (cursor !== root) {
      const next = this.parent.get(cursor)!;
      this.parent.set(cursor, root);
      cursor = next;
    }
    return root;
  }

  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    const [big, small] = this.size.get(ra)! >= this.size.get(rb)! ? [ra, rb] : [rb, ra];
    this.parent.set(small, big);
    this.size.set(big, this.size.get(big)! + this.size.get(small)!);
  }
}

export interface Net {
  /** `n1`, `n2`, ... in order of the smallest vertex of each net. */
  id: string;
  vertices: string[];
  terminals: { partId: string; terminal: string }[];
  /** The jacks of instruments that have a plug in them. */
  jacks: { instrumentId: string; jack: string }[];
  strips: { boardId: string; strip: string }[];
  wires: string[];
  /** Whether the net is the earth of the bench. */
  earth: boolean;
}

export interface NetResolution {
  graph: Graph;
  nets: Net[];
  /** The net each vertex is in. */
  netOf: Map<string, string>;
}

export function resolveNets(doc: BenchDocument, options: GraphOptions = {}): NetResolution {
  const graph = buildGraph(doc, options);
  const sets = new UnionFind();
  for (const v of graph.vertices) sets.add(v);
  for (const e of graph.edges) sets.union(e.a, e.b);

  const groups = new Map<string, string[]>();
  for (const v of graph.vertices) {
    const root = sets.find(v);
    groups.set(root, [...(groups.get(root) ?? []), v]);
  }
  const ordered = [...groups.values()]
    .map((vs) => vs.sort())
    .sort((x, y) => (x[0]! < y[0]! ? -1 : x[0]! > y[0]! ? 1 : 0));

  const netOf = new Map<string, string>();
  const nets: Net[] = ordered.map((vertices, i) => {
    const id = `n${i + 1}`;
    const net: Net = {
      id,
      vertices,
      terminals: [],
      jacks: [],
      strips: [],
      wires: [],
      earth: vertices.includes(EARTH_VERTEX),
    };
    const wires = new Set<string>();
    for (const v of vertices) {
      netOf.set(v, id);
      if (v.startsWith('term:')) {
        const [partId, terminal] = [
          v.slice(5, v.lastIndexOf('.')),
          v.slice(v.lastIndexOf('.') + 1),
        ];
        net.terminals.push({ partId, terminal });
      } else if (v.startsWith('jack:')) {
        net.jacks.push({
          instrumentId: v.slice(5, v.lastIndexOf('.')),
          jack: v.slice(v.lastIndexOf('.') + 1),
        });
      } else if (v.startsWith('strip:')) {
        const rest = v.slice(6);
        const slash = rest.indexOf('/');
        net.strips.push({ boardId: rest.slice(0, slash), strip: rest.slice(slash + 1) });
      } else if (v.startsWith('wend:')) {
        wires.add(v.slice(5, v.lastIndexOf('.')));
      }
    }
    net.wires = [...wires].sort();
    return net;
  });
  return { graph, nets, netOf };
}

export function netOfTerminal(
  res: NetResolution,
  partId: string,
  terminal: string,
): Net | undefined {
  const id = res.netOf.get(terminalVertex(partId, terminal));
  return id === undefined ? undefined : res.nets.find((n) => n.id === id);
}

/** The net a hole is in. A hole with nothing seated in its strip is in no net: it is not connected to anything. */
export function netOfHole(
  doc: BenchDocument,
  res: NetResolution,
  boardId: string,
  hole: string,
): Net | undefined {
  const board = doc.boards.find((b) => b.id === boardId);
  const model = board === undefined ? undefined : findBreadboardModel(board.model);
  const strip = model === undefined ? undefined : stripOf(model, hole);
  if (strip === undefined) return undefined;
  const id = res.netOf.get(stripVertex(boardId, strip));
  return id === undefined ? undefined : res.nets.find((n) => n.id === id);
}

/** Whether two seats are electrically the same point. */
export function connected(doc: BenchDocument, res: NetResolution, a: Seat, b: Seat): boolean {
  const va = seatNet(doc, res, a);
  const vb = seatNet(doc, res, b);
  return va !== undefined && va === vb;
}

function seatNet(doc: BenchDocument, res: NetResolution, seat: Seat): string | undefined {
  const on = seatVertex(doc, seat);
  return on === undefined ? undefined : res.netOf.get(on.vertex);
}

// ---------------------------------------------------------------------------------------------------------------
// Structural findings

export type FindingCode =
  | 'PART_SHORTED_BY_STRIP'
  | 'WIRE_END_FREE'
  | 'WIRE_REDUNDANT'
  | 'PART_NOT_SEATED'
  | 'HOLE_CONFLICT'
  | 'PROBE_OPEN';

export interface Finding {
  code: FindingCode;
  severity: 'warning' | 'info';
  /** What the finding is about, so that the screen can mark and select it. */
  objects: ObjectRef[];
  params: Record<string, string | number>;
}

/**
 * Things that can be said about the wiring from the seatings alone, without solving anything. Each is a function of
 * the graph, so it cannot disagree with what is connected.
 */
export function structuralFindings(doc: BenchDocument, res: NetResolution): Finding[] {
  const out: Finding[] = [];

  for (const part of doc.parts) {
    const def = objectDef(part.type);
    if (part.seating === undefined) {
      if (def?.seatable === true) {
        out.push({
          code: 'PART_NOT_SEATED',
          severity: 'info',
          objects: [{ kind: 'part', id: part.id }],
          params: { ref: part.ref },
        });
      }
      continue;
    }
    const byNet = new Map<string, string[]>();
    for (const terminal of Object.keys(part.seating.holes)) {
      const net = res.netOf.get(terminalVertex(part.id, terminal));
      if (net !== undefined) byNet.set(net, [...(byNet.get(net) ?? []), terminal]);
    }
    for (const terminals of byNet.values()) {
      if (terminals.length >= 2) {
        out.push({
          code: 'PART_SHORTED_BY_STRIP',
          severity: 'warning',
          objects: [{ kind: 'part', id: part.id }],
          params: { ref: part.ref, terminals: terminals.join(', ') },
        });
      }
    }
  }

  for (const wire of doc.wires) {
    const free = [wire.a, wire.b].some((s) => s.kind === 'free');
    if (free) {
      // A lead from an instrument with its tip on nothing is a probe that touches nothing.
      const probe = [wire.a, wire.b].some((x) => x.kind === 'jack');
      out.push({
        code: probe ? 'PROBE_OPEN' : 'WIRE_END_FREE',
        severity: 'warning',
        objects: [{ kind: 'wire', id: wire.id }],
        params: { id: wire.id },
      });
      continue;
    }
    const sa = wire.a;
    const sb = wire.b;
    if (sa.kind === 'hole' && sb.kind === 'hole' && sa.boardId === sb.boardId) {
      const board = doc.boards.find((x) => x.id === sa.boardId);
      const model = board === undefined ? undefined : findBreadboardModel(board.model);
      if (model !== undefined && stripOf(model, sa.hole) === stripOf(model, sb.hole)) {
        out.push({
          code: 'WIRE_REDUNDANT',
          severity: 'info',
          objects: [{ kind: 'wire', id: wire.id }],
          params: { from: holeLabel(model, sa.hole), to: holeLabel(model, sb.hole) },
        });
      }
    }
  }

  // Two things in one hole cannot happen through the editor. A file or an old save could have it.
  const seen = new Map<string, string>();
  const conflict = (key: string, who: string, label: string, object: ObjectRef): void => {
    if (seen.has(key)) {
      out.push({
        code: 'HOLE_CONFLICT',
        severity: 'warning',
        objects: [object],
        params: { hole: label },
      });
    }
    seen.set(key, who);
  };
  for (const part of doc.parts) {
    const board = doc.boards.find((b) => b.id === part.seating?.boardId);
    const model = board === undefined ? undefined : findBreadboardModel(board.model);
    for (const hole of Object.values(part.seating?.holes ?? {})) {
      conflict(
        `${part.seating!.boardId}|${hole}`,
        part.id,
        model === undefined ? hole : holeLabel(model, hole),
        { kind: 'part', id: part.id },
      );
    }
  }
  for (const wire of doc.wires) {
    for (const s of [wire.a, wire.b]) {
      if (s.kind !== 'hole') continue;
      const board = doc.boards.find((b) => b.id === s.boardId);
      const model = board === undefined ? undefined : findBreadboardModel(board.model);
      conflict(
        `${s.boardId}|${s.hole}`,
        wire.id,
        model === undefined ? s.hole : holeLabel(model, s.hole),
        { kind: 'wire', id: wire.id },
      );
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Showing nets

export interface NetHighlight {
  boardId: string;
  strip: string;
  /** 0, 1, 2 ... one for each net shown, so that each can be given its own colour. */
  group: number;
}

/** How many nets are shown at once. More would run out of colours that can be told apart. */
export const MAX_HIGHLIGHTED_NETS = 4;

/**
 * The strips to tint for a selection: the net of a selected wire, and the net of each lead of a selected part. This
 * is how a person sees that a lead is joined to another, and that it is not.
 */
export function highlightNets(
  doc: BenchDocument,
  res: NetResolution,
  selection: readonly ObjectRef[],
): NetHighlight[] {
  const wanted: string[] = [];
  const want = (netId: string | undefined): void => {
    if (netId !== undefined && !wanted.includes(netId) && wanted.length < MAX_HIGHLIGHTED_NETS)
      wanted.push(netId);
  };
  for (const ref of selection) {
    if (ref.kind === 'part') {
      const part = doc.parts.find((p) => p.id === ref.id);
      for (const terminal of Object.keys(part?.seating?.holes ?? {}))
        want(res.netOf.get(terminalVertex(ref.id, terminal)));
    } else if (ref.kind === 'wire') {
      want(res.netOf.get(wireEndVertex(ref.id, 'a')));
    }
  }
  const out: NetHighlight[] = [];
  wanted.forEach((netId, group) => {
    const net = res.nets.find((n) => n.id === netId);
    for (const s of net?.strips ?? []) out.push({ boardId: s.boardId, strip: s.strip, group });
  });
  return out;
}

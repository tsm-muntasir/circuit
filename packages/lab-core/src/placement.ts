import { findBreadboardModel, boardSize, holePosition, nearestHole } from './breadboard.ts';
import type { BreadboardModel } from './breadboard.ts';
import { objectDef } from './catalogue.ts';
import { PITCH, distance, rotateVector, toLocal, toWorld } from './geometry.ts';
import type { Point } from './geometry.ts';
import type { BenchDocument, PlacedBoard, PlacedPart, Seat, Wire } from './document.ts';

/**
 * Where things sit on the breadboard and how a wire runs (docs/virtual-lab/02 section 4). This module answers
 * geometric questions: which hole is under a point, can a part's leads all go into holes, what shape is a wire. It
 * never says what is connected to what. That is the connectivity module's question, and it reads only the seatings
 * this module produces, never a position.
 */

/** How far from a hole, in millimetres, a lead may be and still be taken into it. */
export const CAPTURE = PITCH * 1.2;
/** How close every other lead must then be to its own hole. Leads are on the 0.1 inch pitch, so this is rounding only. */
const EXACT = 0.02;

export const WIRE_LENGTHS: readonly number[] = [50, 100, 150, 200, 300];
/** The test leads of the instruments: banana plug on one end, a pin or a clip on the other. */
export const LEAD_LENGTHS: readonly number[] = [250, 500, 750, 1000, 1500];

export function boardModelOf(board: PlacedBoard): BreadboardModel | undefined {
  return findBreadboardModel(board.model);
}

/** A point of a board's own frame (origin at the outline's corner) on the bench. */
export function boardToWorld(board: PlacedBoard, model: BreadboardModel, local: Point): Point {
  const size = boardSize(model);
  return toWorld({ x: board.x, y: board.y }, board.rotation, {
    x: local.x - size.w / 2,
    y: local.y - size.h / 2,
  });
}

/** A point on the bench in a board's own frame. */
export function worldToBoard(board: PlacedBoard, model: BreadboardModel, world: Point): Point {
  const size = boardSize(model);
  const l = toLocal({ x: board.x, y: board.y }, board.rotation, world);
  return { x: l.x + size.w / 2, y: l.y + size.h / 2 };
}

export function holeWorld(board: PlacedBoard, hole: string): Point | undefined {
  const model = boardModelOf(board);
  const p = model === undefined ? undefined : holePosition(model, hole);
  return model === undefined || p === undefined ? undefined : boardToWorld(board, model, p);
}

/** Where each lead of a part is on the bench, from its position and rotation. */
export function leadWorld(part: PlacedPart): Record<string, Point> {
  const def = objectDef(part.type);
  const out: Record<string, Point> = {};
  for (const t of def?.terminals ?? [])
    out[t.name] = toWorld({ x: part.x, y: part.y }, part.rotation, t.at);
  return out;
}

const key = (boardId: string, hole: string): string => `${boardId}|${hole}`;

/** Every hole that has something in it: a lead or the pin of a wire. */
export function occupiedHoles(
  doc: BenchDocument,
  except: { partId?: string; wireId?: string } = {},
): Set<string> {
  const used = new Set<string>();
  for (const p of doc.parts) {
    if (p.id === except.partId || p.seating === undefined) continue;
    for (const hole of Object.values(p.seating.holes)) used.add(key(p.seating.boardId, hole));
  }
  for (const w of doc.wires) {
    if (w.id === except.wireId) continue;
    for (const s of [w.a, w.b]) if (s.kind === 'hole') used.add(key(s.boardId, s.hole));
  }
  return used;
}

export const isOccupied = (used: ReadonlySet<string>, boardId: string, hole: string): boolean =>
  used.has(key(boardId, hole));

/** The hole under a point on the bench, if one is within `radius`. The top-most board wins. */
export function holeAt(
  doc: BenchDocument,
  world: Point,
  radius: number = PITCH / 2,
): { boardId: string; hole: string; point: Point } | undefined {
  let best: { boardId: string; hole: string; point: Point; d: number } | undefined;
  for (let i = doc.boards.length - 1; i >= 0; i -= 1) {
    const board = doc.boards[i]!;
    const model = boardModelOf(board);
    if (model === undefined) continue;
    const found = nearestHole(model, worldToBoard(board, model, world), radius);
    if (found === undefined) continue;
    const point = boardToWorld(board, model, found.position);
    const d = distance(point, world);
    if (best === undefined || d < best.d) best = { boardId: board.id, hole: found.hole, point, d };
  }
  return best === undefined
    ? undefined
    : { boardId: best.boardId, hole: best.hole, point: best.point };
}

export interface SeatResult {
  part: PlacedPart;
  seated: boolean;
  /** The first lead is over a board but the part does not fit there: so the person is told, and not left guessing. */
  blocked: boolean;
}

function unseated(part: PlacedPart): PlacedPart {
  const { seating: _gone, ...rest } = part;
  void _gone;
  return rest;
}

/**
 * Try to put a part's leads into holes. The first lead picks the hole it is nearest to, the part moves so that lead is
 * exactly in it, and then every other lead must be exactly over a free hole too: a part is never half in a board. If it
 * fits, the seating is recorded and the position is the one that puts the leads in the holes. If not, the part has no
 * seating and stays where it was put.
 */
export function trySeat(doc: BenchDocument, part: PlacedPart): SeatResult {
  const def = objectDef(part.type);
  const leads = leadWorld(part);
  const first = def?.terminals[0];
  if (def === undefined || !def.seatable || first === undefined) {
    return { part: unseated(part), seated: false, blocked: false };
  }
  const used = occupiedHoles(doc, { partId: part.id });
  const p0 = leads[first.name]!;
  let overABoard = false;

  for (let i = doc.boards.length - 1; i >= 0; i -= 1) {
    const board = doc.boards[i]!;
    const model = boardModelOf(board);
    if (model === undefined) continue;
    const size = boardSize(model);
    const local0 = worldToBoard(board, model, p0);
    if (
      local0.x >= -PITCH &&
      local0.x <= size.w + PITCH &&
      local0.y >= -PITCH &&
      local0.y <= size.h + PITCH
    ) {
      overABoard = true;
    }
    const hit = nearestHole(model, local0, CAPTURE);
    if (hit === undefined) continue;
    const target = boardToWorld(board, model, hit.position);
    const shift = { x: target.x - p0.x, y: target.y - p0.y };

    const holes: Record<string, string> = {};
    let fits = true;
    const taken = new Set<string>();
    for (const t of def.terminals) {
      const at = leads[t.name]!;
      const found = nearestHole(
        model,
        worldToBoard(board, model, { x: at.x + shift.x, y: at.y + shift.y }),
        EXACT,
      );
      if (found === undefined || taken.has(found.hole) || isOccupied(used, board.id, found.hole)) {
        fits = false;
        break;
      }
      taken.add(found.hole);
      holes[t.name] = found.hole;
    }
    if (fits) {
      return {
        part: {
          ...part,
          x: part.x + shift.x,
          y: part.y + shift.y,
          seating: { boardId: board.id, holes },
        },
        seated: true,
        blocked: false,
      };
    }
  }
  return { part: unseated(part), seated: false, blocked: overABoard };
}

/** Where a seated part sits when its board has moved or turned: the first lead goes into its hole. */
export function seatedPosition(doc: BenchDocument, part: PlacedPart): Point | undefined {
  const def = objectDef(part.type);
  const first = def?.terminals[0];
  const seating = part.seating;
  if (def === undefined || first === undefined || seating === undefined) return undefined;
  const board = doc.boards.find((b) => b.id === seating.boardId);
  const hole = seating.holes[first.name];
  const at = board === undefined || hole === undefined ? undefined : holeWorld(board, hole);
  if (at === undefined) return undefined;
  const offset = rotateVector(first.at, part.rotation);
  return { x: at.x - offset.x, y: at.y - offset.y };
}

// ---------------------------------------------------------------------------------------------------------------
// Wires

/** Where one end of a wire is, or undefined when its seat does not exist. */
export function seatPoint(doc: BenchDocument, seat: Seat): Point | undefined {
  switch (seat.kind) {
    case 'free':
      return { x: seat.x, y: seat.y };
    case 'hole': {
      const board = doc.boards.find((b) => b.id === seat.boardId);
      return board === undefined ? undefined : holeWorld(board, seat.hole);
    }
    case 'terminal': {
      const part = doc.parts.find((p) => p.id === seat.partId);
      return part === undefined ? undefined : leadWorld(part)[seat.terminal];
    }
    case 'jack': {
      const inst = doc.instruments.find((i) => i.id === seat.instrumentId);
      const t =
        inst === undefined
          ? undefined
          : objectDef(inst.type)?.terminals.find((x) => x.name === seat.jack);
      return inst === undefined || t === undefined
        ? undefined
        : toWorld({ x: inst.x, y: inst.y }, inst.rotation, t.at);
    }
  }
}

/** What a pointer is over that a wire end can go on: a jack, a lead of a part, or a free hole of a board. */
export interface SeatHit {
  seat: Seat;
  point: Point;
}

/** A jack is bigger than a hole: it is a socket for a plug. */
export const JACK_RADIUS = 3.2;

/**
 * The seat under a point. A jack comes first. Between a lead of a part and a hole, the nearer wins, and a lead wins a
 * tie: a hole with a lead in it cannot take a pin, so a click there clips the lead.
 */
export function seatAt(
  doc: BenchDocument,
  world: Point,
  radius: number = PITCH / 2,
): SeatHit | undefined {
  let jack: (SeatHit & { d: number }) | undefined;
  for (const instrument of doc.instruments) {
    for (const t of objectDef(instrument.type)?.terminals ?? []) {
      const point = toWorld({ x: instrument.x, y: instrument.y }, instrument.rotation, t.at);
      const d = distance(point, world);
      if (d <= Math.max(JACK_RADIUS, radius) && (jack === undefined || d < jack.d))
        jack = { seat: { kind: 'jack', instrumentId: instrument.id, jack: t.name }, point, d };
    }
  }
  if (jack !== undefined) return { seat: jack.seat, point: jack.point };

  let lead: (SeatHit & { d: number }) | undefined;
  for (let i = doc.parts.length - 1; i >= 0; i -= 1) {
    const part = doc.parts[i]!;
    for (const [terminal, point] of Object.entries(leadWorld(part))) {
      const d = distance(point, world);
      if (d <= radius && (lead === undefined || d < lead.d))
        lead = { seat: { kind: 'terminal', partId: part.id, terminal }, point, d };
    }
  }
  const hole = holeAt(doc, world, radius);
  if (hole === undefined)
    return lead === undefined ? undefined : { seat: lead.seat, point: lead.point };
  const holeHit: SeatHit = {
    seat: { kind: 'hole', boardId: hole.boardId, hole: hole.hole },
    point: hole.point,
  };
  if (lead !== undefined && lead.d <= distance(hole.point, world) + 1e-6)
    return { seat: lead.seat, point: lead.point };
  return holeHit;
}

const ARC_SAMPLES = 12;

/**
 * The shape of a wire as a line of points, from end to end. With no bends the wire bows upward in an arc, as a
 * jumper does when it is pushed into two holes. Bends make it a line through them. The same points are used to draw
 * the wire, to hit-test it and to measure its length, so the three cannot disagree.
 */
export function wirePolyline(doc: BenchDocument, wire: Wire): Point[] {
  const a = seatPoint(doc, wire.a);
  const b = seatPoint(doc, wire.b);
  if (a === undefined || b === undefined) return [];
  if (wire.route.length > 0) return [a, ...wire.route, b];
  const length = distance(a, b);
  if (length < 1e-9) return [a, b];
  const sag = Math.min(length * 0.15, 14);
  let nx = (b.y - a.y) / length;
  let ny = -(b.x - a.x) / length;
  if (ny > 0 || (ny === 0 && nx < 0)) {
    nx = -nx;
    ny = -ny;
  }
  const control = { x: (a.x + b.x) / 2 + nx * sag * 2, y: (a.y + b.y) / 2 + ny * sag * 2 };
  const points: Point[] = [];
  for (let i = 0; i <= ARC_SAMPLES; i += 1) {
    const t = i / ARC_SAMPLES;
    const u = 1 - t;
    points.push({
      x: u * u * a.x + 2 * u * t * control.x + t * t * b.x,
      y: u * u * a.y + 2 * u * t * control.y + t * t * b.y,
    });
  }
  return points;
}

export function polylineLength(points: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) total += distance(points[i - 1]!, points[i]!);
  return total;
}

/** The lengths a kind of wire comes in: jumpers are short, the leads of an instrument are long. */
export const lengthsOf = (kind: string): readonly number[] =>
  kind === 'mm' ? WIRE_LENGTHS : LEAD_LENGTHS;

/** The smallest wire of this kind in the tray that is long enough, or undefined when none is. */
export function wireLengthFor(length: number, kind: string = 'mm'): number | undefined {
  return lengthsOf(kind).find((l) => l >= length);
}

/** The distance from a point to the nearest point of a line of points. */
export function distanceToPolyline(points: readonly Point[], p: Point): number {
  let best = Infinity;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t =
      len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    best = Math.min(best, distance(p, { x: a.x + t * dx, y: a.y + t * dy }));
  }
  return best;
}

export function polylineBounds(
  points: readonly Point[],
): { x: number; y: number; w: number; h: number } | undefined {
  if (points.length === 0) return undefined;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

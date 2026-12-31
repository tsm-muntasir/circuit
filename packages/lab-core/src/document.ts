import { resolvePlaceable } from './library/index.ts';
import { findBreadboardModel, boardSize, parseHoleId } from './breadboard.ts';
import { CATALOGUE, checkParam, defaultParams, objectDef } from './catalogue.ts';
import type { ObjectDef } from './catalogue.ts';
import { boundsOf, isRotation, rectContains, rotateVector, turn } from './geometry.ts';
import type { Point, Rect, Rotation, Size } from './geometry.ts';
import {
  boardModelOf,
  distanceToPolyline,
  holeWorld,
  isOccupied,
  lengthsOf,
  occupiedHoles,
  polylineBounds,
  polylineLength,
  seatPoint,
  seatedPosition,
  trySeat,
  wireLengthFor,
  wirePolyline,
} from './placement.ts';

/**
 * The bench document: everything that is saved (docs/virtual-lab/04 section 2.1). Positions, rotations and values say
 * where things are drawn. What is connected to what is said only by seatings: the holes a part's leads are in and the
 * seats of a wire's ends. Nothing here is connected because it is near.
 */

export const BENCH_SCHEMA_VERSION = 1;

/** The table is 1.2 m by 0.7 m. Its centre is the origin. */
export const TABLE: Rect = { x: -600, y: -350, w: 1200, h: 700 };

export const MAX_PARTS = 300;
export const MAX_INSTRUMENTS = 12;
export const MAX_BOARDS = 4;
export const MAX_WIRES = 600;
export const MAX_REF_LENGTH = 16;
export const MAX_NAME_LENGTH = 120;

export type ParamValue = number | string | boolean;

export interface PlacedBoard {
  id: string;
  model: string;
  x: number;
  y: number;
  rotation: Rotation;
}

/** The holes a part's leads are in: lead name to hole of the board. A part has all its leads in holes or none. */
export interface PartSeating {
  boardId: string;
  holes: Record<string, string>;
}

export interface PlacedPart {
  id: string;
  type: string;
  ref: string;
  x: number;
  y: number;
  rotation: Rotation;
  params: Record<string, ParamValue>;
  /** Absent when the part is not on a breadboard. Documents from before the breadboard had no seatings. */
  seating?: PartSeating;
}

/** An instrument keeps its front-panel settings in `panel`. Empty until the instruments get behaviour (Phase 4). */
export interface PlacedInstrument {
  id: string;
  type: string;
  ref: string;
  x: number;
  y: number;
  rotation: Rotation;
  panel: Record<string, ParamValue>;
}

export type Seat =
  | { kind: 'hole'; boardId: string; hole: string }
  | { kind: 'jack'; instrumentId: string; jack: string }
  | { kind: 'terminal'; partId: string; terminal: string }
  | { kind: 'free'; x: number; y: number };

export type WireColour = 'red' | 'black' | 'yellow' | 'green' | 'blue' | 'white';
export const WIRE_COLOURS: readonly WireColour[] = [
  'red',
  'black',
  'yellow',
  'green',
  'blue',
  'white',
];

export interface Wire {
  id: string;
  kind: 'mm' | 'mf' | 'ff' | 'banana' | 'alligator';
  colour: WireColour;
  /** The length of the wire taken from the tray, in millimetres: the smallest standard length that reaches. */
  length: number;
  a: Seat;
  b: Seat;
  /** Bends, in order from `a` to `b`. Where the wire runs: drawn that way, and it makes no connection. */
  route: Point[];
}

export interface BenchSettings {
  mode: 'learning' | 'assessment';
  toleranceMode: 'nominal' | 'sampled';
  contactResistance: number;
  damage: boolean;
  instrumentAccuracy: boolean;
}

/** One reading written into the observation table: what the display showed, and the value behind it. */
export interface Observation {
  task: string;
  /** The value as the display showed it, in volts, amperes or ohms. */
  value: number;
  /** The digits and unit as they were on the display. */
  text: string;
  unit: string;
  /** The reference of the instrument it was read from. */
  instrument: string;
  /** What the reading was expected to be when it was taken, for an experiment whose expected value follows the values the student has set. */
  expected?: number;
}

/** What the student has done in the experiment the bench belongs to. */
export interface ExperimentState {
  slug: string;
  records: Observation[];
  /** The answers to the questions, by question id. */
  answers: Record<string, string>;
  conclusion: string;
  /**
   * The mistakes the bench showed while it was in assessment mode, each noted once (`code:objects`). They are noted by the
   * application as the bench is solved, not by an edit of the student's, and they are what the assessment counts.
   */
  mistakes?: Record<string, number>;
  /** The result of handing the experiment in. The bench cannot be changed after it. */
  submission?: Submission;
}

export interface Submission {
  /** When it was handed in. */
  at: string;
  score: number;
  max: number;
}

export const MAX_MISTAKES = 100;

export const MAX_OBSERVATIONS = 200;
export const MAX_ANSWERS = 50;
export const MAX_ANSWER_LENGTH = 2000;
export const MAX_CONCLUSION_LENGTH = 4000;

export interface BenchDocument {
  schemaVersion: typeof BENCH_SCHEMA_VERSION;
  id: string;
  meta: { name: string; createdAt: string; modifiedAt: string; experiment?: string };
  seed: number;
  settings: BenchSettings;
  boards: PlacedBoard[];
  parts: PlacedPart[];
  instruments: PlacedInstrument[];
  wires: Wire[];
  /** Present when the bench was started from an experiment. */
  experiment?: ExperimentState;
}

export type ObjectKind = 'board' | 'part' | 'instrument' | 'wire';

export interface ObjectRef {
  kind: ObjectKind;
  id: string;
}

export const sameRef = (a: ObjectRef, b: ObjectRef): boolean => a.kind === b.kind && a.id === b.id;
export const refKey = (r: ObjectRef): string => `${r.kind}:${r.id}`;
export const includesRef = (list: readonly ObjectRef[], r: ObjectRef): boolean =>
  list.some((x) => sameRef(x, r));

export const DEFAULT_SETTINGS: BenchSettings = {
  mode: 'learning',
  toleranceMode: 'nominal',
  contactResistance: 0,
  damage: true,
  instrumentAccuracy: false,
};

/**
 * A new bench: the table with one full-size breadboard in the middle. The board's y puts its rows on the half-pitch
 * grid that things snap to, so a part dropped on the grid lines up with the holes. `now` and `id` come from the caller.
 */
export function createBench(id: string, name: string, now: string, seed = 1): BenchDocument {
  return {
    schemaVersion: BENCH_SCHEMA_VERSION,
    id,
    meta: { name, createdAt: now, modifiedAt: now },
    seed,
    settings: { ...DEFAULT_SETTINGS },
    boards: [{ id: 'b1', model: 'bb-830', x: 0, y: 38.1, rotation: 0 }],
    parts: [],
    instruments: [],
    wires: [],
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Looking things up

type AnyObject = PlacedBoard | PlacedPart | PlacedInstrument | Wire;

export function findObject(doc: BenchDocument, ref: ObjectRef): AnyObject | undefined {
  const list: readonly { id: string }[] =
    ref.kind === 'board'
      ? doc.boards
      : ref.kind === 'part'
        ? doc.parts
        : ref.kind === 'instrument'
          ? doc.instruments
          : doc.wires;
  return list.find((o) => o.id === ref.id) as AnyObject | undefined;
}

/** Everything on the bench, bottom first: boards, instruments, parts, then wires, which lie over all of them. */
export function allRefs(doc: BenchDocument): ObjectRef[] {
  return [
    ...doc.boards.map((b) => ({ kind: 'board' as const, id: b.id })),
    ...doc.instruments.map((i) => ({ kind: 'instrument' as const, id: i.id })),
    ...doc.parts.map((p) => ({ kind: 'part' as const, id: p.id })),
    ...doc.wires.map((w) => ({ kind: 'wire' as const, id: w.id })),
  ];
}

export function sizeOf(doc: BenchDocument, ref: ObjectRef): { w: number; h: number } | undefined {
  const o = findObject(doc, ref);
  if (o === undefined || ref.kind === 'wire') return undefined;
  if (ref.kind === 'board') {
    const model = findBreadboardModel((o as PlacedBoard).model);
    return model === undefined ? undefined : boardSize(model);
  }
  return objectDef((o as PlacedPart).type)?.size;
}

/** The box an object covers on the bench. */
/** The smallest view of the bench that `contentRect` gives, in millimetres. */
export const MIN_VIEW: Size = { w: 360, h: 240 };

/**
 * The part of the table to show when the bench is fitted to the window: everything that is on it, with a margin,
 * and never less than `minimum`, so that a bench with a single breadboard is shown large and not as a speck. It is
 * kept on the table.
 */
export function contentRect(doc: BenchDocument, minimum: Size = MIN_VIEW, margin = 30): Rect {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const ref of allRefs(doc)) {
    if (ref.kind === 'wire') continue;
    const b = boundsOfRef(doc, ref);
    if (b === undefined) continue;
    left = Math.min(left, b.x);
    top = Math.min(top, b.y);
    right = Math.max(right, b.x + b.w);
    bottom = Math.max(bottom, b.y + b.h);
  }
  if (left === Infinity) {
    left = -minimum.w / 2;
    top = -minimum.h / 2;
    right = minimum.w / 2;
    bottom = minimum.h / 2;
  }
  const w = Math.min(TABLE.w, Math.max(minimum.w, right - left + 2 * margin));
  const h = Math.min(TABLE.h, Math.max(minimum.h, bottom - top + 2 * margin));
  const x = Math.min(TABLE.x + TABLE.w - w, Math.max(TABLE.x, (left + right) / 2 - w / 2));
  const y = Math.min(TABLE.y + TABLE.h - h, Math.max(TABLE.y, (top + bottom) / 2 - h / 2));
  return { x, y, w, h };
}

export function boundsOfRef(doc: BenchDocument, ref: ObjectRef): Rect | undefined {
  const o = findObject(doc, ref);
  if (o === undefined) return undefined;
  if (ref.kind === 'wire') return polylineBounds(wirePolyline(doc, o as Wire));
  const size = sizeOf(doc, ref);
  if (size === undefined) return undefined;
  const placed = o as PlacedBoard | PlacedPart | PlacedInstrument;
  return boundsOf({ x: placed.x, y: placed.y }, placed.rotation, size);
}

export function stackOrder(doc: BenchDocument): ObjectRef[] {
  return allRefs(doc);
}

/** How close, in millimetres, a point must be to a wire's line to hit it. */
export const WIRE_HIT = 1.4;

/**
 * What goes with a board when it moves: the parts seated in it and the wires with both ends in it. Used to show them
 * moving along while the board is dragged. (When the move is made the edit carries them itself.)
 */
export function dependentsOf(doc: BenchDocument, refs: readonly ObjectRef[]): ObjectRef[] {
  const boards = new Set(refs.filter((r) => r.kind === 'board').map((r) => r.id));
  if (boards.size === 0) return [];
  const out: ObjectRef[] = [];
  for (const p of doc.parts) {
    if (
      p.seating !== undefined &&
      boards.has(p.seating.boardId) &&
      !includesRef(refs, { kind: 'part', id: p.id })
    ) {
      out.push({ kind: 'part', id: p.id });
    }
  }
  for (const w of doc.wires) {
    if (
      w.a.kind === 'hole' &&
      w.b.kind === 'hole' &&
      w.a.boardId === w.b.boardId &&
      boards.has(w.a.boardId)
    ) {
      out.push({ kind: 'wire', id: w.id });
    }
  }
  return out;
}

/** The top-most object under a point. A wire lies over everything, so it is tried first. */
export function hitTest(
  doc: BenchDocument,
  p: Point,
  wireTolerance: number = WIRE_HIT,
): ObjectRef | undefined {
  for (let i = doc.wires.length - 1; i >= 0; i -= 1) {
    const w = doc.wires[i]!;
    if (distanceToPolyline(wirePolyline(doc, w), p) <= wireTolerance)
      return { kind: 'wire', id: w.id };
  }
  const order = allRefs(doc).filter((r) => r.kind !== 'wire');
  for (let i = order.length - 1; i >= 0; i -= 1) {
    const r = boundsOfRef(doc, order[i]!);
    if (r !== undefined && rectContains(r, p)) return order[i];
  }
  return undefined;
}

/** Objects whose box meets the rectangle. */
export function objectsInRect(doc: BenchDocument, rect: Rect): ObjectRef[] {
  return allRefs(doc).filter((ref) => {
    const r = boundsOfRef(doc, ref);
    return (
      r !== undefined &&
      r.x <= rect.x + rect.w &&
      rect.x <= r.x + r.w &&
      r.y <= rect.y + rect.h &&
      rect.y <= r.y + r.h
    );
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Edits

/**
 * Ways to line objects up, measured on the centres of the objects: to the smallest or largest x or y of the group, to
 * the middle of the group, or spread so the gaps between centres are equal (the two outermost stay where they are).
 */
export type AlignHow =
  'left' | 'right' | 'top' | 'bottom' | 'centre-x' | 'centre-y' | 'spread-x' | 'spread-y';

export const ALIGN_HOWS: readonly AlignHow[] = [
  'left',
  'right',
  'top',
  'bottom',
  'centre-x',
  'centre-y',
  'spread-x',
  'spread-y',
];

/** The fewest objects each way of lining up makes sense for: spreading needs a middle one to move. */
export const alignMinimum = (how: AlignHow): number => (how.startsWith('spread') ? 3 : 2);

export type Edit =
  | { type: 'add'; objectType: string; x: number; y: number; rotation?: Rotation }
  | { type: 'addBoard'; model: string; x: number; y: number }
  | { type: 'move'; targets: readonly ObjectRef[]; dx: number; dy: number }
  | { type: 'align'; targets: readonly ObjectRef[]; how: AlignHow }
  | { type: 'setPosition'; target: ObjectRef; x: number; y: number }
  | { type: 'rotate'; targets: readonly ObjectRef[]; delta: number }
  | { type: 'delete'; targets: readonly ObjectRef[] }
  | { type: 'duplicate'; targets: readonly ObjectRef[]; dx: number; dy: number }
  | { type: 'setParam'; target: ObjectRef; key: string; value: unknown }
  | { type: 'setRef'; target: ObjectRef; ref: string }
  | { type: 'setBoardModel'; id: string; model: string }
  | { type: 'seatPart'; partId: string; boardId: string; hole: string }
  | { type: 'addWire'; a: Seat; b: Seat; colour: WireColour; route?: readonly Point[] }
  | { type: 'moveWireEnd'; id: string; end: 'a' | 'b'; to: Seat }
  | { type: 'setWireColour'; id: string; colour: WireColour }
  | {
      type: 'setSetting';
      key: 'toleranceMode' | 'contactResistance' | 'instrumentAccuracy' | 'damage' | 'mode';
      value: unknown;
    }
  | { type: 'submit'; at: string; score: number; max: number }
  | { type: 'setExperiment'; slug: string | null }
  | { type: 'record'; observation: Observation }
  | { type: 'clearRecord'; task: string }
  | { type: 'setAnswer'; id: string; text: string }
  | { type: 'setConclusion'; text: string }
  | { type: 'rename'; name: string }
  | { type: 'reset'; id: string; now: string };

/** Why an edit was refused. The UI turns each into a sentence from the message catalogue. */
export type EditError =
  | 'submitted'
  | 'unknown-type'
  | 'unknown-object'
  | 'too-many-parts'
  | 'too-many-instruments'
  | 'too-many-boards'
  | 'too-many-wires'
  | 'bad-value'
  | 'bad-reference'
  | 'duplicate-reference'
  | 'unknown-model'
  | 'bad-seat'
  | 'hole-occupied'
  | 'same-hole'
  | 'wire-too-long'
  | 'cannot-seat'
  | 'not-seatable'
  | 'board-in-use';

/** Something that happened that is not an error but that a person should be told. */
export interface EditNotice {
  code: 'not-seated';
  /** The reference of the part that was put over a board and did not go into the holes. */
  ref: string;
}

export interface EditResult {
  doc: BenchDocument;
  /** Objects the edit made, so the caller can select them. */
  created: ObjectRef[];
  error?: EditError;
  notices?: EditNotice[];
}

const refuse = (doc: BenchDocument, error: EditError): EditResult => ({ doc, created: [], error });

function nextId(doc: BenchDocument, prefix: string): string {
  let max = 0;
  const all = [...doc.boards, ...doc.parts, ...doc.instruments, ...doc.wires].map((o) => o.id);
  for (const id of all) {
    if (id.startsWith(prefix)) {
      const n = Number(id.slice(prefix.length));
      if (Number.isInteger(n) && n > max) max = n;
    }
  }
  return `${prefix}${max + 1}`;
}

/** The next free reference designator for a type: R1, R2, ... Numbers freed by a delete are used again. */
export function nextRef(doc: BenchDocument, def: ObjectDef): string {
  const used = new Set([...doc.parts, ...doc.instruments].map((o) => o.ref));
  for (let n = 1; ; n += 1) {
    const candidate = `${def.refPrefix}${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

export function clampToTable(p: Point): Point {
  return {
    x: Math.min(TABLE.x + TABLE.w, Math.max(TABLE.x, p.x)),
    y: Math.min(TABLE.y + TABLE.h, Math.max(TABLE.y, p.y)),
  };
}

const withoutSeating = (p: PlacedPart): PlacedPart => {
  const { seating: _gone, ...rest } = p;
  void _gone;
  return rest;
};

const replacePart = (doc: BenchDocument, part: PlacedPart): BenchDocument => ({
  ...doc,
  parts: doc.parts.map((p) => (p.id === part.id ? part : p)),
});

/** Put a part where its position says, into holes if its leads are over free holes. Reports a part left half over a board. */
function reseat(doc: BenchDocument, part: PlacedPart, notices: EditNotice[]): BenchDocument {
  const result = trySeat(doc, part);
  if (result.blocked) notices.push({ code: 'not-seated', ref: part.ref });
  return replacePart(doc, result.part);
}

/** After a board has moved or turned, every part seated in it follows, with its leads still in the same holes. */
function followBoards(doc: BenchDocument, moved: ReadonlySet<string>): BenchDocument {
  return {
    ...doc,
    parts: doc.parts.map((p) => {
      if (p.seating === undefined || !moved.has(p.seating.boardId)) return p;
      const at = seatedPosition(doc, p);
      return at === undefined ? p : { ...p, x: at.x, y: at.y };
    }),
  };
}

/** The hole a wire end sits in, as a key, for every wire on a board. */
const onBoard = (s: Seat, boardId: string): boolean => s.kind === 'hole' && s.boardId === boardId;

function checkWireSeat(
  doc: BenchDocument,
  seat: Seat,
  used: ReadonlySet<string>,
): EditError | undefined {
  switch (seat.kind) {
    case 'free':
      return Number.isFinite(seat.x) && Number.isFinite(seat.y) ? undefined : 'bad-seat';
    case 'hole': {
      const board = doc.boards.find((b) => b.id === seat.boardId);
      const model = board === undefined ? undefined : boardModelOf(board);
      if (model === undefined || parseHoleId(model, seat.hole) === undefined) return 'bad-seat';
      return isOccupied(used, seat.boardId, seat.hole) ? 'hole-occupied' : undefined;
    }
    case 'terminal': {
      // A clip on a lead. It does not use a hole, so any number of clips can be on one lead.
      const part = doc.parts.find((p) => p.id === seat.partId);
      return objectDef(part?.type ?? '')?.terminals.some((t) => t.name === seat.terminal) === true
        ? undefined
        : 'bad-seat';
    }
    case 'jack': {
      // A binding post or a socket takes a plug. Posts take more than one, as real ones do.
      const instrument = doc.instruments.find((i) => i.id === seat.instrumentId);
      return objectDef(instrument?.type ?? '')?.terminals.some((t) => t.name === seat.jack) === true
        ? undefined
        : 'bad-seat';
    }
  }
}

function sameSeat(a: Seat, b: Seat): boolean {
  switch (a.kind) {
    case 'hole':
      return b.kind === 'hole' && a.boardId === b.boardId && a.hole === b.hole;
    case 'terminal':
      return b.kind === 'terminal' && a.partId === b.partId && a.terminal === b.terminal;
    case 'jack':
      return b.kind === 'jack' && a.instrumentId === b.instrumentId && a.jack === b.jack;
    case 'free':
      return false;
  }
}

/**
 * What kind of wire joins two seats. A clip on a lead makes it an alligator lead, a plug in an instrument's jack a
 * banana lead, and two holes a jumper. A loose end does not change what the other end is.
 */
export function wireKindOf(a: Seat, b: Seat): Wire['kind'] {
  const kinds = [a.kind, b.kind];
  if (kinds.includes('terminal')) return 'alligator';
  if (kinds.includes('jack')) return 'banana';
  return 'mm';
}

/**
 * The wire with its kind and its length set from its ends: the smallest length of its kind that reaches. With
 * `keep`, a wire that is already long enough stays as long as it is, since a lead does not get shorter.
 */
function sizedWire(doc: BenchDocument, wire: Wire, keep = false): Wire | undefined {
  const kind = wireKindOf(wire.a, wire.b);
  const needed = wireLengthFor(polylineLength(wirePolyline(doc, wire)), kind);
  if (needed === undefined) return undefined;
  const stays = keep && wire.kind === kind && lengthsOf(kind).includes(wire.length);
  return { ...wire, kind, length: stays ? Math.max(wire.length, needed) : needed };
}

/**
 * After things moved, a wire that now has to reach further needs a longer one. When there is none, the move cannot be
 * made. A wire that was already stretched before the move does not stop moves that do not stretch it more.
 */
function regrownWires(before: BenchDocument, after: BenchDocument): Wire[] | undefined {
  const out: Wire[] = [];
  for (const wire of after.wires) {
    const was = before.wires.find((w) => w.id === wire.id);
    const now = polylineLength(wirePolyline(after, wire));
    const earlier = was === undefined ? 0 : polylineLength(wirePolyline(before, was));
    if (now <= wire.length || now <= earlier + 1e-6) {
      out.push(wire);
      continue;
    }
    const grown = sizedWire(after, wire, true);
    if (grown === undefined) return undefined;
    out.push(grown);
  }
  return out;
}

/**
 * Apply one edit. Pure: the same document and edit give the same result. An edit that cannot be applied returns the
 * document unchanged with an `error`; it never throws on bad input.
 */
export function applyEdit(doc: BenchDocument, edit: Edit): EditResult {
  const notices: EditNotice[] = [];
  const done = (next: BenchDocument, created: ObjectRef[] = []): EditResult => ({
    doc: next,
    created,
    ...(notices.length > 0 && { notices }),
  });
  // An experiment that has been handed in is the record of what was done, so it is not changed.
  if (
    doc.experiment?.submission !== undefined &&
    edit.type !== 'setExperiment' &&
    edit.type !== 'reset' &&
    edit.type !== 'rename'
  )
    return refuse(doc, 'submitted');

  switch (edit.type) {
    case 'add': {
      // A name is a library entry (an LM741) or a type of the catalogue. An entry brings the settings it is placed with.
      const placeable = resolvePlaceable(edit.objectType);
      const def = placeable === undefined ? undefined : objectDef(placeable.type);
      if (placeable === undefined || def === undefined) return refuse(doc, 'unknown-type');
      const preset = Object.fromEntries(
        Object.entries(placeable.preset).filter(
          ([key, value]) => checkParam(def, key, value) !== undefined,
        ),
      );
      const at = clampToTable({ x: edit.x, y: edit.y });
      const rotation = edit.rotation !== undefined && isRotation(edit.rotation) ? edit.rotation : 0;
      if (def.kind === 'part') {
        if (doc.parts.length >= MAX_PARTS) return refuse(doc, 'too-many-parts');
        const part: PlacedPart = {
          id: nextId(doc, 'p'),
          type: def.type,
          ref: nextRef(doc, def),
          x: at.x,
          y: at.y,
          rotation,
          params: { ...defaultParams(def), ...preset },
        };
        const next = reseat({ ...doc, parts: [...doc.parts, part] }, part, notices);
        return done(next, [{ kind: 'part', id: part.id }]);
      }
      if (doc.instruments.length >= MAX_INSTRUMENTS) return refuse(doc, 'too-many-instruments');
      const instrument: PlacedInstrument = {
        id: nextId(doc, 'i'),
        type: def.type,
        ref: nextRef(doc, def),
        x: at.x,
        y: at.y,
        rotation,
        panel: { ...defaultParams(def), ...preset },
      };
      return done({ ...doc, instruments: [...doc.instruments, instrument] }, [
        { kind: 'instrument', id: instrument.id },
      ]);
    }

    case 'addBoard': {
      if (findBreadboardModel(edit.model) === undefined) return refuse(doc, 'unknown-model');
      if (doc.boards.length >= MAX_BOARDS) return refuse(doc, 'too-many-boards');
      const at = clampToTable({ x: edit.x, y: edit.y });
      const board: PlacedBoard = {
        id: nextId(doc, 'b'),
        model: edit.model,
        x: at.x,
        y: at.y,
        rotation: 0,
      };
      return done({ ...doc, boards: [...doc.boards, board] }, [{ kind: 'board', id: board.id }]);
    }

    case 'move': {
      const targets = edit.targets.filter((t) => t.kind !== 'wire');
      if (targets.some((t) => findObject(doc, t) === undefined))
        return refuse(doc, 'unknown-object');
      const has = (kind: ObjectKind, id: string): boolean =>
        targets.some((t) => t.kind === kind && t.id === id);
      const delta = new Map<string, { dx: number; dy: number }>();
      const boards = doc.boards.map((b) => {
        if (!has('board', b.id)) return b;
        const at = clampToTable({ x: b.x + edit.dx, y: b.y + edit.dy });
        delta.set(b.id, { dx: at.x - b.x, dy: at.y - b.y });
        return { ...b, ...at };
      });
      let next: BenchDocument = {
        ...doc,
        boards,
        instruments: doc.instruments.map((i) =>
          has('instrument', i.id)
            ? { ...i, ...clampToTable({ x: i.x + edit.dx, y: i.y + edit.dy }) }
            : i,
        ),
        parts: doc.parts.map((p) =>
          has('part', p.id) ? { ...p, ...clampToTable({ x: p.x + edit.dx, y: p.y + edit.dy }) } : p,
        ),
        // A wire with both ends in a board that moves takes its bends along.
        wires: doc.wires.map((w) => {
          if (w.a.kind !== 'hole' || w.b.kind !== 'hole' || w.a.boardId !== w.b.boardId) return w;
          const d = delta.get(w.a.boardId);
          return d === undefined
            ? w
            : { ...w, route: w.route.map((r) => ({ x: r.x + d.dx, y: r.y + d.dy })) };
        }),
      };
      const moved = new Set(delta.keys());
      next = followBoards(next, moved);
      // A part that was moved by itself goes into the holes it is now over, or comes out of the ones it left.
      for (const p of next.parts) {
        if (has('part', p.id) && !(p.seating !== undefined && moved.has(p.seating.boardId))) {
          next = reseat(next, p, notices);
        }
      }
      const wires = regrownWires(doc, next);
      return wires === undefined ? refuse(doc, 'wire-too-long') : done({ ...next, wires });
    }

    case 'align': {
      const movable = edit.targets.filter((t) => t.kind !== 'wire');
      const found = movable.map((t) => ({ ref: t, o: findObject(doc, t) }));
      if (found.some((f) => f.o === undefined)) return refuse(doc, 'unknown-object');
      if (movable.length < alignMinimum(edit.how)) return refuse(doc, 'bad-value');
      const items = found.map((f) => {
        const o = f.o as PlacedBoard | PlacedPart | PlacedInstrument;
        return { ref: f.ref, x: o.x, y: o.y };
      });
      const horizontal = edit.how.endsWith('x') || edit.how === 'left' || edit.how === 'right';
      const key = horizontal ? 'x' : 'y';
      const values = items.map((i) => i[key]);
      const lo = Math.min(...values);
      const hi = Math.max(...values);
      const target = new Map<string, number>();
      const idOf = (r: ObjectRef): string => `${r.kind}:${r.id}`;
      if (edit.how.startsWith('spread')) {
        const sorted = [...items].sort((a, b) => a[key] - b[key]);
        sorted.forEach((it, n) =>
          target.set(idOf(it.ref), lo + ((hi - lo) * n) / (sorted.length - 1)),
        );
      } else {
        const to =
          edit.how === 'left' || edit.how === 'top'
            ? lo
            : edit.how === 'right' || edit.how === 'bottom'
              ? hi
              : (lo + hi) / 2;
        for (const it of items) target.set(idOf(it.ref), to);
      }
      let next = doc;
      for (const it of items) {
        const d = (target.get(idOf(it.ref)) ?? it[key]) - it[key];
        if (d === 0) continue;
        const result = applyEdit(next, {
          type: 'move',
          targets: [it.ref],
          dx: horizontal ? d : 0,
          dy: horizontal ? 0 : d,
        });
        if (result.error !== undefined) return refuse(doc, result.error);
        notices.push(...(result.notices ?? []));
        next = result.doc;
      }
      return done(next);
    }

    case 'setPosition': {
      const target = findObject(doc, edit.target);
      if (target === undefined || edit.target.kind === 'wire') return refuse(doc, 'unknown-object');
      if (!Number.isFinite(edit.x) || !Number.isFinite(edit.y)) return refuse(doc, 'bad-value');
      const at = clampToTable({ x: edit.x, y: edit.y });
      const placed = target as PlacedBoard | PlacedPart | PlacedInstrument;
      return applyEdit(doc, {
        type: 'move',
        targets: [edit.target],
        dx: at.x - placed.x,
        dy: at.y - placed.y,
      });
    }

    case 'rotate': {
      const targets = edit.targets.filter((t) => t.kind !== 'wire');
      if (targets.some((t) => findObject(doc, t) === undefined))
        return refuse(doc, 'unknown-object');
      const has = (kind: ObjectKind, id: string): boolean =>
        targets.some((t) => t.kind === kind && t.id === id);
      const turned = new Map<string, PlacedBoard>();
      const boards = doc.boards.map((b) => {
        if (!has('board', b.id)) return b;
        const next = { ...b, rotation: turn(b.rotation, edit.delta) };
        turned.set(b.id, b);
        return next;
      });
      const actual = turn(0, edit.delta);
      let next: BenchDocument = {
        ...doc,
        boards,
        instruments: doc.instruments.map((i) =>
          has('instrument', i.id) ? { ...i, rotation: turn(i.rotation, edit.delta) } : i,
        ),
        parts: doc.parts.map((p) => {
          if (p.seating !== undefined && turned.has(p.seating.boardId)) {
            // Carried round with its board: its leads stay in their holes.
            return { ...p, rotation: turn(p.rotation, edit.delta) };
          }
          return has('part', p.id) ? { ...p, rotation: turn(p.rotation, edit.delta) } : p;
        }),
        wires: doc.wires.map((w) => {
          if (w.a.kind !== 'hole' || w.b.kind !== 'hole' || w.a.boardId !== w.b.boardId) return w;
          const old = turned.get(w.a.boardId);
          if (old === undefined) return w;
          return {
            ...w,
            route: w.route.map((r) => {
              const v = rotateVector({ x: r.x - old.x, y: r.y - old.y }, actual);
              return { x: old.x + v.x, y: old.y + v.y };
            }),
          };
        }),
      };
      next = followBoards(next, new Set(turned.keys()));
      for (const p of next.parts) {
        if (has('part', p.id) && !(p.seating !== undefined && turned.has(p.seating.boardId))) {
          next = reseat(next, p, notices);
        }
      }
      const wires = regrownWires(doc, next);
      return wires === undefined ? refuse(doc, 'wire-too-long') : done({ ...next, wires });
    }

    case 'delete': {
      const has = (kind: ObjectKind, id: string): boolean =>
        edit.targets.some((t) => t.kind === kind && t.id === id);
      // A wire whose end was in something that goes is not deleted with it: the end comes out and hangs free.
      const freed = (s: Seat): Seat => {
        const gone =
          (s.kind === 'hole' && has('board', s.boardId)) ||
          (s.kind === 'terminal' && has('part', s.partId)) ||
          (s.kind === 'jack' && has('instrument', s.instrumentId));
        if (!gone) return s;
        const at = seatPoint(doc, s);
        return at === undefined ? s : { kind: 'free', x: at.x, y: at.y };
      };
      return done({
        ...doc,
        boards: doc.boards.filter((o) => !has('board', o.id)),
        parts: doc.parts
          .filter((o) => !has('part', o.id))
          .map((p) =>
            p.seating !== undefined && has('board', p.seating.boardId) ? withoutSeating(p) : p,
          ),
        instruments: doc.instruments.filter((o) => !has('instrument', o.id)),
        wires: doc.wires
          .filter((w) => !has('wire', w.id))
          .map((w) => {
            const a = freed(w.a);
            const b = freed(w.b);
            return { ...w, a, b, kind: wireKindOf(a, b) };
          }),
      });
    }

    case 'duplicate': {
      let working = doc;
      const created: ObjectRef[] = [];
      for (const target of edit.targets.filter((t) => t.kind !== 'wire')) {
        const source = findObject(working, target);
        if (source === undefined) return refuse(doc, 'unknown-object');
        const placed = source as PlacedBoard | PlacedPart | PlacedInstrument;
        const at = { x: placed.x + edit.dx, y: placed.y + edit.dy };
        let result: EditResult;
        if (target.kind === 'board') {
          result = applyEdit(working, {
            type: 'addBoard',
            model: (source as PlacedBoard).model,
            x: at.x,
            y: at.y,
          });
        } else {
          result = applyEdit(working, {
            type: 'add',
            objectType: (source as PlacedPart).type,
            x: at.x,
            y: at.y,
            rotation: placed.rotation,
          });
          // Copy the values too.
          const made = result.created[0];
          if (made !== undefined && target.kind === 'part') {
            result = {
              ...result,
              doc: {
                ...result.doc,
                parts: result.doc.parts.map((p) =>
                  p.id === made.id ? { ...p, params: { ...(source as PlacedPart).params } } : p,
                ),
              },
            };
          } else if (made !== undefined) {
            result = {
              ...result,
              doc: {
                ...result.doc,
                instruments: result.doc.instruments.map((i) =>
                  i.id === made.id ? { ...i, panel: { ...(source as PlacedInstrument).panel } } : i,
                ),
              },
            };
          }
        }
        if (result.error !== undefined) return refuse(doc, result.error);
        working = result.doc;
        created.push(...result.created);
        notices.push(...(result.notices ?? []));
      }
      return done(working, created);
    }

    case 'setParam': {
      if (edit.target.kind === 'instrument') {
        const instrument = doc.instruments.find((i) => i.id === edit.target.id);
        if (instrument === undefined) return refuse(doc, 'unknown-object');
        const panelDef = objectDef(instrument.type);
        const panelValue =
          panelDef === undefined ? undefined : checkParam(panelDef, edit.key, edit.value);
        if (panelValue === undefined) return refuse(doc, 'bad-value');
        return done({
          ...doc,
          instruments: doc.instruments.map((i) =>
            i.id === instrument.id ? { ...i, panel: { ...i.panel, [edit.key]: panelValue } } : i,
          ),
        });
      }
      if (edit.target.kind !== 'part') return refuse(doc, 'unknown-object');
      const part = doc.parts.find((p) => p.id === edit.target.id);
      if (part === undefined) return refuse(doc, 'unknown-object');
      const def = objectDef(part.type);
      const value = def === undefined ? undefined : checkParam(def, edit.key, edit.value);
      if (value === undefined) return refuse(doc, 'bad-value');
      return done(replacePart(doc, { ...part, params: { ...part.params, [edit.key]: value } }));
    }

    case 'setRef': {
      const ref = edit.ref.trim();
      if (ref === '' || ref.length > MAX_REF_LENGTH || /\s/.test(ref))
        return refuse(doc, 'bad-reference');
      const target = findObject(doc, edit.target);
      if (target === undefined || edit.target.kind === 'board' || edit.target.kind === 'wire') {
        return refuse(doc, 'unknown-object');
      }
      const taken = [...doc.parts, ...doc.instruments].some(
        (o) => o.ref === ref && !(o.id === edit.target.id),
      );
      if (taken) return refuse(doc, 'duplicate-reference');
      return done(
        edit.target.kind === 'part'
          ? { ...doc, parts: doc.parts.map((p) => (p.id === edit.target.id ? { ...p, ref } : p)) }
          : {
              ...doc,
              instruments: doc.instruments.map((i) =>
                i.id === edit.target.id ? { ...i, ref } : i,
              ),
            },
      );
    }

    case 'setBoardModel': {
      const model = findBreadboardModel(edit.model);
      if (model === undefined) return refuse(doc, 'unknown-model');
      if (!doc.boards.some((b) => b.id === edit.id)) return refuse(doc, 'unknown-object');
      // Everything seated in this board must still have its hole in the new model.
      const holes: string[] = [
        ...doc.parts.flatMap((p) =>
          p.seating?.boardId === edit.id ? Object.values(p.seating.holes) : [],
        ),
        ...doc.wires.flatMap((w) =>
          [w.a, w.b].flatMap((s) => (onBoard(s, edit.id) ? [(s as { hole: string }).hole] : [])),
        ),
      ];
      if (holes.some((h) => parseHoleId(model, h) === undefined))
        return refuse(doc, 'board-in-use');
      return done({
        ...doc,
        boards: doc.boards.map((b) => (b.id === edit.id ? { ...b, model: edit.model } : b)),
      });
    }

    case 'seatPart': {
      const part = doc.parts.find((p) => p.id === edit.partId);
      const board = doc.boards.find((b) => b.id === edit.boardId);
      if (part === undefined || board === undefined) return refuse(doc, 'unknown-object');
      const def = objectDef(part.type);
      const first = def?.terminals[0];
      if (def === undefined || !def.seatable || first === undefined)
        return refuse(doc, 'not-seatable');
      const at = holeWorld(board, edit.hole);
      if (at === undefined) return refuse(doc, 'bad-seat');
      const offset = rotateVector(first.at, part.rotation);
      const moved: PlacedPart = { ...withoutSeating(part), x: at.x - offset.x, y: at.y - offset.y };
      const result = trySeat(doc, moved);
      if (!result.seated || result.part.seating?.holes[first.name] !== edit.hole)
        return refuse(doc, 'cannot-seat');
      return done(replacePart(doc, result.part));
    }

    case 'addWire': {
      if (doc.wires.length >= MAX_WIRES) return refuse(doc, 'too-many-wires');
      if (edit.a.kind === 'free' && edit.b.kind === 'free') return refuse(doc, 'bad-seat');
      if (sameSeat(edit.a, edit.b)) return refuse(doc, 'same-hole');
      const used = occupiedHoles(doc);
      const bad = checkWireSeat(doc, edit.a, used) ?? checkWireSeat(doc, edit.b, used);
      if (bad !== undefined) return refuse(doc, bad);
      const wire = sizedWire(doc, {
        id: nextId(doc, 'w'),
        kind: wireKindOf(edit.a, edit.b),
        colour: edit.colour,
        length: 0,
        a: edit.a,
        b: edit.b,
        route: edit.route === undefined ? [] : edit.route.map((r) => ({ ...r })),
      });
      if (wire === undefined) return refuse(doc, 'wire-too-long');
      return done({ ...doc, wires: [...doc.wires, wire] }, [{ kind: 'wire', id: wire.id }]);
    }

    case 'moveWireEnd': {
      const wire = doc.wires.find((w) => w.id === edit.id);
      if (wire === undefined) return refuse(doc, 'unknown-object');
      const other = edit.end === 'a' ? wire.b : wire.a;
      if (edit.to.kind === 'free' && other.kind === 'free') return refuse(doc, 'bad-seat');
      if (sameSeat(edit.to, other)) return refuse(doc, 'same-hole');
      const bad = checkWireSeat(doc, edit.to, occupiedHoles(doc, { wireId: wire.id }));
      if (bad !== undefined) return refuse(doc, bad);
      const moved = sizedWire(doc, { ...wire, [edit.end]: edit.to });
      if (moved === undefined) return refuse(doc, 'wire-too-long');
      return done({ ...doc, wires: doc.wires.map((w) => (w.id === wire.id ? moved : w)) });
    }

    case 'setWireColour': {
      if (!doc.wires.some((w) => w.id === edit.id)) return refuse(doc, 'unknown-object');
      if (!WIRE_COLOURS.includes(edit.colour)) return refuse(doc, 'bad-value');
      return done({
        ...doc,
        wires: doc.wires.map((w) => (w.id === edit.id ? { ...w, colour: edit.colour } : w)),
      });
    }

    case 'setSetting': {
      const { key, value } = edit;
      if (key === 'toleranceMode' && (value === 'nominal' || value === 'sampled'))
        return done({ ...doc, settings: { ...doc.settings, toleranceMode: value } });
      if (
        key === 'contactResistance' &&
        typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= 0 &&
        value <= 10
      )
        return done({ ...doc, settings: { ...doc.settings, contactResistance: value } });
      if (key === 'mode' && (value === 'learning' || value === 'assessment'))
        return done({ ...doc, settings: { ...doc.settings, mode: value } });
      if ((key === 'instrumentAccuracy' || key === 'damage') && typeof value === 'boolean')
        return done({ ...doc, settings: { ...doc.settings, [key]: value } });
      return refuse(doc, 'bad-value');
    }

    case 'setExperiment': {
      if (edit.slug === null) {
        const next: BenchDocument = { ...doc, meta: { ...doc.meta } };
        delete next.experiment;
        delete next.meta.experiment;
        return done(next);
      }
      if (edit.slug === '' || edit.slug.length > 80) return refuse(doc, 'bad-value');
      return done({
        ...doc,
        meta: { ...doc.meta, experiment: edit.slug },
        experiment: { slug: edit.slug, records: [], answers: {}, conclusion: '' },
      });
    }

    case 'submit': {
      if (
        doc.experiment === undefined ||
        !Number.isFinite(edit.score) ||
        !Number.isFinite(edit.max) ||
        edit.max <= 0 ||
        edit.score < 0 ||
        edit.score > edit.max ||
        edit.at.length > 40
      )
        return refuse(doc, 'bad-value');
      return done({
        ...doc,
        experiment: {
          ...doc.experiment,
          submission: { at: edit.at, score: edit.score, max: edit.max },
        },
      });
    }

    case 'record': {
      const o = edit.observation;
      if (
        doc.experiment === undefined ||
        o.task === '' ||
        o.task.length > 64 ||
        !Number.isFinite(o.value) ||
        o.text.length > 40 ||
        o.unit.length > 8 ||
        o.instrument.length > MAX_REF_LENGTH
      )
        return refuse(doc, 'bad-value');
      const others = doc.experiment.records.filter((r) => r.task !== o.task);
      if (others.length >= MAX_OBSERVATIONS) return refuse(doc, 'bad-value');
      // Recording again replaces the reading: the table has one value for each task.
      return done({
        ...doc,
        experiment: { ...doc.experiment, records: [...others, { ...o }] },
      });
    }

    case 'clearRecord': {
      if (doc.experiment === undefined) return refuse(doc, 'bad-value');
      return done({
        ...doc,
        experiment: {
          ...doc.experiment,
          records: doc.experiment.records.filter((r) => r.task !== edit.task),
        },
      });
    }

    case 'setAnswer': {
      if (
        doc.experiment === undefined ||
        edit.id === '' ||
        edit.id.length > 64 ||
        edit.text.length > MAX_ANSWER_LENGTH ||
        (!(edit.id in doc.experiment.answers) &&
          Object.keys(doc.experiment.answers).length >= MAX_ANSWERS)
      )
        return refuse(doc, 'bad-value');
      return done({
        ...doc,
        experiment: {
          ...doc.experiment,
          answers: { ...doc.experiment.answers, [edit.id]: edit.text },
        },
      });
    }

    case 'setConclusion': {
      if (doc.experiment === undefined || edit.text.length > MAX_CONCLUSION_LENGTH)
        return refuse(doc, 'bad-value');
      return done({ ...doc, experiment: { ...doc.experiment, conclusion: edit.text } });
    }

    case 'rename': {
      const name = edit.name.trim();
      if (name === '' || name.length > MAX_NAME_LENGTH) return refuse(doc, 'bad-value');
      return done({ ...doc, meta: { ...doc.meta, name } });
    }

    case 'reset': {
      const fresh = createBench(edit.id, doc.meta.name, edit.now, doc.seed);
      return done({ ...fresh, settings: { ...doc.settings } });
    }
  }
}

/** The catalogue as a list, for the tray. */
export const TRAY_TYPES: readonly ObjectDef[] = CATALOGUE;

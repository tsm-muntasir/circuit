import { findBreadboardModel, boardSize } from './breadboard.ts';
import { CATALOGUE, checkParam, defaultParams, objectDef } from './catalogue.ts';
import type { ObjectDef } from './catalogue.ts';
import { boundsOf, isRotation, rectContains, turn } from './geometry.ts';
import type { Point, Rect, Rotation } from './geometry.ts';

/**
 * The bench document: everything that is saved (docs/virtual-lab/04 section 2.1). Positions, rotations and values
 * only. Nothing here says what is connected to what: that is derived from seatings in Phase 3, never from
 * coordinates.
 */

export const BENCH_SCHEMA_VERSION = 1;

/** The table is 1.2 m by 0.7 m. Its centre is the origin. */
export const TABLE: Rect = { x: -600, y: -350, w: 1200, h: 700 };

export const MAX_PARTS = 300;
export const MAX_INSTRUMENTS = 12;
export const MAX_BOARDS = 4;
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

export interface PlacedPart {
  id: string;
  type: string;
  ref: string;
  x: number;
  y: number;
  rotation: Rotation;
  params: Record<string, ParamValue>;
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

/** Defined now so the document does not change shape in Phase 3. No wires can be made before then. */
export interface Wire {
  id: string;
  kind: 'mm' | 'mf' | 'ff' | 'banana' | 'alligator';
  colour: 'red' | 'black' | 'yellow' | 'green' | 'blue' | 'white';
  length: number;
  a: Seat;
  b: Seat;
  route: Point[];
}

export interface BenchSettings {
  mode: 'learning' | 'assessment';
  toleranceMode: 'nominal' | 'sampled';
  contactResistance: number;
  damage: boolean;
  instrumentAccuracy: boolean;
}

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
}

export type ObjectKind = 'board' | 'part' | 'instrument';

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

/** A new bench: the table with one full-size breadboard in the middle. `now` and `id` come from the caller. */
export function createBench(id: string, name: string, now: string, seed = 1): BenchDocument {
  return {
    schemaVersion: BENCH_SCHEMA_VERSION,
    id,
    meta: { name, createdAt: now, modifiedAt: now },
    seed,
    settings: { ...DEFAULT_SETTINGS },
    boards: [{ id: 'b1', model: 'bb-830', x: 0, y: 40, rotation: 0 }],
    parts: [],
    instruments: [],
    wires: [],
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Looking things up

export function findObject(
  doc: BenchDocument,
  ref: ObjectRef,
): PlacedBoard | PlacedPart | PlacedInstrument | undefined {
  const list =
    ref.kind === 'board' ? doc.boards : ref.kind === 'part' ? doc.parts : doc.instruments;
  return (list as { id: string }[]).find((o) => o.id === ref.id) as
    PlacedBoard | PlacedPart | PlacedInstrument | undefined;
}

export function allRefs(doc: BenchDocument): ObjectRef[] {
  return [
    ...doc.boards.map((b) => ({ kind: 'board' as const, id: b.id })),
    ...doc.instruments.map((i) => ({ kind: 'instrument' as const, id: i.id })),
    ...doc.parts.map((p) => ({ kind: 'part' as const, id: p.id })),
  ];
}

export function sizeOf(doc: BenchDocument, ref: ObjectRef): { w: number; h: number } | undefined {
  const o = findObject(doc, ref);
  if (o === undefined) return undefined;
  if (ref.kind === 'board') {
    const model = findBreadboardModel((o as PlacedBoard).model);
    return model === undefined ? undefined : boardSize(model);
  }
  return objectDef((o as PlacedPart).type)?.size;
}

/** The box an object covers on the bench. */
export function boundsOfRef(doc: BenchDocument, ref: ObjectRef): Rect | undefined {
  const o = findObject(doc, ref);
  const size = sizeOf(doc, ref);
  if (o === undefined || size === undefined) return undefined;
  return boundsOf({ x: o.x, y: o.y }, o.rotation, size);
}

/** Drawing and hit-test order, bottom first: boards, then instruments, then parts (parts sit on the boards). */
export function stackOrder(doc: BenchDocument): ObjectRef[] {
  return allRefs(doc);
}

/** The top-most object under a point. */
export function hitTest(doc: BenchDocument, p: Point): ObjectRef | undefined {
  const order = stackOrder(doc);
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

export type Edit =
  | { type: 'add'; objectType: string; x: number; y: number; rotation?: Rotation }
  | { type: 'addBoard'; model: string; x: number; y: number }
  | { type: 'move'; targets: readonly ObjectRef[]; dx: number; dy: number }
  | { type: 'setPosition'; target: ObjectRef; x: number; y: number }
  | { type: 'rotate'; targets: readonly ObjectRef[]; delta: number }
  | { type: 'delete'; targets: readonly ObjectRef[] }
  | { type: 'duplicate'; targets: readonly ObjectRef[]; dx: number; dy: number }
  | { type: 'setParam'; target: ObjectRef; key: string; value: unknown }
  | { type: 'setRef'; target: ObjectRef; ref: string }
  | { type: 'setBoardModel'; id: string; model: string }
  | { type: 'rename'; name: string }
  | { type: 'reset'; id: string; now: string };

/** Why an edit was refused. The UI turns each into a sentence from the message catalogue. */
export type EditError =
  | 'unknown-type'
  | 'unknown-object'
  | 'too-many-parts'
  | 'too-many-instruments'
  | 'too-many-boards'
  | 'bad-value'
  | 'bad-reference'
  | 'duplicate-reference'
  | 'unknown-model';

export interface EditResult {
  doc: BenchDocument;
  /** Objects the edit made, so the caller can select them. */
  created: ObjectRef[];
  error?: EditError;
}

const refuse = (doc: BenchDocument, error: EditError): EditResult => ({ doc, created: [], error });

function nextId(doc: BenchDocument, prefix: string): string {
  let max = 0;
  const all = [...doc.boards, ...doc.parts, ...doc.instruments].map((o) => o.id);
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

function mapObjects(
  doc: BenchDocument,
  targets: readonly ObjectRef[],
  change: (o: { x: number; y: number; rotation: Rotation }) => {
    x: number;
    y: number;
    rotation: Rotation;
  },
): BenchDocument {
  const has = (kind: ObjectKind, id: string): boolean =>
    targets.some((t) => t.kind === kind && t.id === id);
  return {
    ...doc,
    boards: doc.boards.map((o) => (has('board', o.id) ? { ...o, ...change(o) } : o)),
    parts: doc.parts.map((o) => (has('part', o.id) ? { ...o, ...change(o) } : o)),
    instruments: doc.instruments.map((o) => (has('instrument', o.id) ? { ...o, ...change(o) } : o)),
  };
}

/**
 * Apply one edit. Pure: the same document and edit give the same result. An edit that cannot be applied returns the
 * document unchanged with an `error`; it never throws on bad input.
 */
export function applyEdit(doc: BenchDocument, edit: Edit): EditResult {
  switch (edit.type) {
    case 'add': {
      const def = objectDef(edit.objectType);
      if (def === undefined) return refuse(doc, 'unknown-type');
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
          params: defaultParams(def),
        };
        return {
          doc: { ...doc, parts: [...doc.parts, part] },
          created: [{ kind: 'part', id: part.id }],
        };
      }
      if (doc.instruments.length >= MAX_INSTRUMENTS) return refuse(doc, 'too-many-instruments');
      const instrument: PlacedInstrument = {
        id: nextId(doc, 'i'),
        type: def.type,
        ref: nextRef(doc, def),
        x: at.x,
        y: at.y,
        rotation,
        panel: {},
      };
      return {
        doc: { ...doc, instruments: [...doc.instruments, instrument] },
        created: [{ kind: 'instrument', id: instrument.id }],
      };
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
      return {
        doc: { ...doc, boards: [...doc.boards, board] },
        created: [{ kind: 'board', id: board.id }],
      };
    }
    case 'move': {
      if (edit.targets.some((t) => findObject(doc, t) === undefined))
        return refuse(doc, 'unknown-object');
      return {
        doc: mapObjects(doc, edit.targets, (o) => {
          const at = clampToTable({ x: o.x + edit.dx, y: o.y + edit.dy });
          return { ...at, rotation: o.rotation };
        }),
        created: [],
      };
    }
    case 'setPosition': {
      if (findObject(doc, edit.target) === undefined) return refuse(doc, 'unknown-object');
      if (!Number.isFinite(edit.x) || !Number.isFinite(edit.y)) return refuse(doc, 'bad-value');
      return {
        doc: mapObjects(doc, [edit.target], (o) => ({
          ...clampToTable({ x: edit.x, y: edit.y }),
          rotation: o.rotation,
        })),
        created: [],
      };
    }
    case 'rotate': {
      if (edit.targets.some((t) => findObject(doc, t) === undefined))
        return refuse(doc, 'unknown-object');
      return {
        doc: mapObjects(doc, edit.targets, (o) => ({
          x: o.x,
          y: o.y,
          rotation: turn(o.rotation, edit.delta),
        })),
        created: [],
      };
    }
    case 'delete': {
      const has = (kind: ObjectKind, id: string): boolean =>
        edit.targets.some((t) => t.kind === kind && t.id === id);
      const gone = new Set(edit.targets.filter((t) => t.kind !== 'board').map((t) => t.id));
      return {
        doc: {
          ...doc,
          boards: doc.boards.filter((o) => !has('board', o.id)),
          parts: doc.parts.filter((o) => !has('part', o.id)),
          instruments: doc.instruments.filter((o) => !has('instrument', o.id)),
          // Wires seated on something that is deleted go with it (Phase 3 gives wires seats).
          wires: doc.wires.filter(
            (w) =>
              ![w.a, w.b].some(
                (s) =>
                  (s.kind === 'terminal' && gone.has(s.partId)) ||
                  (s.kind === 'jack' && gone.has(s.instrumentId)) ||
                  (s.kind === 'hole' && has('board', s.boardId)),
              ),
          ),
        },
        created: [],
      };
    }
    case 'duplicate': {
      let working = doc;
      const created: ObjectRef[] = [];
      for (const target of edit.targets) {
        const source = findObject(working, target);
        if (source === undefined) return refuse(doc, 'unknown-object');
        const at = { x: source.x + edit.dx, y: source.y + edit.dy };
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
            rotation: source.rotation,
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
      }
      return { doc: working, created };
    }
    case 'setParam': {
      if (edit.target.kind !== 'part') return refuse(doc, 'unknown-object');
      const part = doc.parts.find((p) => p.id === edit.target.id);
      if (part === undefined) return refuse(doc, 'unknown-object');
      const def = objectDef(part.type);
      const value = def === undefined ? undefined : checkParam(def, edit.key, edit.value);
      if (value === undefined) return refuse(doc, 'bad-value');
      return {
        doc: {
          ...doc,
          parts: doc.parts.map((p) =>
            p.id === part.id ? { ...p, params: { ...p.params, [edit.key]: value } } : p,
          ),
        },
        created: [],
      };
    }
    case 'setRef': {
      const ref = edit.ref.trim();
      if (ref === '' || ref.length > MAX_REF_LENGTH || /\s/.test(ref))
        return refuse(doc, 'bad-reference');
      const target = findObject(doc, edit.target);
      if (target === undefined || edit.target.kind === 'board')
        return refuse(doc, 'unknown-object');
      const taken = [...doc.parts, ...doc.instruments].some(
        (o) => o.ref === ref && !(o.id === edit.target.id),
      );
      if (taken) return refuse(doc, 'duplicate-reference');
      return {
        doc:
          edit.target.kind === 'part'
            ? { ...doc, parts: doc.parts.map((p) => (p.id === edit.target.id ? { ...p, ref } : p)) }
            : {
                ...doc,
                instruments: doc.instruments.map((i) =>
                  i.id === edit.target.id ? { ...i, ref } : i,
                ),
              },
        created: [],
      };
    }
    case 'setBoardModel': {
      if (findBreadboardModel(edit.model) === undefined) return refuse(doc, 'unknown-model');
      if (!doc.boards.some((b) => b.id === edit.id)) return refuse(doc, 'unknown-object');
      return {
        doc: {
          ...doc,
          boards: doc.boards.map((b) => (b.id === edit.id ? { ...b, model: edit.model } : b)),
        },
        created: [],
      };
    }
    case 'rename': {
      const name = edit.name.trim();
      if (name === '' || name.length > MAX_NAME_LENGTH) return refuse(doc, 'bad-value');
      return { doc: { ...doc, meta: { ...doc.meta, name } }, created: [] };
    }
    case 'reset': {
      const fresh = createBench(edit.id, doc.meta.name, edit.now, doc.seed);
      return { doc: { ...fresh, settings: { ...doc.settings } }, created: [] };
    }
  }
}

/** The catalogue as a list, for the tray. */
export const TRAY_TYPES: readonly ObjectDef[] = CATALOGUE;

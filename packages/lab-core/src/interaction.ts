import { PITCH, distance, rectFromPoints, snapPoint } from './geometry.ts';
import type { Point, Size } from './geometry.ts';
import {
  TABLE,
  allRefs,
  findObject,
  hitTest,
  includesRef,
  objectsInRect,
  sameRef,
  WIRE_HIT,
} from './document.ts';
import type {
  BenchDocument,
  Edit,
  ObjectRef,
  PlacedBoard,
  PlacedInstrument,
  PlacedPart,
  Seat,
  WireColour,
} from './document.ts';
import { holeAt, seatAt, seatPoint } from './placement.ts';
import { panBy, zoomAround } from './view.ts';
import type { View } from './view.ts';

/**
 * What the bench does with the pointer and the keyboard, as a pure function (docs/virtual-lab/05 section 2.3).
 * `reduce(state, event, document)` returns the next state and a list of requests (edits, undo, redo, fit) for the
 * store to carry out. Nothing here touches the DOM, so every path is tested without a browser, and the keyboard
 * path is the same machine as the pointer path.
 */

export type Tool = 'select' | 'pan' | 'wire';

export type Mode =
  | { kind: 'idle' }
  | {
      kind: 'dragging';
      start: Point;
      startClient: Point;
      refs: ObjectRef[];
      /** The offset so far, snapped and kept on the table. The document changes only when the pointer is released. */
      dx: number;
      dy: number;
      moved: boolean;
    }
  | { kind: 'panning'; startClient: Point; startView: View }
  | { kind: 'marquee'; start: Point; current: Point; base: ObjectRef[] }
  /** A wire being drawn: it starts in a hole, takes the bends clicked on the way, and ends in another hole. */
  | { kind: 'wiring'; from: Seat; bends: Point[]; current: Point }
  /** An end of a wire being moved to another hole, or let go of. */
  | { kind: 'endDrag'; wireId: string; end: 'a' | 'b'; current: Point };

export interface UiState {
  mode: Mode;
  selection: ObjectRef[];
  view: View;
  tool: Tool;
  /** The colour the next wire is made in. */
  wireColour: WireColour;
  /** A part picked up from the tray, waiting to be put down. */
  armed: string | null;
  /** The pointer on the bench, for the ghost of an armed part. Null when it is not over the bench. */
  pointer: Point | null;
  /** The keyboard cursor: where Enter puts a part and what Enter selects. */
  cursor: Point;
}

export type UiEvent =
  | {
      type: 'pointerDown';
      world: Point;
      client: Point;
      button: number;
      shift: boolean;
      ctrl: boolean;
      space: boolean;
    }
  | { type: 'pointerMove'; world: Point; client: Point }
  | { type: 'pointerUp'; world: Point; client: Point }
  | { type: 'pointerLeave' }
  | { type: 'wheel'; client: Point; deltaY: number }
  | { type: 'key'; key: string; shift: boolean; ctrl: boolean }
  | { type: 'arm'; objectType: string | null }
  | { type: 'drop'; objectType: string; world: Point }
  | { type: 'placeAtCursor'; objectType: string }
  | { type: 'setTool'; tool: Tool }
  | { type: 'setWireColour'; colour: WireColour }
  | { type: 'select'; refs: ObjectRef[]; additive: boolean };

export type UiRequest =
  | { kind: 'edit'; edit: Edit; group?: string; select?: 'created' }
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'fit' };

export interface Step {
  ui: UiState;
  requests: UiRequest[];
}

/** Objects move and land on this grid: half a hole pitch. */
export const SNAP = PITCH / 2;
export const NUDGE = SNAP;
export const BIG_NUDGE = 5 * PITCH;
export const DUPLICATE_OFFSET = 4 * PITCH;
/** A press that moves less than this many pixels is a click, not a drag. */
export const DRAG_THRESHOLD_PX = 4;
/** The most bends a wire may be given. */
export const MAX_BENDS = 20;

/** How close, in millimetres, a click must be to a hole to mean it. It grows when zoomed out, so a hole is never a speck. */
export const holeRadius = (zoom: number): number => Math.max(PITCH * 0.55, 6 / zoom);
/** How close to an end of a selected wire a press must be to take hold of it. */
const handleRadius = (zoom: number): number => Math.max(2, 8 / zoom);
const wireTolerance = (zoom: number): number => Math.max(WIRE_HIT, 5 / zoom);

export function initialUi(view: View): UiState {
  return {
    mode: { kind: 'idle' },
    selection: [],
    view,
    tool: 'select',
    wireColour: 'red',
    armed: null,
    pointer: null,
    cursor: { x: 0, y: 0 },
  };
}

/** Keep only the selected objects that still exist, after an edit, an undo or a load. */
export function pruneSelection(doc: BenchDocument, selection: readonly ObjectRef[]): ObjectRef[] {
  return selection.filter((r) => findObject(doc, r) !== undefined);
}

function clampDelta(doc: BenchDocument, refs: readonly ObjectRef[], dx: number, dy: number): Point {
  let minDx = -Infinity;
  let maxDx = Infinity;
  let minDy = -Infinity;
  let maxDy = Infinity;
  for (const ref of refs) {
    if (ref.kind === 'wire') continue;
    const o = findObject(doc, ref) as PlacedBoard | PlacedPart | PlacedInstrument | undefined;
    if (o === undefined) continue;
    minDx = Math.max(minDx, TABLE.x - o.x);
    maxDx = Math.min(maxDx, TABLE.x + TABLE.w - o.x);
    minDy = Math.max(minDy, TABLE.y - o.y);
    maxDy = Math.min(maxDy, TABLE.y + TABLE.h - o.y);
  }
  return {
    x: Math.min(maxDx, Math.max(minDx, dx)),
    y: Math.min(maxDy, Math.max(minDy, dy)),
  };
}

const edit = (e: Edit, extra: Partial<Extract<UiRequest, { kind: 'edit' }>> = {}): UiRequest => ({
  kind: 'edit',
  edit: e,
  ...extra,
});

function toggle(selection: readonly ObjectRef[], ref: ObjectRef): ObjectRef[] {
  return includesRef(selection, ref)
    ? selection.filter((r) => !sameRef(r, ref))
    : [...selection, ref];
}

function union(a: readonly ObjectRef[], b: readonly ObjectRef[]): ObjectRef[] {
  const out = [...a];
  for (const r of b) if (!includesRef(out, r)) out.push(r);
  return out;
}

/** Whether a click is on the place the wire started from. */
function sameSeatAt(a: Seat, b: Seat): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'hole' && b.kind === 'hole') return a.boardId === b.boardId && a.hole === b.hole;
  if (a.kind === 'terminal' && b.kind === 'terminal')
    return a.partId === b.partId && a.terminal === b.terminal;
  if (a.kind === 'jack' && b.kind === 'jack')
    return a.instrumentId === b.instrumentId && a.jack === b.jack;
  return false;
}

/** The ends of a wire that is selected on its own, which can be taken hold of. */
function selectedWireEnds(
  ui: UiState,
  doc: BenchDocument,
): { wireId: string; end: 'a' | 'b'; at: Point }[] {
  if (ui.selection.length !== 1 || ui.selection[0]!.kind !== 'wire') return [];
  const wire = doc.wires.find((w) => w.id === ui.selection[0]!.id);
  if (wire === undefined) return [];
  const out: { wireId: string; end: 'a' | 'b'; at: Point }[] = [];
  for (const end of ['a', 'b'] as const) {
    const at = seatPoint(doc, wire[end]);
    if (at !== undefined) out.push({ wireId: wire.id, end, at });
  }
  return out;
}

/**
 * A click with the wire tool, or Enter at the keyboard cursor: the same step either way. The first click on a hole
 * starts a wire. Clicks on empty bench add bends. A click on another hole ends the wire there.
 */
function wireClick(ui: UiState, doc: BenchDocument, world: Point): Step {
  const hole = seatAt(doc, world, holeRadius(ui.view.zoom));
  const mode = ui.mode;
  if (mode.kind !== 'wiring') {
    if (hole === undefined) return { ui, requests: [] };
    return {
      ui: { ...ui, mode: { kind: 'wiring', from: hole.seat, bends: [], current: hole.point } },
      requests: [],
    };
  }
  if (hole === undefined) {
    if (mode.bends.length >= MAX_BENDS) return { ui, requests: [] };
    const bend = snapPoint(world, SNAP);
    return {
      ui: { ...ui, mode: { ...mode, bends: [...mode.bends, bend], current: bend } },
      requests: [],
    };
  }
  const start = mode.from;
  if (sameSeatAt(start, hole.seat)) return { ui, requests: [] };
  return {
    ui: { ...ui, mode: { kind: 'idle' } },
    requests: [
      edit(
        { type: 'addWire', a: start, b: hole.seat, colour: ui.wireColour, route: mode.bends },
        { select: 'created' },
      ),
    ],
  };
}

export function reduce(ui: UiState, event: UiEvent, doc: BenchDocument, canvas?: Size): Step {
  const stay = (next: Partial<UiState>, requests: UiRequest[] = []): Step => ({
    ui: { ...ui, ...next },
    requests,
  });

  switch (event.type) {
    case 'setTool':
      return stay({ tool: event.tool, mode: { kind: 'idle' } });

    case 'arm':
      return stay({
        armed: event.objectType,
        mode: { kind: 'idle' },
        ...(event.objectType !== null && { tool: 'select' as const }),
      });

    case 'setWireColour':
      return stay({ wireColour: event.colour });

    case 'select':
      return stay({ selection: event.additive ? union(ui.selection, event.refs) : event.refs });

    case 'drop': {
      const at = snapPoint(event.world, SNAP);
      return stay({ armed: null }, [
        edit(
          { type: 'add', objectType: event.objectType, x: at.x, y: at.y },
          { select: 'created' },
        ),
      ]);
    }

    case 'placeAtCursor':
      return stay({ armed: null }, [
        edit(
          { type: 'add', objectType: event.objectType, x: ui.cursor.x, y: ui.cursor.y },
          { select: 'created' },
        ),
      ]);

    case 'pointerLeave':
      return stay({ pointer: null });

    case 'wheel': {
      const factor = Math.exp(-event.deltaY * 0.0015);
      return stay({ view: zoomAround(ui.view, factor, event.client) });
    }

    case 'pointerDown': {
      const panning =
        event.button === 1 || (event.button === 0 && (ui.tool === 'pan' || event.space));
      if (panning) {
        return stay({ mode: { kind: 'panning', startClient: event.client, startView: ui.view } });
      }
      if (event.button === 2) {
        return stay({ armed: null, mode: { kind: 'idle' } });
      }
      if (event.button !== 0) return stay({});

      if (ui.armed !== null) {
        const at = snapPoint(event.world, SNAP);
        return stay({ armed: event.shift ? ui.armed : null, cursor: at }, [
          edit({ type: 'add', objectType: ui.armed, x: at.x, y: at.y }, { select: 'created' }),
        ]);
      }

      if (ui.tool === 'wire') {
        const step = wireClick(ui, doc, event.world);
        return { ...step, ui: { ...step.ui, cursor: snapPoint(event.world, SNAP) } };
      }

      // The end of a wire that is selected can be taken hold of and moved.
      for (const h of selectedWireEnds(ui, doc)) {
        if (distance(h.at, event.world) <= handleRadius(ui.view.zoom)) {
          return stay({ mode: { kind: 'endDrag', wireId: h.wireId, end: h.end, current: h.at } });
        }
      }

      const hit = hitTest(doc, event.world, wireTolerance(ui.view.zoom));
      if (hit !== undefined) {
        const selection = event.shift
          ? toggle(ui.selection, hit)
          : includesRef(ui.selection, hit)
            ? ui.selection
            : [hit];
        // A shift-click that removed the object from the selection starts no drag.
        if (!includesRef(selection, hit)) return stay({ selection });
        // A wire is held by its ends: the rest of it does not move, so only the other objects can be dragged.
        if (selection.every((r) => r.kind === 'wire')) return stay({ selection });
        return stay({
          selection,
          mode: {
            kind: 'dragging',
            start: event.world,
            startClient: event.client,
            refs: selection.filter((r) => r.kind !== 'wire'),
            dx: 0,
            dy: 0,
            moved: false,
          },
        });
      }
      return stay({
        selection: event.shift ? ui.selection : [],
        mode: {
          kind: 'marquee',
          start: event.world,
          current: event.world,
          base: event.shift ? ui.selection : [],
        },
      });
    }

    case 'pointerMove': {
      const pointer = snapPoint(event.world, SNAP);
      const mode = ui.mode;
      if (mode.kind === 'dragging') {
        const moved = mode.moved || distance(event.client, mode.startClient) >= DRAG_THRESHOLD_PX;
        if (!moved) return stay({ pointer });
        const snapped = snapPoint(
          { x: event.world.x - mode.start.x, y: event.world.y - mode.start.y },
          SNAP,
        );
        const d = clampDelta(doc, mode.refs, snapped.x, snapped.y);
        return stay({ pointer, mode: { ...mode, dx: d.x, dy: d.y, moved: true } });
      }
      if (mode.kind === 'panning') {
        return stay({
          pointer,
          view: panBy(
            mode.startView,
            event.client.x - mode.startClient.x,
            event.client.y - mode.startClient.y,
          ),
        });
      }
      if (mode.kind === 'marquee') {
        const rect = rectFromPoints(mode.start, event.world);
        return stay({
          pointer,
          mode: { ...mode, current: event.world },
          selection: union(mode.base, objectsInRect(doc, rect)),
        });
      }
      if (mode.kind === 'wiring' || mode.kind === 'endDrag') {
        // The end of the wire shows where it would go: into the hole it is over, or where the pointer is.
        const hole = seatAt(doc, event.world, holeRadius(ui.view.zoom));
        return stay({ pointer, mode: { ...mode, current: hole?.point ?? pointer } });
      }
      return stay({ pointer, cursor: pointer });
    }

    case 'pointerUp': {
      const mode = ui.mode;
      if (mode.kind === 'dragging') {
        const requests: UiRequest[] =
          mode.moved && (mode.dx !== 0 || mode.dy !== 0)
            ? [edit({ type: 'move', targets: mode.refs, dx: mode.dx, dy: mode.dy })]
            : [];
        return stay({ mode: { kind: 'idle' } }, requests);
      }
      if (mode.kind === 'endDrag') {
        const hole = seatAt(doc, event.world, holeRadius(ui.view.zoom));
        const to: Seat =
          hole !== undefined ? hole.seat : { kind: 'free', ...snapPoint(event.world, SNAP) };
        return stay({ mode: { kind: 'idle' } }, [
          edit({ type: 'moveWireEnd', id: mode.wireId, end: mode.end, to }),
        ]);
      }
      // A wire being drawn goes on after the click that started it. Only a marquee, a pan or a drag end here.
      if (mode.kind === 'wiring') return stay({});
      return stay({ mode: { kind: 'idle' } });
    }

    case 'key':
      return reduceKey(ui, event, doc, canvas);
  }
}

function reduceKey(
  ui: UiState,
  event: Extract<UiEvent, { type: 'key' }>,
  doc: BenchDocument,
  canvas: Size | undefined,
): Step {
  const stay = (next: Partial<UiState>, requests: UiRequest[] = []): Step => ({
    ui: { ...ui, ...next },
    requests,
  });
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  const has = ui.selection.length > 0;

  if (event.ctrl) {
    switch (key) {
      case 'z':
        return stay({}, [{ kind: event.shift ? 'redo' : 'undo' }]);
      case 'y':
        return stay({}, [{ kind: 'redo' }]);
      case 'a':
        return stay({ selection: allRefs(doc) });
      case 'd':
        return has
          ? stay({}, [
              edit(
                {
                  type: 'duplicate',
                  targets: ui.selection,
                  dx: DUPLICATE_OFFSET,
                  dy: DUPLICATE_OFFSET,
                },
                { select: 'created' },
              ),
            ])
          : stay({});
      default:
        return stay({});
    }
  }

  switch (key) {
    case 'Escape':
      if (ui.mode.kind === 'wiring' || ui.mode.kind === 'endDrag')
        return stay({ mode: { kind: 'idle' } });
      if (ui.mode.kind === 'dragging' || ui.mode.kind === 'marquee')
        return stay({ mode: { kind: 'idle' } });
      if (ui.armed !== null) return stay({ armed: null });
      return stay({ selection: [] });
    case 'Delete':
    case 'Backspace':
      return has
        ? stay({ selection: [] }, [edit({ type: 'delete', targets: ui.selection })])
        : stay({});
    case 'r':
      return has
        ? stay({}, [edit({ type: 'rotate', targets: ui.selection, delta: event.shift ? -90 : 90 })])
        : stay({});
    case 'v':
      return stay({ tool: 'select', mode: { kind: 'idle' } });
    case 'h':
      return stay({ tool: 'pan', mode: { kind: 'idle' } });
    case 'w': {
      // Entering the wire tool puts the cursor into the nearest hole, so the arrow keys then walk from hole to hole.
      const hole = holeAt(doc, ui.cursor, PITCH * 3);
      return stay({
        tool: 'wire',
        mode: { kind: 'idle' },
        ...(hole !== undefined && { cursor: hole.point }),
      });
    }
    case '0':
      return stay({}, [{ kind: 'fit' }]);
    case '+':
    case '=':
    case '-':
    case '_': {
      if (canvas === undefined) return stay({});
      const anchor = { x: canvas.w / 2, y: canvas.h / 2 };
      return stay({ view: zoomAround(ui.view, key === '+' || key === '=' ? 1.25 : 0.8, anchor) });
    }
    case 'Enter': {
      if (ui.armed !== null) {
        return stay({ armed: event.shift ? ui.armed : null }, [
          edit(
            { type: 'add', objectType: ui.armed, x: ui.cursor.x, y: ui.cursor.y },
            { select: 'created' },
          ),
        ]);
      }
      if (ui.tool === 'wire') return wireClick(ui, doc, ui.cursor);
      const hit = hitTest(doc, ui.cursor, wireTolerance(ui.view.zoom));
      if (hit === undefined) return stay({ selection: event.shift ? ui.selection : [] });
      return stay({ selection: event.shift ? toggle(ui.selection, hit) : [hit] });
    }
    case 'ArrowLeft':
    case 'ArrowRight':
    case 'ArrowUp':
    case 'ArrowDown': {
      // With the wire tool the cursor steps from hole to hole. Otherwise it nudges what is selected, or moves.
      const wiring = ui.tool === 'wire';
      const step = wiring ? (event.shift ? 5 * PITCH : PITCH) : event.shift ? BIG_NUDGE : NUDGE;
      const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0;
      const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0;
      if (has && !wiring) {
        return stay({}, [
          edit({ type: 'move', targets: ui.selection, dx, dy }, { group: 'nudge' }),
        ]);
      }
      const from = wiring ? (holeAt(doc, ui.cursor, PITCH * 1.1)?.point ?? ui.cursor) : ui.cursor;
      const cursor = {
        x: Math.min(TABLE.x + TABLE.w, Math.max(TABLE.x, from.x + dx)),
        y: Math.min(TABLE.y + TABLE.h, Math.max(TABLE.y, from.y + dy)),
      };
      return stay({ cursor, pointer: null });
    }
    default:
      return stay({});
  }
}

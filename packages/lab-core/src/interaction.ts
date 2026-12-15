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
} from './document.ts';
import type { BenchDocument, Edit, ObjectRef } from './document.ts';
import { panBy, zoomAround } from './view.ts';
import type { View } from './view.ts';

/**
 * What the bench does with the pointer and the keyboard, as a pure function (docs/virtual-lab/05 section 2.3).
 * `reduce(state, event, document)` returns the next state and a list of requests (edits, undo, redo, fit) for the
 * store to carry out. Nothing here touches the DOM, so every path is tested without a browser, and the keyboard
 * path is the same machine as the pointer path.
 */

export type Tool = 'select' | 'pan';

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
  | { kind: 'marquee'; start: Point; current: Point; base: ObjectRef[] };

export interface UiState {
  mode: Mode;
  selection: ObjectRef[];
  view: View;
  tool: Tool;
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

export function initialUi(view: View): UiState {
  return {
    mode: { kind: 'idle' },
    selection: [],
    view,
    tool: 'select',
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
    const o = findObject(doc, ref);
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

export function reduce(ui: UiState, event: UiEvent, doc: BenchDocument, canvas?: Size): Step {
  const stay = (next: Partial<UiState>, requests: UiRequest[] = []): Step => ({
    ui: { ...ui, ...next },
    requests,
  });

  switch (event.type) {
    case 'setTool':
      return stay({ tool: event.tool, mode: { kind: 'idle' } });

    case 'arm':
      return stay({ armed: event.objectType, mode: { kind: 'idle' } });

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
      if (event.button === 2) return stay({ armed: null, mode: { kind: 'idle' } });
      if (event.button !== 0) return stay({});

      if (ui.armed !== null) {
        const at = snapPoint(event.world, SNAP);
        return stay({ armed: event.shift ? ui.armed : null, cursor: at }, [
          edit({ type: 'add', objectType: ui.armed, x: at.x, y: at.y }, { select: 'created' }),
        ]);
      }

      const hit = hitTest(doc, event.world);
      if (hit !== undefined) {
        const selection = event.shift
          ? toggle(ui.selection, hit)
          : includesRef(ui.selection, hit)
            ? ui.selection
            : [hit];
        // A shift-click that removed the object from the selection starts no drag.
        if (!includesRef(selection, hit)) return stay({ selection });
        return stay({
          selection,
          mode: {
            kind: 'dragging',
            start: event.world,
            startClient: event.client,
            refs: selection,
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
      return stay({ tool: 'select' });
    case 'h':
      return stay({ tool: 'pan' });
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
      const hit = hitTest(doc, ui.cursor);
      if (hit === undefined) return stay({ selection: event.shift ? ui.selection : [] });
      return stay({ selection: event.shift ? toggle(ui.selection, hit) : [hit] });
    }
    case 'ArrowLeft':
    case 'ArrowRight':
    case 'ArrowUp':
    case 'ArrowDown': {
      const step = event.shift ? BIG_NUDGE : NUDGE;
      const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0;
      const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0;
      if (has) {
        return stay({}, [
          edit({ type: 'move', targets: ui.selection, dx, dy }, { group: 'nudge' }),
        ]);
      }
      const cursor = {
        x: Math.min(TABLE.x + TABLE.w, Math.max(TABLE.x, ui.cursor.x + dx)),
        y: Math.min(TABLE.y + TABLE.h, Math.max(TABLE.y, ui.cursor.y + dy)),
      };
      return stay({ cursor, pointer: null });
    }
    default:
      return stay({});
  }
}

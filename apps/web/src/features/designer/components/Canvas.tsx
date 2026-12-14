import {
  COMPONENT_DEFS,
  currentDocument,
  hitTest,
  itemsInRect,
  moveItems,
  nearestPointOnWire,
  routeOrthogonal,
  snapPoint,
} from '@eee/circuit-engine';
import type { Hit, Point, Rect, WireAnchor } from '@eee/circuit-engine';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent, PointerEvent as ReactPointerEvent } from 'react';
import type { Annotation } from '../../analysis/logic/annotations';
import { useAnalysisStore } from '../../analysis/store/analysisStore';
import { useDesignerStore, zoomAround } from '../store/designerStore';
import type { Viewport } from '../store/designerStore';
import { ComponentSymbol } from './ComponentSymbol';
import { NO_FLAGS, SchematicLayer } from './SchematicLayer';
import type { Flags } from './SchematicLayer';

interface CanvasProps {
  flags?: Flags;
  highlight?: ReadonlySet<string>;
  annotations?: readonly Annotation[];
  /**
   * Called with what was clicked while the analysis panel is waiting for a terminal or part to be
   * picked. Returns true when the click was used, so it does not also start a wire or select.
   */
  onPick?: (hit: Hit | undefined) => boolean;
}

type Gesture =
  | { kind: 'pan'; startClient: Point; startViewport: Viewport }
  | { kind: 'move'; start: Point; dx: number; dy: number }
  | { kind: 'marquee'; start: Point; current: Point; additive: boolean };

interface WireDraft {
  from: WireAnchor;
  fromPosition: Point;
  waypoints: Point[];
}

/** A drag shorter than this (in screen pixels) is a click, so a slightly shaky click does not move a part. */
const DRAG_THRESHOLD = 4;

function rectFromPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

/**
 * The drawing surface. Pointer handling only translates gestures into calls on the store.
 * What a click hits, what a selection box contains, how a wire ends and how parts move are
 * all decided by pure functions in the engine, which have their own tests.
 */
export function Canvas({ flags = NO_FLAGS, highlight, annotations, onPick }: CanvasProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ width: 800, height: 600 });
  const [pointer, setPointer] = useState<Point | null>(null);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const [draft, setDraft] = useState<WireDraft | null>(null);
  const [hover, setHover] = useState<Hit | undefined>(undefined);
  const [spaceDown, setSpaceDown] = useState(false);

  const session = useDesignerStore((s) => s.session);
  const tool = useDesignerStore((s) => s.tool);
  const placing = useDesignerStore((s) => s.placing);
  const viewport = useDesignerStore((s) => s.viewport);
  const showGrid = useDesignerStore((s) => s.showGrid);
  const picking = useAnalysisStore((s) => s.picking);
  const store = useDesignerStore;

  const doc = currentDocument(session);
  const selection = session.selection;
  const grid = doc.settings.gridSize;

  // While a part is being dragged, show the moved drawing without committing it. The edit is
  // committed once on release, which makes the whole drag one undo step.
  const shown = useMemo(() => {
    if (gesture?.kind !== 'move' || (gesture.dx === 0 && gesture.dy === 0)) return doc;
    const moved = moveItems(doc, selection, gesture.dx, gesture.dy);
    return moved.ok ? moved.doc : doc;
  }, [doc, selection, gesture]);

  useEffect(() => {
    const element = svgRef.current;
    if (element === null) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (entry === undefined) return;
      const next = { width: entry.contentRect.width, height: entry.contentRect.height };
      setSize(next);
      store.getState().setCanvasSize(next);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [store]);

  const toDocument = useCallback(
    (clientX: number, clientY: number): Point => {
      const box = svgRef.current?.getBoundingClientRect();
      const vp = store.getState().viewport;
      return {
        x: (clientX - (box?.left ?? 0) - vp.x) / vp.zoom,
        y: (clientY - (box?.top ?? 0) - vp.y) / vp.zoom,
      };
    },
    [store],
  );

  // Wheel zoom needs a non-passive listener to be allowed to prevent page scrolling.
  useEffect(() => {
    const element = svgRef.current;
    if (element === null) return undefined;
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const box = element.getBoundingClientRect();
      const factor = Math.exp(-event.deltaY * 0.0015);
      const current = store.getState().viewport;
      store
        .getState()
        .setViewport(
          zoomAround(current, factor, { x: event.clientX - box.left, y: event.clientY - box.top }),
        );
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [store]);

  // Space held down turns the pointer into a pan tool, as in most drawing programs.
  useEffect(() => {
    const down = (event: KeyboardEvent): void => {
      if (event.code === 'Space' && !isTypingTarget(event.target)) {
        event.preventDefault();
        setSpaceDown(true);
      }
      if (event.key === 'Escape') {
        setDraft(null);
        setGesture(null);
        store.getState().armPlacing(null);
        useAnalysisStore.getState().stopPicking();
      }
    };
    const up = (event: KeyboardEvent): void => {
      if (event.code === 'Space') setSpaceDown(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [store]);

  const anchorFor = (
    hit: Hit | undefined,
    raw: Point,
  ): { anchor: WireAnchor; position: Point } | undefined => {
    if (hit?.kind === 'terminal')
      return { anchor: { endpoint: hit.endpoint }, position: hit.position };
    if (hit?.kind === 'junction') {
      const junction = doc.junctions[hit.id];
      if (junction === undefined) return undefined;
      return {
        anchor: { endpoint: { kind: 'junction', junctionId: hit.id } },
        position: junction.position,
      };
    }
    if (hit?.kind === 'wire') {
      const nearest = nearestPointOnWire(doc, hit.id, raw);
      if (nearest === undefined) return undefined;
      const at = snapPoint(nearest, grid);
      return { anchor: { wireId: hit.id, at }, position: at };
    }
    return undefined;
  };

  /** Bend points that take an orthogonal path from the last point of the draft to `to`. */
  const bendTo = (from: Point, to: Point): Point[] => {
    const horizontalFirst = Math.abs(to.x - from.x) >= Math.abs(to.y - from.y);
    return routeOrthogonal(from, to, horizontalFirst);
  };

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>): void => {
    const element = event.currentTarget;
    element.focus();
    const raw = toDocument(event.clientX, event.clientY);
    const snapped = snapPoint(raw, grid);
    const state = store.getState();

    if (event.button === 1 || (event.button === 0 && (state.tool === 'pan' || spaceDown))) {
      element.setPointerCapture(event.pointerId);
      setGesture({
        kind: 'pan',
        startClient: { x: event.clientX, y: event.clientY },
        startViewport: state.viewport,
      });
      return;
    }
    if (event.button === 2) {
      setDraft(null);
      return;
    }
    if (event.button !== 0) return;

    if (state.placing !== null) {
      state.placeComponent(state.placing, snapped);
      if (!event.shiftKey) state.armPlacing(null);
      return;
    }

    const hit = hitTest(doc, raw);

    if (useAnalysisStore.getState().picking !== null && onPick !== undefined) {
      onPick(hit);
      return;
    }

    if (draft !== null) {
      const target = anchorFor(hit, raw);
      if (target === undefined) {
        // Empty canvas: add a bend and keep drawing.
        const last = draft.waypoints[draft.waypoints.length - 1] ?? draft.fromPosition;
        setDraft({ ...draft, waypoints: [...draft.waypoints, ...bendTo(last, snapped), snapped] });
        return;
      }
      const last = draft.waypoints[draft.waypoints.length - 1] ?? draft.fromPosition;
      state.completeWire(draft.from, target.anchor, [
        ...draft.waypoints,
        ...bendTo(last, target.position),
      ]);
      setDraft(null);
      return;
    }

    const startsWire = state.tool === 'wire' || hit?.kind === 'terminal';
    if (startsWire) {
      const origin = anchorFor(hit, raw);
      if (origin !== undefined)
        setDraft({ from: origin.anchor, fromPosition: origin.position, waypoints: [] });
      return;
    }

    element.setPointerCapture(event.pointerId);
    if (hit?.kind === 'component' || hit?.kind === 'junction') {
      const kind = hit.kind === 'component' ? 'componentIds' : 'junctionIds';
      const already = selection[kind].includes(hit.id);
      if (event.shiftKey) {
        const next = already
          ? selection[kind].filter((id) => id !== hit.id)
          : [...selection[kind], hit.id];
        state.setSelection({ ...selection, [kind]: next });
      } else if (!already) {
        state.setSelection({ [kind]: [hit.id] });
      }
      setGesture({ kind: 'move', start: raw, dx: 0, dy: 0 });
      return;
    }
    if (hit?.kind === 'wire' || hit?.kind === 'label') {
      const kind = hit.kind === 'wire' ? 'wireIds' : 'netLabelIds';
      if (event.shiftKey) {
        const has = selection[kind].includes(hit.id);
        state.setSelection({
          ...selection,
          [kind]: has
            ? selection[kind].filter((id) => id !== hit.id)
            : [...selection[kind], hit.id],
        });
      } else {
        state.setSelection({ [kind]: [hit.id] });
      }
      return;
    }
    if (!event.shiftKey) state.setSelection({});
    setGesture({ kind: 'marquee', start: raw, current: raw, additive: event.shiftKey });
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>): void => {
    const raw = toDocument(event.clientX, event.clientY);
    setPointer(snapPoint(raw, grid));
    if (gesture === null) {
      if (draft !== null || placing !== null) {
        setHover(undefined);
      } else {
        setHover(hitTest(doc, raw));
      }
      return;
    }
    if (gesture.kind === 'pan') {
      store.getState().setViewport({
        ...gesture.startViewport,
        x: gesture.startViewport.x + (event.clientX - gesture.startClient.x),
        y: gesture.startViewport.y + (event.clientY - gesture.startClient.y),
      });
    } else if (gesture.kind === 'move') {
      const dx = raw.x - gesture.start.x;
      const dy = raw.y - gesture.start.y;
      const moved =
        Math.hypot(dx, dy) * viewport.zoom >= DRAG_THRESHOLD ||
        gesture.dx !== 0 ||
        gesture.dy !== 0;
      if (moved) setGesture({ ...gesture, dx, dy });
    } else {
      setGesture({ ...gesture, current: raw });
    }
  };

  const onPointerUp = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (gesture === null) return;
    const state = store.getState();
    if (gesture.kind === 'move') {
      if (gesture.dx !== 0 || gesture.dy !== 0) state.moveSelection(gesture.dx, gesture.dy);
    } else if (gesture.kind === 'marquee') {
      const found = itemsInRect(doc, rectFromPoints(gesture.start, gesture.current));
      if (gesture.additive) {
        const merge = (a: readonly string[], b: readonly string[]): string[] => [
          ...new Set([...a, ...b]),
        ];
        state.setSelection({
          componentIds: merge(selection.componentIds, found.componentIds),
          junctionIds: merge(selection.junctionIds, found.junctionIds),
          wireIds: merge(selection.wireIds, found.wireIds),
          netLabelIds: merge(selection.netLabelIds, found.netLabelIds),
        });
      } else {
        state.setSelection(found);
      }
    }
    setGesture(null);
  };

  const onDoubleClick = (): void => {
    // Double-click ends a wire in empty space: not allowed, a wire must end on a terminal,
    // junction or another wire. Cancel instead, which is what people expect.
    if (draft !== null) setDraft(null);
  };

  const onDragOver = (event: ReactDragEvent<SVGSVGElement>): void => {
    if (event.dataTransfer.types.includes('application/x-eee-component')) event.preventDefault();
  };

  const onDrop = (event: ReactDragEvent<SVGSVGElement>): void => {
    const type = event.dataTransfer.getData('application/x-eee-component');
    if (!(type in COMPONENT_DEFS)) return;
    event.preventDefault();
    const at = snapPoint(toDocument(event.clientX, event.clientY), grid);
    store.getState().placeComponent(type as keyof typeof COMPONENT_DEFS, at);
  };

  const hoverTerminal = hover?.kind === 'terminal' ? hover.position : undefined;
  const draftPath = (() => {
    if (draft === null || pointer === null) return null;
    const last = draft.waypoints[draft.waypoints.length - 1] ?? draft.fromPosition;
    return [draft.fromPosition, ...draft.waypoints, ...bendTo(last, pointer), pointer];
  })();

  const visible = {
    x: -viewport.x / viewport.zoom,
    y: -viewport.y / viewport.zoom,
    width: size.width / viewport.zoom,
    height: size.height / viewport.zoom,
  };
  const cursor =
    gesture?.kind === 'pan' || tool === 'pan' || spaceDown
      ? 'grab'
      : placing !== null || draft !== null || tool === 'wire' || picking !== null
        ? 'crosshair'
        : 'default';

  return (
    <svg
      ref={svgRef}
      className="canvas"
      role="application"
      aria-label="Circuit drawing canvas. Use the parts list to place components. The Parts tab below lists every part and its connections."
      tabIndex={0}
      style={{ cursor }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={() => {
        setPointer(null);
        setHover(undefined);
      }}
      onDoubleClick={onDoubleClick}
      onContextMenu={(event) => event.preventDefault()}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <defs>
        <pattern id="canvas-grid" width={grid} height={grid} patternUnits="userSpaceOnUse">
          <circle cx="0" cy="0" r="1" className="canvas__grid-dot" />
        </pattern>
      </defs>
      <g transform={`translate(${viewport.x} ${viewport.y}) scale(${viewport.zoom})`}>
        {showGrid && (
          <rect
            x={Math.floor(visible.x / grid) * grid}
            y={Math.floor(visible.y / grid) * grid}
            width={visible.width + 2 * grid}
            height={visible.height + 2 * grid}
            fill="url(#canvas-grid)"
            pointerEvents="none"
          />
        )}

        <SchematicLayer
          doc={shown}
          selection={selection}
          flags={flags}
          highlight={highlight}
          annotations={annotations}
        />

        {hoverTerminal !== undefined && (
          <circle className="canvas__hover" cx={hoverTerminal.x} cy={hoverTerminal.y} r={7} />
        )}

        {draftPath !== null && (
          <polyline
            className="canvas__draft"
            points={draftPath.map((p) => `${p.x},${p.y}`).join(' ')}
          />
        )}

        {placing !== null && pointer !== null && (
          <g
            className="designer-component canvas__ghost"
            transform={`translate(${pointer.x} ${pointer.y}) scale(${grid / 20})`}
          >
            <ComponentSymbol type={placing} standard={doc.settings.symbolStandard} />
          </g>
        )}

        {gesture?.kind === 'marquee' && (
          <rect className="canvas__marquee" {...rectFromPoints(gesture.start, gesture.current)} />
        )}
      </g>
    </svg>
  );
}

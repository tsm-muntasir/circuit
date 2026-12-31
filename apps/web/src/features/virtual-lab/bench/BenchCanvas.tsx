import {
  LED_RATED_CURRENT,
  PITCH,
  SNAP,
  TABLE,
  WIRE_HIT,
  boundsOf,
  defaultParams,
  dependentsOf,
  highlightNets,
  hitTest,
  seatAt,
  holeRadius,
  includesRef,
  objectDef,
  rectFromPoints,
  resolvePlaceable,
  screenToWorld,
  seatPoint,
  snapPoint,
  wirePolyline,
  worldToScreen,
} from '@eee/lab-core';
import type { NetHighlight, ObjectRef, Point } from '@eee/lab-core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent, MouseEvent, PointerEvent } from 'react';
import { useT } from '../../../i18n';
import { useBenchStore } from '../state/benchStore';
import { useFindings } from '../state/findings';
import { InstrumentArt } from './art/InstrumentArt';
import { PartArt } from './art/PartArt';
import { FindingBadges, PinLabels, SeatTip } from './Annotations';
import { ContextMenu } from './ContextMenu';
import type { MenuState } from './ContextMenu';
import { BoardView, InstrumentView, PartView, RefLabel } from './ObjectView';
import { WirePreview, WireView } from './WireView';

/** The current in each segment of a display, from the LED currents the solver gives, which are keyed `partId.SEGMENT`. */
function segmentsOf(
  leds: Readonly<Record<string, number>> | undefined,
  partId: string,
): Record<string, number> | undefined {
  if (leds === undefined) return undefined;
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(leds))
    if (key.startsWith(`${partId}.`)) out[key.slice(partId.length + 1)] = value;
  return Object.keys(out).length === 0 ? undefined : out;
}

/** What a tray item carries while it is dragged to the bench. */
export const DRAG_TYPE = 'application/x-eee-vlab-object';

/** The keys the bench handles itself, so that the browser does not also scroll the page or go back. */
const HANDLED = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Delete',
  'Backspace',
  'Enter',
  'Escape',
  'r',
  'R',
  'v',
  'h',
  'w',
  '+',
  '=',
  '-',
  '_',
  '0',
  'g',
  's',
  'p',
]);

/**
 * The bench: the table, the breadboard, the instruments and the parts, drawn as one SVG. The pointer and the keyboard
 * are turned into events for the machine in lab-core, which decides what they mean (docs/virtual-lab/05 section 2.3).
 * Positions here are in millimetres on the table; the view maps them to pixels.
 */
export function BenchCanvas() {
  const t = useT();
  const svgRef = useRef<SVGSVGElement>(null);
  const spaceDown = useRef(false);
  const doc = useBenchStore((s) => s.history.present);
  const ui = useBenchStore((s) => s.ui);
  const solution = useBenchStore((s) => s.solution);
  const setHelp = useBenchStore((s) => s.setHelp);
  const send = useBenchStore((s) => s.send);
  const setCanvas = useBenchStore((s) => s.setCanvas);
  const fit = useBenchStore((s) => s.fit);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const closeMenu = useCallback(() => {
    setMenu(null);
    svgRef.current?.focus();
  }, []);

  // Track the canvas size, and fit the table to it the first time it has a size.
  const fitted = useRef(false);
  useEffect(() => {
    const el = svgRef.current;
    if (el === null) return undefined;
    const measure = (): void => {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      setCanvas({ w: rect.width, h: rect.height });
      if (!fitted.current) {
        fitted.current = true;
        fit();
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [setCanvas, fit]);

  // The wheel must be able to cancel the page's own scrolling, which React's onWheel cannot.
  useEffect(() => {
    const el = svgRef.current;
    if (el === null) return undefined;
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      send({
        type: 'wheel',
        client: { x: event.clientX - rect.left, y: event.clientY - rect.top },
        deltaY: event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY,
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [send]);

  const position = useCallback(
    (event: { clientX: number; clientY: number }): { client: Point; world: Point } => {
      const rect = svgRef.current!.getBoundingClientRect();
      const client = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      return { client, world: screenToWorld(useBenchStore.getState().ui.view, client) };
    },
    [],
  );

  const onPointerDown = (event: PointerEvent<SVGSVGElement>): void => {
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    const p = position(event);
    send({
      type: 'pointerDown',
      ...p,
      button: event.button,
      shift: event.shiftKey,
      ctrl: event.ctrlKey || event.metaKey,
      space: spaceDown.current,
    });
  };
  const onPointerMove = (event: PointerEvent<SVGSVGElement>): void =>
    send({ type: 'pointerMove', ...position(event) });
  const onPointerUp = (event: PointerEvent<SVGSVGElement>): void => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    send({ type: 'pointerUp', ...position(event), shift: event.shiftKey });
  };

  // A right click: the object under it joins the selection if it was not in it, and the menu opens there.
  const onContextMenu = (event: MouseEvent<SVGSVGElement>): void => {
    event.preventDefault();
    const p = position(event);
    const state = useBenchStore.getState();
    const hit = hitTest(state.history.present, p.world, Math.max(WIRE_HIT, 5 / state.ui.view.zoom));
    if (hit !== undefined && !includesRef(state.ui.selection, hit)) {
      send({ type: 'select', refs: [hit], additive: false });
    } else if (hit === undefined && state.ui.selection.length > 0) {
      send({ type: 'select', refs: [], additive: false });
    }
    setMenu({ at: p.client });
  };

  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>): void => {
    if (event.key === ' ') {
      spaceDown.current = true;
      event.preventDefault();
      return;
    }
    // The menu key and Shift+F10 open the menu at the keyboard cursor, as a right click does with the pointer.
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      event.preventDefault();
      const state = useBenchStore.getState();
      setMenu({ at: worldToScreen(state.ui.view, state.ui.cursor) });
      return;
    }
    if (event.key === '?') {
      event.preventDefault();
      setHelp(true);
      return;
    }
    const ctrl = event.ctrlKey || event.metaKey;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const handled = ctrl ? ['z', 'y', 'a', 'd'].includes(key) : HANDLED.has(event.key);
    if (!handled) return;
    event.preventDefault();
    send({ type: 'key', key: event.key, shift: event.shiftKey, ctrl });
  };
  const onKeyUp = (event: KeyboardEvent<SVGSVGElement>): void => {
    if (event.key === ' ') spaceDown.current = false;
  };

  const onDragOver = (event: DragEvent<SVGSVGElement>): void => {
    if (event.dataTransfer.types.includes(DRAG_TYPE)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    }
  };
  const onDrop = (event: DragEvent<SVGSVGElement>): void => {
    const objectType = event.dataTransfer.getData(DRAG_TYPE);
    if (objectType === '') return;
    event.preventDefault();
    send({ type: 'drop', objectType, world: position(event).world });
    svgRef.current?.focus();
  };

  const { view, mode, selection } = ui;
  const dragging = mode.kind === 'dragging' && mode.moved ? mode : null;
  // The nets, read from what is seated. Redone only when a board, a part or a wire changes.
  const { nets, findings } = useFindings();
  const shown = useMemo(() => highlightNets(doc, nets, selection), [doc, nets, selection]);
  const lines = useMemo(() => doc.wires.map((w) => wirePolyline(doc, w)), [doc]);
  const occupied = useMemo(() => {
    const out = new Map<string, string[]>();
    const add = (boardId: string, hole: string): void => {
      out.set(boardId, [...(out.get(boardId) ?? []), hole]);
    };
    for (const p of doc.parts) {
      for (const h of Object.values(p.seating?.holes ?? {})) add(p.seating!.boardId, h);
    }
    for (const w of doc.wires)
      for (const s of [w.a, w.b]) if (s.kind === 'hole') add(s.boardId, s.hole);
    return out;
  }, [doc]);
  const highlightsByBoard = useMemo(() => {
    const out = new Map<string, NetHighlight[]>();
    for (const h of shown) out.set(h.boardId, [...(out.get(h.boardId) ?? []), h]);
    return out;
  }, [shown]);
  const dependents = useMemo(
    () => (dragging === null ? [] : dependentsOf(doc, dragging.refs)),
    [doc, dragging],
  );
  const target =
    ui.tool === 'wire' || mode.kind === 'endDrag'
      ? seatAt(doc, ui.pointer ?? ui.cursor, holeRadius(view.zoom))
      : undefined;
  const hover = target?.seat.kind === 'hole' ? target.seat : undefined;
  const none: readonly string[] = [];
  const noHighlights: readonly NetHighlight[] = [];
  const offsetFor = (ref: ObjectRef): { dx: number; dy: number } =>
    dragging !== null && (includesRef(dragging.refs, ref) || includesRef(dependents, ref))
      ? { dx: dragging.dx, dy: dragging.dy }
      : { dx: 0, dy: 0 };
  const selected = (ref: ObjectRef): boolean => includesRef(selection, ref);

  // What is picked up is a library entry or a type: the type it places, with the settings it is placed with.
  const armedPlace = ui.armed === null ? undefined : resolvePlaceable(ui.armed);
  const armedDef = armedPlace === undefined ? undefined : objectDef(armedPlace.type);
  const ghostAt = ui.pointer === null ? null : ui.snap ? snapPoint(ui.pointer, SNAP) : ui.pointer;

  return (
    <>
      <p id="vlab-canvas-help" className="visually-hidden">
        {t('vlab.canvas.help')}
      </p>
      <svg
        ref={svgRef}
        className={`vlab-canvas${ui.armed !== null ? ' is-armed' : ''}${ui.tool === 'pan' ? ' is-pan' : ''}`}
        role="application"
        aria-label={t('vlab.canvas.label')}
        aria-describedby="vlab-canvas-help"
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => send({ type: 'pointerLeave' })}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onContextMenu={onContextMenu}
      >
        <defs>
          <pattern id="vlab-grid" width={100} height={100} patternUnits="userSpaceOnUse">
            <path d="M100 0H0V100" fill="none" className="vlab-grid-line" strokeWidth={0.3} />
          </pattern>
        </defs>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.zoom})`} aria-hidden="true">
          <rect
            x={TABLE.x}
            y={TABLE.y}
            width={TABLE.w}
            height={TABLE.h}
            rx={6}
            className="vlab-table"
          />
          {ui.grid && (
            <rect
              x={TABLE.x}
              y={TABLE.y}
              width={TABLE.w}
              height={TABLE.h}
              rx={6}
              fill="url(#vlab-grid)"
            />
          )}

          {doc.boards.map((b) => (
            <BoardView
              key={b.id}
              board={b}
              selected={selected({ kind: 'board', id: b.id })}
              occupied={occupied.get(b.id) ?? none}
              highlights={highlightsByBoard.get(b.id) ?? noHighlights}
              hover={hover?.boardId === b.id ? hover.hole : undefined}
              {...offsetFor({ kind: 'board', id: b.id })}
            />
          ))}
          {doc.instruments.map((i) => (
            <InstrumentView
              key={i.id}
              instrument={i}
              selected={selected({ kind: 'instrument', id: i.id })}
              display={solution?.displays[i.id]}
              {...offsetFor({ kind: 'instrument', id: i.id })}
            />
          ))}
          {doc.parts.map((p) => (
            <PartView
              key={p.id}
              part={p}
              selected={selected({ kind: 'part', id: p.id })}
              level={
                solution?.leds[p.id] === undefined
                  ? 0
                  : Math.max(0, solution.leds[p.id]! / LED_RATED_CURRENT)
              }
              segments={segmentsOf(solution?.leds, p.id)}
              probe={solution?.probes?.[p.id]}
              {...offsetFor({ kind: 'part', id: p.id })}
            />
          ))}
          {doc.wires.map((w, i) => {
            const d = offsetFor({ kind: 'wire', id: w.id });
            const line = lines[i]!;
            return (
              <g
                key={w.id}
                transform={d.dx === 0 && d.dy === 0 ? undefined : `translate(${d.dx} ${d.dy})`}
              >
                <WireView wire={w} points={line} selected={selected({ kind: 'wire', id: w.id })} />
              </g>
            );
          })}
          {ui.pinLabels && <PinLabels parts={doc.parts} offset={offsetFor} />}
          <FindingBadges doc={doc} findings={findings} zoom={view.zoom} />
          {target !== undefined && target.seat.kind !== 'hole' && (
            <circle
              className="vlab-hole-hover"
              cx={target.point.x}
              cy={target.point.y}
              r={target.seat.kind === 'jack' ? 4.8 : 2.4}
              pointerEvents="none"
            />
          )}
          {mode.kind === 'wiring' &&
            (() => {
              const start = seatPoint(doc, mode.from);
              return start === undefined ? null : (
                <WirePreview points={[start, ...mode.bends, mode.current]} colour={ui.wireColour} />
              );
            })()}
          {mode.kind === 'endDrag' &&
            (() => {
              const wire = doc.wires.find((w) => w.id === mode.wireId);
              const other =
                wire === undefined ? undefined : seatPoint(doc, mode.end === 'a' ? wire.b : wire.a);
              return other === undefined ? null : (
                <WirePreview points={[other, mode.current]} colour={wire!.colour} />
              );
            })()}
          {[...doc.instruments, ...doc.parts].map((o) => {
            const def = objectDef(o.type);
            if (def === undefined) return null;
            const ref = { kind: def.kind, id: o.id } as ObjectRef;
            const d = offsetFor(ref);
            const box = boundsOf({ x: o.x + d.dx, y: o.y + d.dy }, o.rotation, def.size);
            const size = def.kind === 'instrument' ? 6 : 2.4;
            return (
              <RefLabel
                key={`l${o.id}`}
                text={o.ref}
                x={box.x + box.w / 2}
                y={box.y - size * 0.5}
                size={size}
              />
            );
          })}

          {ghostAt !== null && armedDef !== undefined && (
            <g
              transform={`translate(${ghostAt.x} ${ghostAt.y})`}
              opacity={0.6}
              pointerEvents="none"
            >
              {armedDef.kind === 'part' ? (
                <PartArt
                  type={armedDef.type}
                  params={{ ...defaultParams(armedDef), ...armedPlace?.preset }}
                />
              ) : (
                <InstrumentArt type={armedDef.type} />
              )}
            </g>
          )}

          {mode.kind === 'marquee' &&
            (() => {
              const r = rectFromPoints(mode.start, mode.current);
              return (
                <rect
                  className="vlab-marquee"
                  x={r.x}
                  y={r.y}
                  width={r.w}
                  height={r.h}
                  vectorEffect="non-scaling-stroke"
                />
              );
            })()}

          <circle
            className="vlab-cursor"
            cx={ui.cursor.x}
            cy={ui.cursor.y}
            r={PITCH}
            vectorEffect="non-scaling-stroke"
          />
          <SeatTip doc={doc} zoom={view.zoom} />
        </g>
      </svg>
      {menu !== null && <ContextMenu menu={menu} selection={selection} onClose={closeMenu} />}
    </>
  );
}

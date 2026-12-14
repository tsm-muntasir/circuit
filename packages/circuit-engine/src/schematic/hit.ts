import { COMPONENT_DEFS } from '../model/elements.ts';
import {
  distance,
  distancePointToSegment,
  endpointPosition,
  terminalPosition,
  wirePolyline,
} from './geometry.ts';
import type { Endpoint, Point, SchematicComponent, SchematicDocument } from './types.ts';
import type { Selection } from './commands.ts';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Hit =
  | { kind: 'terminal'; endpoint: Endpoint; position: Point }
  | { kind: 'junction'; id: string }
  | { kind: 'component'; id: string }
  | { kind: 'wire'; id: string }
  | { kind: 'label'; id: string };

export interface HitOptions {
  /** How close to a terminal or junction counts as a hit, in document units. */
  terminalRadius?: number;
  /** How close to a wire counts as a hit. */
  wireTolerance?: number;
}

/**
 * Box around a component, from its terminals, never smaller than two grid cells each way so
 * that a flat two-terminal part is still easy to click.
 */
export function componentBounds(component: SchematicComponent, gridSize: number): Rect {
  const points = COMPONENT_DEFS[component.type].terminals
    .map((terminal) => terminalPosition(component, terminal, gridSize))
    .filter((p): p is Point => p !== undefined);
  let minX = Math.min(...points.map((p) => p.x));
  let maxX = Math.max(...points.map((p) => p.x));
  let minY = Math.min(...points.map((p) => p.y));
  let maxY = Math.max(...points.map((p) => p.y));
  const minimum = 2 * gridSize;
  if (maxX - minX < minimum) {
    const mid = (minX + maxX) / 2;
    minX = mid - minimum / 2;
    maxX = mid + minimum / 2;
  }
  if (maxY - minY < minimum) {
    const mid = (minY + maxY) / 2;
    minY = mid - minimum / 2;
    maxY = mid + minimum / 2;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function contains(rect: Rect, p: Point): boolean {
  return (
    p.x >= rect.x && p.x <= rect.x + rect.width && p.y >= rect.y && p.y <= rect.y + rect.height
  );
}

function intersects(a: Rect, b: Rect): boolean {
  return (
    a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height
  );
}

/**
 * What is under a point. Terminals win over junctions, junctions over component bodies,
 * bodies over wires, so that connection points stay reachable on a crowded drawing.
 * Components drawn later (higher ids) win over earlier ones where they overlap.
 */
export function hitTest(
  doc: SchematicDocument,
  point: Point,
  options: HitOptions = {},
): Hit | undefined {
  const grid = doc.settings.gridSize;
  const terminalRadius = options.terminalRadius ?? grid * 0.4;
  const wireTolerance = options.wireTolerance ?? grid * 0.3;

  let bestTerminal: { hit: Hit; gap: number } | undefined;
  for (const component of Object.values(doc.components)) {
    for (const terminal of COMPONENT_DEFS[component.type].terminals) {
      const position = terminalPosition(component, terminal, grid);
      if (position === undefined) continue;
      const gap = distance(point, position);
      if (gap <= terminalRadius && (bestTerminal === undefined || gap < bestTerminal.gap)) {
        bestTerminal = {
          gap,
          hit: {
            kind: 'terminal',
            endpoint: { kind: 'terminal', componentId: component.id, terminal },
            position,
          },
        };
      }
    }
  }
  if (bestTerminal !== undefined) return bestTerminal.hit;

  let bestJunction: { id: string; gap: number } | undefined;
  for (const junction of Object.values(doc.junctions)) {
    const gap = distance(point, junction.position);
    if (gap <= terminalRadius && (bestJunction === undefined || gap < bestJunction.gap)) {
      bestJunction = { id: junction.id, gap };
    }
  }
  if (bestJunction !== undefined) return { kind: 'junction', id: bestJunction.id };

  const components = Object.values(doc.components);
  for (let i = components.length - 1; i >= 0; i -= 1) {
    const component = components[i]!;
    if (contains(componentBounds(component, grid), point)) {
      return { kind: 'component', id: component.id };
    }
  }

  let bestWire: { id: string; gap: number } | undefined;
  for (const wire of Object.values(doc.wires)) {
    const polyline = wirePolyline(doc, wire);
    if (polyline === undefined) continue;
    for (let i = 0; i < polyline.length - 1; i += 1) {
      const gap = distancePointToSegment(point, polyline[i]!, polyline[i + 1]!);
      if (gap <= wireTolerance && (bestWire === undefined || gap < bestWire.gap)) {
        bestWire = { id: wire.id, gap };
      }
    }
  }
  if (bestWire !== undefined) return { kind: 'wire', id: bestWire.id };

  for (const label of Object.values(doc.netLabels)) {
    if (distance(point, label.position) <= grid) return { kind: 'label', id: label.id };
  }
  return undefined;
}

/**
 * Items for a rubber-band selection. Components that touch the box are selected, junctions
 * and net labels inside it, and wires only when they lie entirely inside.
 */
export function itemsInRect(doc: SchematicDocument, rect: Rect): Required<Selection> {
  const grid = doc.settings.gridSize;
  const componentIds = Object.values(doc.components)
    .filter((c) => intersects(componentBounds(c, grid), rect))
    .map((c) => c.id);
  const junctionIds = Object.values(doc.junctions)
    .filter((j) => contains(rect, j.position))
    .map((j) => j.id);
  const netLabelIds = Object.values(doc.netLabels)
    .filter((l) => contains(rect, l.position))
    .map((l) => l.id);
  const wireIds = Object.values(doc.wires)
    .filter((wire) => {
      const polyline = wirePolyline(doc, wire);
      return polyline !== undefined && polyline.every((p) => contains(rect, p));
    })
    .map((w) => w.id);
  return { componentIds, junctionIds, wireIds, netLabelIds };
}

/** Closest point on a wire to `point`, for dropping a wire end on the middle of a wire. */
export function nearestPointOnWire(
  doc: SchematicDocument,
  wireId: string,
  point: Point,
): Point | undefined {
  const wire = doc.wires[wireId];
  if (wire === undefined) return undefined;
  const polyline = wirePolyline(doc, wire);
  if (polyline === undefined) return undefined;
  let best: { point: Point; gap: number } | undefined;
  for (let i = 0; i < polyline.length - 1; i += 1) {
    const a = polyline[i]!;
    const b = polyline[i + 1]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;
    const t =
      lengthSquared === 0
        ? 0
        : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
    const candidate = { x: a.x + t * dx, y: a.y + t * dy };
    const gap = distance(point, candidate);
    if (best === undefined || gap < best.gap) best = { point: candidate, gap };
  }
  return best?.point;
}

export function positionOfEndpoint(doc: SchematicDocument, endpoint: Endpoint): Point | undefined {
  return endpointPosition(doc, endpoint);
}

/**
 * Smallest box around everything drawn, grown by `margin`. Used to fit the view and to size
 * exported images. `undefined` for an empty drawing.
 */
export function documentBounds(doc: SchematicDocument, margin = 0): Rect | undefined {
  const grid = doc.settings.gridSize;
  const xs: number[] = [];
  const ys: number[] = [];
  const add = (x: number, y: number): void => {
    xs.push(x);
    ys.push(y);
  };
  for (const component of Object.values(doc.components)) {
    const b = componentBounds(component, grid);
    add(b.x, b.y - grid * 0.8); // room for the reference label above
    add(b.x + b.width, b.y + b.height + grid * 0.9); // and the value label below
  }
  for (const junction of Object.values(doc.junctions))
    add(junction.position.x, junction.position.y);
  for (const wire of Object.values(doc.wires)) {
    for (const p of wirePolyline(doc, wire) ?? []) add(p.x, p.y);
  }
  for (const label of Object.values(doc.netLabels)) {
    add(label.position.x, label.position.y - grid * 0.6);
    add(label.position.x + label.name.length * 8, label.position.y);
  }
  if (xs.length === 0) return undefined;
  const minX = Math.min(...xs) - margin;
  const minY = Math.min(...ys) - margin;
  return {
    x: minX,
    y: minY,
    width: Math.max(...xs) + margin - minX,
    height: Math.max(...ys) + margin - minY,
  };
}

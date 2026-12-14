import type { ComponentType } from '../model/elements.ts';
import type {
  Endpoint,
  Point,
  Rotation,
  SchematicComponent,
  SchematicDocument,
  Wire,
} from './types.ts';

/**
 * Terminal positions in grid cells, relative to the component origin, for the unrotated and
 * unflipped part. Symbols are drawn on the same grid so wires always land on grid points.
 * Two-terminal parts lie horizontally: terminal 1 on the left, terminal 2 on the right.
 */
const TWO_TERMINAL = (first: string, second: string): Record<string, Point> => ({
  [first]: { x: -2, y: 0 },
  [second]: { x: 2, y: 0 },
});

/** Output on the vertical axis, control port on the left. */
const FOUR_TERMINAL_SOURCE: Record<string, Point> = {
  P: { x: 0, y: -2 },
  N: { x: 0, y: 2 },
  CP: { x: -3, y: -1 },
  CN: { x: -3, y: 1 },
};

export const TERMINAL_LAYOUT: Readonly<Record<ComponentType, Readonly<Record<string, Point>>>> = {
  resistor: TWO_TERMINAL('A', 'B'),
  capacitor: TWO_TERMINAL('A', 'B'),
  inductor: TWO_TERMINAL('A', 'B'),
  dc_voltage: TWO_TERMINAL('P', 'N'),
  dc_current: TWO_TERMINAL('A', 'B'),
  ac_voltage: TWO_TERMINAL('P', 'N'),
  ac_current: TWO_TERMINAL('A', 'B'),
  ground: { G: { x: 0, y: 0 } },
  open: TWO_TERMINAL('A', 'B'),
  short: TWO_TERMINAL('A', 'B'),
  switch: TWO_TERMINAL('A', 'B'),
  vcvs: FOUR_TERMINAL_SOURCE,
  vccs: FOUR_TERMINAL_SOURCE,
  ccvs: { P: { x: 0, y: -2 }, N: { x: 0, y: 2 } },
  cccs: TWO_TERMINAL('A', 'B'),
  opamp_ideal: { INP: { x: -3, y: -1 }, INN: { x: -3, y: 1 }, OUT: { x: 3, y: 0 } },
  amplifier_ideal: { IN: { x: -3, y: 0 }, OUT: { x: 3, y: 0 } },
  transformer_ideal: {
    P1: { x: -3, y: -2 },
    P2: { x: -3, y: 2 },
    S1: { x: 3, y: -2 },
    S2: { x: 3, y: 2 },
  },
  coupled_inductors: {
    A1: { x: -3, y: -2 },
    B1: { x: -3, y: 2 },
    A2: { x: 3, y: -2 },
    B2: { x: 3, y: 2 },
  },
  diode: TWO_TERMINAL('A', 'K'),
  zener: TWO_TERMINAL('A', 'K'),
  led: TWO_TERMINAL('A', 'K'),
  bjt_npn: { C: { x: 2, y: -2 }, B: { x: -2, y: 0 }, E: { x: 2, y: 2 } },
  bjt_pnp: { C: { x: 2, y: -2 }, B: { x: -2, y: 0 }, E: { x: 2, y: 2 } },
  mosfet_n: { D: { x: 2, y: -2 }, G: { x: -2, y: 0 }, S: { x: 2, y: 2 } },
  mosfet_p: { D: { x: 2, y: -2 }, G: { x: -2, y: 0 }, S: { x: 2, y: 2 } },
  relay: {
    COILP: { x: -3, y: -2 },
    COILN: { x: -3, y: 2 },
    COM: { x: 3, y: -2 },
    NO: { x: 3, y: 0 },
    NC: { x: 3, y: 2 },
  },
};

/** Avoids -0 so results compare equal with toEqual-style checks. */
function clean(n: number): number {
  return n === 0 ? 0 : n;
}

/** Apply flip (first) and then clockwise rotation (screen coordinates, y grows downwards). */
export function transformLocal(
  point: Point,
  rotation: Rotation,
  flip: { h: boolean; v: boolean },
): Point {
  const x = flip.h ? -point.x : point.x;
  const y = flip.v ? -point.y : point.y;
  switch (rotation) {
    case 0:
      return { x: clean(x), y: clean(y) };
    case 90:
      return { x: clean(-y), y: clean(x) };
    case 180:
      return { x: clean(-x), y: clean(-y) };
    case 270:
      return { x: clean(y), y: clean(-x) };
  }
}

export function terminalPosition(
  component: SchematicComponent,
  terminal: string,
  gridSize: number,
): Point | undefined {
  const local = TERMINAL_LAYOUT[component.type]?.[terminal];
  if (local === undefined) return undefined;
  const t = transformLocal(local, component.rotation, component.flip);
  return { x: component.position.x + t.x * gridSize, y: component.position.y + t.y * gridSize };
}

export function endpointPosition(doc: SchematicDocument, endpoint: Endpoint): Point | undefined {
  if (endpoint.kind === 'junction') return doc.junctions[endpoint.junctionId]?.position;
  const component = doc.components[endpoint.componentId];
  if (component === undefined) return undefined;
  return terminalPosition(component, endpoint.terminal, doc.settings.gridSize);
}

/** The drawn path of a wire: start, bend points, end. `undefined` if an endpoint is missing. */
export function wirePolyline(doc: SchematicDocument, wire: Wire): Point[] | undefined {
  const start = endpointPosition(doc, wire.from);
  const end = endpointPosition(doc, wire.to);
  if (start === undefined || end === undefined) return undefined;
  return [start, ...wire.waypoints, end];
}

export function snapToGrid(value: number, gridSize: number): number {
  return clean(Math.round(value / gridSize) * gridSize);
}

export function snapPoint(point: Point, gridSize: number): Point {
  return { x: snapToGrid(point.x, gridSize), y: snapToGrid(point.y, gridSize) };
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function distancePointToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return distance(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  return distance(p, { x: a.x + t * dx, y: a.y + t * dy });
}

/** Index of the first segment of the polyline that passes within `tolerance` of the point, or -1. */
export function segmentIndexAt(polyline: readonly Point[], point: Point, tolerance = 1e-6): number {
  for (let i = 0; i < polyline.length - 1; i += 1) {
    if (distancePointToSegment(point, polyline[i]!, polyline[i + 1]!) <= tolerance) return i;
  }
  return -1;
}

function orientation(a: Point, b: Point, c: Point): number {
  const value = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  return value > 0 ? 1 : value < 0 ? -1 : 0;
}

/**
 * True when two segments cross at a point interior to both. Touching at an end, or running
 * along each other, does not count. Used to report crossings that are not connections.
 */
export function segmentsProperlyCross(a1: Point, a2: Point, b1: Point, b2: Point): boolean {
  const o1 = orientation(a1, a2, b1);
  const o2 = orientation(a1, a2, b2);
  const o3 = orientation(b1, b2, a1);
  const o4 = orientation(b1, b2, a2);
  return o1 * o2 === -1 && o3 * o4 === -1;
}

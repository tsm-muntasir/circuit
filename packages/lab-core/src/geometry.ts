/**
 * Plane geometry for the bench. Lengths are millimetres in document space, x to the right and y down.
 * Rotation is in degrees, clockwise on the screen, in steps of 90.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  w: number;
  h: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Rotation = 0 | 90 | 180 | 270;

/** The distance between neighbouring holes of a solderless breadboard: 0.1 inch. */
export const PITCH = 2.54;

export const ROTATIONS: readonly Rotation[] = [0, 90, 180, 270];

export function isRotation(value: number): value is Rotation {
  return value === 0 || value === 90 || value === 180 || value === 270;
}

/** The rotation after turning by `delta` degrees (a multiple of 90, either way). */
export function turn(rotation: Rotation, delta: number): Rotation {
  const turned = (((rotation + delta) % 360) + 360) % 360;
  return isRotation(turned) ? turned : rotation;
}

/** Rotate a vector about the origin. Exact for the four rotations: no rounding error from sin and cos. */
export function rotateVector(v: Point, rotation: Rotation): Point {
  switch (rotation) {
    case 0:
      return { x: v.x, y: v.y };
    case 90:
      return { x: -v.y, y: v.x };
    case 180:
      return { x: -v.x, y: -v.y };
    case 270:
      return { x: v.y, y: -v.x };
  }
}

/** Where a point given in an object's own frame (origin at its centre) lies on the bench. */
export function toWorld(centre: Point, rotation: Rotation, local: Point): Point {
  const r = rotateVector(local, rotation);
  return { x: centre.x + r.x, y: centre.y + r.y };
}

/** The inverse of `toWorld`. */
export function toLocal(centre: Point, rotation: Rotation, world: Point): Point {
  return rotateVector({ x: world.x - centre.x, y: world.y - centre.y }, turn(0, -rotation));
}

/** Round to the nearest multiple of `step`. Avoids a negative zero. */
export function snap(value: number, step: number): number {
  const snapped = Math.round(value / step) * step;
  return snapped === 0 ? 0 : snapped;
}

export function snapPoint(p: Point, step: number): Point {
  return { x: snap(p.x, step), y: snap(p.y, step) };
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** The box, in the bench frame, that holds an object of `size` centred at `centre` and turned by `rotation`. */
export function boundsOf(centre: Point, rotation: Rotation, size: Size): Rect {
  const swap = rotation === 90 || rotation === 270;
  const w = swap ? size.h : size.w;
  const h = swap ? size.w : size.h;
  return { x: centre.x - w / 2, y: centre.y - h / 2, w, h };
}

export function rectContains(rect: Rect, p: Point): boolean {
  return p.x >= rect.x && p.x <= rect.x + rect.w && p.y >= rect.y && p.y <= rect.y + rect.h;
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
}

/** The rectangle with these two opposite corners, whichever way they were dragged. */
export function rectFromPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
  };
}

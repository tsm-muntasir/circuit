import type { Point } from './types.ts';

/**
 * Bend points for an orthogonal (horizontal and vertical only) wire between two points.
 * Returns none when the points are already aligned, and one elbow otherwise.
 * `horizontalFirst` chooses which way the wire leaves the start.
 */
export function routeOrthogonal(start: Point, end: Point, horizontalFirst = true): Point[] {
  if (start.x === end.x || start.y === end.y) return [];
  return horizontalFirst ? [{ x: end.x, y: start.y }] : [{ x: start.x, y: end.y }];
}

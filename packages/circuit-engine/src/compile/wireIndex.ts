import type { Point } from '../schematic/types.ts';

/**
 * A spatial index of wires, so that "which wires pass through this point?" looks at the few wires near it instead
 * of all of them. The space is cut into square cells; each wire is listed in every cell that its segments touch,
 * widened by `margin`, and a point looks only in its own cell. Wires keep the order they were added in, so what
 * is found does not depend on how the index was built.
 *
 * The answer is a superset: wires that may pass through the point. The caller checks the exact distance.
 */
export interface WireIndex<W> {
  /** The wires whose cells include the point, in the order they were added. */
  near(point: Point): readonly W[];
}

export function createWireIndex<W extends { polyline: readonly Point[] }>(
  wires: readonly W[],
  cellSize: number,
  margin: number,
): WireIndex<W> {
  const cells = new Map<string, W[]>();
  const key = (cx: number, cy: number): string => `${cx},${cy}`;
  for (const wire of wires) {
    const seen = new Set<string>();
    const poly = wire.polyline;
    for (let i = 0; i + 1 < poly.length; i += 1) {
      const a = poly[i]!;
      const b = poly[i + 1]!;
      const x0 = Math.floor((Math.min(a.x, b.x) - margin) / cellSize);
      const x1 = Math.floor((Math.max(a.x, b.x) + margin) / cellSize);
      const y0 = Math.floor((Math.min(a.y, b.y) - margin) / cellSize);
      const y1 = Math.floor((Math.max(a.y, b.y) + margin) / cellSize);
      for (let cx = x0; cx <= x1; cx += 1) {
        for (let cy = y0; cy <= y1; cy += 1) {
          const k = key(cx, cy);
          if (seen.has(k)) continue;
          seen.add(k);
          const list = cells.get(k);
          if (list === undefined) cells.set(k, [wire]);
          else list.push(wire);
        }
      }
    }
  }
  return {
    near: (point) =>
      cells.get(key(Math.floor(point.x / cellSize), Math.floor(point.y / cellSize))) ?? [],
  };
}

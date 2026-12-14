import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { distancePointToSegment } from '../schematic/geometry.ts';
import type { Point } from '../schematic/types.ts';
import { createWireIndex } from './wireIndex.ts';

interface W {
  id: string;
  polyline: Point[];
}

function lcg(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const onWire = (w: W, p: Point, margin: number): boolean =>
  w.polyline.some(
    (a, i) =>
      i + 1 < w.polyline.length && distancePointToSegment(p, a, w.polyline[i + 1]!) <= margin,
  );

describe('wire index', () => {
  it('finds every wire that passes within the margin of a point, and keeps them in order', () => {
    const next = lcg(5);
    const wires: W[] = Array.from({ length: 150 }, (_, n) => {
      const start = { x: Math.floor(next() * 40) * 20, y: Math.floor(next() * 30) * 20 };
      const mid = { x: start.x + Math.floor(next() * 8) * 20, y: start.y };
      const end = { x: mid.x, y: mid.y + Math.floor(next() * 6) * 20 };
      return { id: `w${n}`, polyline: [start, mid, end] };
    });
    const grid = 20;
    const margin = 1e-6;
    const index = createWireIndex(wires, grid, margin);
    for (let trial = 0; trial < 400; trial += 1) {
      const point = { x: Math.floor(next() * 50) * 20, y: Math.floor(next() * 36) * 20 };
      const expected = wires.filter((w) => onWire(w, point, margin)).map((w) => w.id);
      const found = index.near(point).map((w) => w.id);
      for (const id of expected)
        assert.ok(found.includes(id), `missed ${id} at ${point.x},${point.y}`);
      // In the order they were added, and each once.
      assert.deepEqual(
        found,
        [...new Set(found)].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))),
      );
    }
  });

  it('finds a wire for a point on a cell boundary and for one a rounding error off it', () => {
    const wires: W[] = [
      {
        id: 'a',
        polyline: [
          { x: 0, y: 40 },
          { x: 100, y: 40 },
        ],
      },
    ];
    const index = createWireIndex(wires, 20, 1e-6);
    for (const p of [
      { x: 40, y: 40 },
      { x: 40, y: 40 + 5e-7 },
      { x: 40, y: 40 - 5e-7 },
      { x: 100, y: 40 },
      { x: 0, y: 40 },
    ]) {
      assert.deepEqual(
        index.near(p).map((w) => w.id),
        ['a'],
        `${p.x},${p.y}`,
      );
    }
  });

  it('looks at nothing far from every wire', () => {
    const index = createWireIndex(
      [
        {
          id: 'a',
          polyline: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
          ],
        },
      ],
      20,
      1e-6,
    );
    assert.deepEqual(index.near({ x: 5000, y: 5000 }), []);
  });

  it('indexes a wire that is a single point or has no segments without failing', () => {
    const index = createWireIndex([{ id: 'dot', polyline: [{ x: 10, y: 10 }] }], 20, 1e-6);
    assert.deepEqual(index.near({ x: 10, y: 10 }), []);
  });

  it('handles negative coordinates', () => {
    const index = createWireIndex(
      [
        {
          id: 'n',
          polyline: [
            { x: -100, y: -40 },
            { x: -20, y: -40 },
          ],
        },
      ],
      20,
      1e-6,
    );
    assert.deepEqual(
      index.near({ x: -60, y: -40 }).map((w) => w.id),
      ['n'],
    );
  });
});

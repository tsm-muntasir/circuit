import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  distancePointToSegment,
  segmentIndexAt,
  segmentsProperlyCross,
  snapToGrid,
  terminalPosition,
  transformLocal,
} from './geometry.ts';
import type { Rotation, SchematicComponent } from './types.ts';

const ROTATIONS: Rotation[] = [0, 90, 180, 270];
const FLIPS = [
  { h: false, v: false },
  { h: true, v: false },
  { h: false, v: true },
  { h: true, v: true },
];

function resistor(rotation: Rotation, flip = { h: false, v: false }): SchematicComponent {
  return {
    id: 'c1',
    type: 'resistor',
    ref: 'R1',
    position: { x: 100, y: 100 },
    rotation,
    flip,
    params: {},
  };
}

describe('transformLocal', () => {
  it('rotates clockwise on screen: right becomes down', () => {
    const none = { h: false, v: false };
    assert.deepEqual(transformLocal({ x: 1, y: 0 }, 90, none), { x: 0, y: 1 });
    assert.deepEqual(transformLocal({ x: 1, y: 0 }, 180, none), { x: -1, y: 0 });
    assert.deepEqual(transformLocal({ x: 1, y: 0 }, 270, none), { x: 0, y: -1 });
  });

  it('mirrors before rotating', () => {
    assert.deepEqual(transformLocal({ x: 2, y: 1 }, 0, { h: true, v: false }), { x: -2, y: 1 });
    assert.deepEqual(transformLocal({ x: 2, y: 1 }, 0, { h: false, v: true }), { x: 2, y: -1 });
    // flip h then rotate 90: (2,1) -> (-2,1) -> (-1,-2)
    assert.deepEqual(transformLocal({ x: 2, y: 1 }, 90, { h: true, v: false }), { x: -1, y: -2 });
  });

  it('gives eight distinct orientations for an asymmetric point', () => {
    const seen = new Set<string>();
    for (const rotation of ROTATIONS) {
      for (const flip of FLIPS) {
        const p = transformLocal({ x: 2, y: 1 }, rotation, flip);
        seen.add(`${p.x},${p.y}`);
      }
    }
    assert.equal(seen.size, 8);
  });

  it('four quarter turns return to the start, and never produce negative zero', () => {
    let p = { x: 3, y: 0 };
    const none = { h: false, v: false };
    for (let i = 0; i < 4; i += 1) p = transformLocal(p, 90, none);
    assert.deepEqual(p, { x: 3, y: 0 });
    for (const rotation of ROTATIONS) {
      for (const flip of FLIPS) {
        const q = transformLocal({ x: 2, y: 0 }, rotation, flip);
        assert.ok(!Object.is(q.x, -0) && !Object.is(q.y, -0));
      }
    }
  });
});

describe('terminalPosition', () => {
  it('places terminals on the grid around the origin for all 16 orientations', () => {
    for (const rotation of ROTATIONS) {
      for (const flip of FLIPS) {
        const component = resistor(rotation, flip);
        const a = terminalPosition(component, 'A', 20)!;
        const b = terminalPosition(component, 'B', 20)!;
        for (const p of [a, b]) {
          assert.equal(p.x % 20, 0);
          assert.equal(p.y % 20, 0);
        }
        // The two terminals are always 80 px apart, centred on the origin.
        assert.equal(Math.hypot(a.x - b.x, a.y - b.y), 80);
        assert.deepEqual({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, { x: 100, y: 100 });
      }
    }
  });

  it('matches the expected position for a rotated resistor', () => {
    assert.deepEqual(terminalPosition(resistor(90), 'A', 20), { x: 100, y: 60 });
    assert.deepEqual(terminalPosition(resistor(90), 'B', 20), { x: 100, y: 140 });
  });

  it('returns undefined for a terminal the part does not have', () => {
    assert.equal(terminalPosition(resistor(0), 'Z', 20), undefined);
  });
});

describe('snapToGrid', () => {
  it('rounds to the nearest grid line', () => {
    assert.equal(snapToGrid(29, 20), 20);
    assert.equal(snapToGrid(31, 20), 40);
    assert.equal(snapToGrid(-31, 20), -40);
  });

  it('never returns negative zero', () => {
    assert.ok(!Object.is(snapToGrid(-4, 20), -0));
  });
});

describe('segments', () => {
  const a1 = { x: 0, y: 0 };
  const a2 = { x: 10, y: 0 };

  it('detects a proper crossing', () => {
    assert.equal(segmentsProperlyCross(a1, a2, { x: 5, y: -5 }, { x: 5, y: 5 }), true);
  });

  it('does not count touching, T-contact, collinear overlap or parallel segments', () => {
    assert.equal(segmentsProperlyCross(a1, a2, { x: 10, y: 0 }, { x: 10, y: 5 }), false);
    assert.equal(segmentsProperlyCross(a1, a2, { x: 5, y: 0 }, { x: 5, y: 5 }), false);
    assert.equal(segmentsProperlyCross(a1, a2, { x: 5, y: 0 }, { x: 15, y: 0 }), false);
    assert.equal(segmentsProperlyCross(a1, a2, { x: 0, y: 5 }, { x: 10, y: 5 }), false);
  });

  it('measures the distance from a point to a segment', () => {
    assert.equal(distancePointToSegment({ x: 5, y: 3 }, a1, a2), 3);
    assert.equal(distancePointToSegment({ x: 13, y: 4 }, a1, a2), 5);
    assert.equal(distancePointToSegment({ x: 1, y: 1 }, a1, a1), Math.SQRT2);
  });

  it('finds which segment of a polyline a point lies on', () => {
    const polyline = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ];
    assert.equal(segmentIndexAt(polyline, { x: 4, y: 0 }), 0);
    assert.equal(segmentIndexAt(polyline, { x: 10, y: 6 }), 1);
    assert.equal(segmentIndexAt(polyline, { x: 4, y: 1 }), -1);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  PITCH,
  boundsOf,
  rectContains,
  rectFromPoints,
  rectsOverlap,
  rotateVector,
  snap,
  snapPoint,
  toLocal,
  toWorld,
  turn,
} from './geometry.ts';
import type { Rotation } from './geometry.ts';

describe('rotation', () => {
  it('turns clockwise on the screen, where y points down', () => {
    assert.deepEqual(rotateVector({ x: 1, y: 0 }, 90), { x: -0, y: 1 });
    assert.deepEqual(rotateVector({ x: 1, y: 0 }, 180), { x: -1, y: -0 });
    assert.deepEqual(rotateVector({ x: 1, y: 0 }, 270), { x: 0, y: -1 });
  });

  it('four quarter turns come back to the start', () => {
    let r: Rotation = 0;
    for (let i = 0; i < 4; i += 1) r = turn(r, 90);
    assert.equal(r, 0);
    assert.equal(turn(0, -90), 270);
    assert.equal(turn(90, -180), 270);
    assert.equal(turn(270, 450), 0);
  });

  it('refuses an angle that is not a multiple of 90 by keeping the rotation', () => {
    assert.equal(turn(90, 45), 90);
  });

  it('toLocal undoes toWorld for every rotation', () => {
    const centre = { x: 12.7, y: -5.08 };
    for (const rotation of [0, 90, 180, 270] as const) {
      const local = { x: 3.81, y: -7.62 };
      const world = toWorld(centre, rotation, local);
      const back = toLocal(centre, rotation, world);
      assert.ok(
        Math.abs(back.x - local.x) < 1e-12 && Math.abs(back.y - local.y) < 1e-12,
        `${rotation}`,
      );
    }
  });
});

describe('snapping and boxes', () => {
  it('rounds to the grid and never returns negative zero', () => {
    assert.equal(snap(1.3, PITCH / 2), PITCH / 2);
    assert.ok(Object.is(snap(-0.1, 1), 0));
    assert.deepEqual(snapPoint({ x: 2.6, y: 4.9 }, PITCH), { x: PITCH, y: 2 * PITCH });
  });

  it('swaps width and height for a quarter turn', () => {
    const r = boundsOf({ x: 0, y: 0 }, 90, { w: 10, h: 4 });
    assert.deepEqual(r, { x: -2, y: -5, w: 4, h: 10 });
    assert.deepEqual(boundsOf({ x: 0, y: 0 }, 180, { w: 10, h: 4 }), { x: -5, y: -2, w: 10, h: 4 });
  });

  it('tests containment and overlap, edges included', () => {
    const r = { x: 0, y: 0, w: 10, h: 10 };
    assert.ok(rectContains(r, { x: 10, y: 10 }));
    assert.ok(!rectContains(r, { x: 10.01, y: 5 }));
    assert.ok(rectsOverlap(r, { x: 10, y: 0, w: 5, h: 5 }));
    assert.ok(!rectsOverlap(r, { x: 10.5, y: 0, w: 5, h: 5 }));
  });

  it('makes a rectangle from any two corners', () => {
    assert.deepEqual(rectFromPoints({ x: 5, y: 1 }, { x: 2, y: 9 }), { x: 2, y: 1, w: 3, h: 8 });
  });
});

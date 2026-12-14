import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DocBuilder } from '../testing/builder.ts';
import {
  componentBounds,
  documentBounds,
  hitTest,
  itemsInRect,
  nearestPointOnWire,
} from './hit.ts';
import { createEmptyDocument } from './types.ts';
import { routeOrthogonal } from './routing.ts';

function scene() {
  const b = new DocBuilder();
  const r1 = b.add('resistor', 100, 100); // A (60,100)  B (140,100)
  const r2 = b.add('resistor', 300, 100); // A (260,100) B (340,100)
  const w = b.wire(b.t(r1, 'B'), b.t(r2, 'A')); // (140,100) -> (260,100)
  const j = b.junction(200, 200);
  return { b, r1, r2, w, j };
}

describe('hitTest', () => {
  it('finds a terminal near a point, and prefers it over the body', () => {
    const { b, r1 } = scene();
    const hit = hitTest(b.doc, { x: 62, y: 101 });
    assert.equal(hit?.kind, 'terminal');
    if (hit?.kind === 'terminal') {
      assert.deepEqual(hit.endpoint, { kind: 'terminal', componentId: r1, terminal: 'A' });
      assert.deepEqual(hit.position, { x: 60, y: 100 });
    }
  });

  it('finds a component body away from its terminals', () => {
    const { b, r1 } = scene();
    assert.deepEqual(hitTest(b.doc, { x: 100, y: 105 }), { kind: 'component', id: r1 });
  });

  it('finds a junction and a wire', () => {
    const { b, w, j } = scene();
    assert.deepEqual(hitTest(b.doc, { x: 201, y: 199 }), { kind: 'junction', id: j });
    assert.deepEqual(hitTest(b.doc, { x: 200, y: 103 }), { kind: 'wire', id: w });
  });

  it('returns nothing over empty canvas', () => {
    const { b } = scene();
    assert.equal(hitTest(b.doc, { x: 500, y: 500 }), undefined);
  });

  it('gives a flat part a body at least two cells tall, so it can be clicked', () => {
    const { b, r1 } = scene();
    const bounds = componentBounds(b.doc.components[r1]!, 20);
    assert.equal(bounds.height, 40);
    assert.equal(bounds.width, 80);
  });
});

describe('itemsInRect', () => {
  it('selects parts that touch the box, and wires only when fully inside', () => {
    const { b, r1, r2, w } = scene();
    const left = itemsInRect(b.doc, { x: 40, y: 80, width: 120, height: 40 });
    assert.deepEqual(left.componentIds, [r1]);
    assert.deepEqual(left.wireIds, []);

    const all = itemsInRect(b.doc, { x: 0, y: 0, width: 500, height: 300 });
    assert.deepEqual([...all.componentIds].sort(), [r1, r2].sort());
    assert.deepEqual(all.wireIds, [w]);
    assert.equal(all.junctionIds.length, 1);
  });
});

describe('nearestPointOnWire', () => {
  it('projects a point onto the wire', () => {
    const { b, w } = scene();
    assert.deepEqual(nearestPointOnWire(b.doc, w, { x: 200, y: 130 }), { x: 200, y: 100 });
    assert.deepEqual(nearestPointOnWire(b.doc, w, { x: 500, y: 100 }), { x: 260, y: 100 });
    assert.equal(nearestPointOnWire(b.doc, 'nope', { x: 0, y: 0 }), undefined);
  });
});

describe('routeOrthogonal', () => {
  it('needs no bend for aligned points and one elbow otherwise', () => {
    assert.deepEqual(routeOrthogonal({ x: 0, y: 0 }, { x: 100, y: 0 }), []);
    assert.deepEqual(routeOrthogonal({ x: 0, y: 0 }, { x: 0, y: 80 }), []);
    assert.deepEqual(routeOrthogonal({ x: 0, y: 0 }, { x: 100, y: 80 }), [{ x: 100, y: 0 }]);
    assert.deepEqual(routeOrthogonal({ x: 0, y: 0 }, { x: 100, y: 80 }, false), [{ x: 0, y: 80 }]);
  });
});

describe('documentBounds', () => {
  it('is undefined for an empty drawing', () => {
    assert.equal(documentBounds(createEmptyDocument('d', 'x')), undefined);
  });

  it('covers every part, wire end and junction, plus the margin', () => {
    const { b } = scene();
    const bounds = documentBounds(b.doc, 20)!;
    // Leftmost terminal 60, rightmost 340, junction at y = 200.
    assert.ok(bounds.x <= 60 - 20);
    assert.ok(bounds.x + bounds.width >= 340 + 20);
    assert.ok(bounds.y + bounds.height >= 200 + 20);
    assert.ok(bounds.y < 100);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  fitView,
  panBy,
  screenToWorld,
  visibleWorld,
  worldToScreen,
  zoomAround,
} from './view.ts';

const close = (a: number, b: number, eps = 1e-9): boolean => Math.abs(a - b) < eps;

describe('view', () => {
  it('maps world to screen and back', () => {
    const v = { x: 100, y: -40, zoom: 2.5 };
    const p = { x: 12.5, y: -7 };
    const back = screenToWorld(v, worldToScreen(v, p));
    assert.ok(close(back.x, p.x) && close(back.y, p.y));
  });

  it('zooms about a point so that the point does not move', () => {
    const v = { x: 30, y: 20, zoom: 1 };
    const anchor = { x: 400, y: 250 };
    const before = screenToWorld(v, anchor);
    const next = zoomAround(v, 2, anchor);
    const after = screenToWorld(next, anchor);
    assert.ok(close(next.zoom, 2));
    assert.ok(close(before.x, after.x) && close(before.y, after.y));
  });

  it('keeps the zoom within its limits', () => {
    assert.equal(zoomAround({ x: 0, y: 0, zoom: 1 }, 1e9, { x: 0, y: 0 }).zoom, MAX_ZOOM);
    assert.equal(zoomAround({ x: 0, y: 0, zoom: 1 }, 1e-9, { x: 0, y: 0 }).zoom, MIN_ZOOM);
  });

  it('pans by pixels', () => {
    assert.deepEqual(panBy({ x: 1, y: 2, zoom: 3 }, 10, -4), { x: 11, y: -2, zoom: 3 });
  });

  it('fits a rectangle in the middle of the canvas', () => {
    const rect = { x: -100, y: -50, w: 200, h: 100 };
    const v = fitView(rect, { w: 800, h: 600 }, 0);
    assert.ok(close(v.zoom, 4));
    const c = worldToScreen(v, { x: 0, y: 0 });
    assert.ok(close(c.x, 400) && close(c.y, 300));
    const seen = visibleWorld(v, { w: 800, h: 600 });
    assert.ok(seen.x <= rect.x && seen.x + seen.w >= rect.x + rect.w);
  });
});

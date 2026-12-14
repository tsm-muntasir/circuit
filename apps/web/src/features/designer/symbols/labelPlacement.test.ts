import { componentBounds, createVoltageDividerDocument } from '@eee/circuit-engine';
import { describe, expect, it } from 'vitest';
import { labelPlacement } from './labelPlacement';

const { doc, ids } = createVoltageDividerDocument();
const grid = doc.settings.gridSize;
const part = (key: string) => doc.components[ids[key]!]!;

describe('labelPlacement', () => {
  it('puts a horizontal part’s reference above it and its value below, centred', () => {
    const r1 = part('r1');
    const bounds = componentBounds(r1, grid);
    const place = labelPlacement(r1, grid);
    expect(place.ref.anchor).toBe('middle');
    expect(place.ref.at.y).toBeLessThan(bounds.y);
    expect(place.value.at.y).toBeGreaterThan(bounds.y + bounds.height);
    expect(place.arrow).toBe('→');
  });

  it('puts a vertical part’s text to its right, clear of the wires at its ends', () => {
    for (const key of ['r2', 'v1']) {
      const p = part(key);
      const bounds = componentBounds(p, grid);
      const place = labelPlacement(p, grid);
      for (const spot of [place.ref, place.value, place.current]) {
        expect(spot.anchor).toBe('start');
        expect(spot.at.x).toBeGreaterThan(bounds.x + bounds.width);
        expect(spot.at.y).toBeGreaterThan(bounds.y);
        expect(spot.at.y).toBeLessThan(bounds.y + bounds.height + 30);
      }
    }
  });

  it('points the current arrow from the first terminal to the second as drawn', () => {
    // R2 is rotated 90°: A at the top, B at the bottom.
    expect(labelPlacement(part('r2'), grid).arrow).toBe('↓');
  });
});

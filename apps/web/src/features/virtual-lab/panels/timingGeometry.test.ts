import { describe, expect, it } from 'vitest';
import { between, levelAt, stretches, ticks, wordAt } from './timingGeometry';

describe('the geometry of the timing diagram', () => {
  const trace = [
    { t: 0, v: 0 as const },
    { t: 100, v: 1 as const },
    { t: 250, v: 0 as const },
    { t: 250, v: 'X' as const },
  ];

  it('cuts a trace into stretches of one level that meet and end at the end of the window', () => {
    expect(stretches(trace, 400)).toEqual([
      { from: 0, to: 100, level: 0 },
      { from: 100, to: 250, level: 1 },
      { from: 250, to: 400, level: 'X' },
    ]);
    expect(stretches(trace, 150)).toEqual([
      { from: 0, to: 100, level: 0 },
      { from: 100, to: 150, level: 1 },
    ]);
    expect(stretches([{ t: 0, v: 1 }], 50)).toEqual([{ from: 0, to: 50, level: 1 }]);
    expect(stretches([], 50)).toEqual([]);
  });

  it('reads the level at a time: the last change at or before it', () => {
    expect(levelAt(trace, 0)).toBe(0);
    expect(levelAt(trace, 99)).toBe(0);
    expect(levelAt(trace, 100)).toBe(1);
    expect(levelAt(trace, 300)).toBe('X');
  });

  it('puts the ticks of the axis on 1, 2 and 5 times a power of ten', () => {
    expect(ticks(1000, 5)).toEqual([0, 200, 400, 600, 800, 1000]);
    expect(ticks(8000, 8)).toEqual([0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000]);
    expect(ticks(0)).toEqual([0]);
    const t = ticks(123456789, 8);
    expect(t.length).toBeGreaterThan(3);
    expect(t.length).toBeLessThan(14);
  });

  it('measures the time between two cursors and the frequency of that period, in either order', () => {
    expect(between(1000, 3000)).toEqual({ dt: 2000, frequency: 5e8 });
    expect(between(3000, 1000)).toEqual({ dt: 2000, frequency: 5e8 });
    expect(between(5, 5)).toEqual({ dt: 0, frequency: undefined });
    expect(between(5, undefined)).toBeUndefined();
  });

  it('reads a group of traces as a word, first trace least significant, and says nothing when one is unknown', () => {
    const a = [{ t: 0, v: 1 as const }];
    const b = [
      { t: 0, v: 0 as const },
      { t: 10, v: 1 as const },
    ];
    const c = [{ t: 0, v: 'X' as const }];
    expect(wordAt([a, b], 5)).toBe(1);
    expect(wordAt([a, b], 10)).toBe(3);
    expect(wordAt([a, c], 10)).toBeUndefined();
  });
});

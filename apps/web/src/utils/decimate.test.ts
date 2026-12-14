import { describe, expect, it } from 'vitest';
import { MAX_PLOT_POINTS, decimateSeries, lttbIndices } from './decimate';

const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

function isStrictlyIncreasing(values: readonly number[]): boolean {
  return values.every((v, i) => i === 0 || v > values[i - 1]!);
}

describe('lttbIndices', () => {
  it('keeps every sample when there are no more than the threshold', () => {
    expect(lttbIndices([0, 1, 2], [5, 6, 7], 10)).toEqual([0, 1, 2]);
    expect(lttbIndices([0, 1, 2, 3], [5, 6, 7, 8], 4)).toEqual([0, 1, 2, 3]);
  });

  it('returns exactly the threshold, in order, starting and ending at the ends', () => {
    const x = range(10_000);
    const y = x.map((t) => Math.sin(t / 300));
    const picked = lttbIndices(x, y, 500);
    expect(picked).toHaveLength(500);
    expect(picked[0]).toBe(0);
    expect(picked.at(-1)).toBe(9_999);
    expect(isStrictlyIncreasing(picked)).toBe(true);
  });

  it('keeps a one-sample spike in 100 000 samples', () => {
    const x = range(100_000);
    const y = x.map((i) => (i === 54_321 ? 5 : 0));
    expect(lttbIndices(x, y, 2000)).toContain(54_321);
  });

  it('keeps the height of every peak and trough of a sine wave', () => {
    // LTTB picks by triangle area, so near a rounded peak it may keep a neighbour of the top sample. With
    // 40 points per period the kept peak must still be within 0.5% of the amplitude.
    const x = range(40_000);
    const y = x.map((i) => Math.sin((2 * Math.PI * i) / 4000));
    const picked = lttbIndices(x, y, 400);
    for (let k = 0; k < 10; k += 1) {
      const inPeriod = picked.filter((i) => i >= 4000 * k && i < 4000 * (k + 1)).map((i) => y[i]!);
      expect(Math.max(...inPeriod)).toBeGreaterThan(0.995);
      expect(Math.min(...inPeriod)).toBeLessThan(-0.995);
    }
  });

  it('matches a hand-worked example, where each bucket’s triangle starts at the point picked before it', () => {
    // 8 samples into 4 points: buckets {1,2,3} and {4,5,6}.
    // Bucket 1, from (0,0) to the next bucket's mean (5, 7/3): doubled areas 2.33, 15.33, 7, so sample 2.
    // Bucket 2, from (2,4) to the last point (7,0): doubled areas 3, 3, 11, so sample 6.
    // (Starting bucket 2 from (0,0) instead would pick sample 4.)
    expect(lttbIndices(range(8), [0, 0, 4, 0, 3, 1, 3, 0], 4)).toEqual([0, 2, 6, 7]);
  });

  it('keeps a non-finite sample so that a diverging or failed signal is not hidden', () => {
    const x = range(5000);
    for (const bad of [Number.POSITIVE_INFINITY, Number.NaN]) {
      const y = x.map((i) => (i === 1234 ? bad : Math.cos(i / 50)));
      expect(lttbIndices(x, y, 100)).toContain(1234);
    }
  });

  it('refuses a threshold below 3 when it would have to drop samples', () => {
    expect(() => lttbIndices(range(10), range(10), 2)).toThrow(RangeError);
  });
});

describe('decimateSeries', () => {
  it('draws every sample of a short run', () => {
    expect(decimateSeries([0, 1, 2], [[1, 2, 3]])).toEqual([0, 1, 2]);
  });

  it('stays within the point budget for several signals and keeps each one’s features', () => {
    const time = range(100_000).map((i) => i * 1e-6);
    const smooth = time.map((t) => Math.exp(-t / 0.02));
    const spiky = time.map((_, i) => (i === 77_777 ? -3 : 0));
    const ramp = time.map((t) => t);
    const picked = decimateSeries(time, [smooth, spiky, ramp]);
    expect(picked.length).toBeLessThanOrEqual(MAX_PLOT_POINTS);
    expect(picked).toContain(77_777);
    expect(picked[0]).toBe(0);
    expect(picked.at(-1)).toBe(99_999);
    expect(isStrictlyIncreasing(picked)).toBe(true);
  });
});

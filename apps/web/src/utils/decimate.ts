/**
 * Plot decimation (NFR-5): a long simulation can return 100 000 samples, far more than a chart can draw
 * smoothly or a screen can show. Largest-Triangle-Three-Buckets (Steinarsson, 2013) keeps the samples that
 * matter to the shape of the curve: the first and last, and from each bucket in between the one that forms
 * the largest triangle with its neighbours, which keeps peaks, troughs and edges.
 *
 * Only real samples are kept, never interpolated or averaged ones, so every point drawn is a value the engine
 * computed.
 */

/** The largest number of points a plot draws. */
export const MAX_PLOT_POINTS = 2000;

/** Indices into `x`/`y` of at most `threshold` samples, in increasing order. */
export function lttbIndices(
  x: ArrayLike<number>,
  y: ArrayLike<number>,
  threshold: number,
): number[] {
  const n = Math.min(x.length, y.length);
  if (threshold >= n || n <= 2) return Array.from({ length: n }, (_, i) => i);
  if (threshold < 3) throw new RangeError('LTTB needs a threshold of at least 3 points.');

  const picked: number[] = [0];
  // The points between the first and the last are split into threshold - 2 buckets.
  const size = (n - 2) / (threshold - 2);
  let a = 0;
  for (let bucket = 0; bucket < threshold - 2; bucket += 1) {
    const start = Math.floor(bucket * size) + 1;
    const end = Math.floor((bucket + 1) * size) + 1;
    // The third corner of the triangle: the average of the next bucket (or the last point).
    const nextStart = end;
    const nextEnd = Math.min(Math.floor((bucket + 2) * size) + 1, n);
    let avgX = 0;
    let avgY = 0;
    if (nextStart >= n - 1 || nextEnd <= nextStart) {
      avgX = x[n - 1]!;
      avgY = y[n - 1]!;
    } else {
      for (let i = nextStart; i < nextEnd; i += 1) {
        avgX += x[i]!;
        avgY += y[i]!;
      }
      avgX /= nextEnd - nextStart;
      avgY /= nextEnd - nextStart;
    }

    const ax = x[a]!;
    const ay = y[a]!;
    let best = start;
    let bestArea = -1;
    for (let i = start; i < Math.min(end, n - 1); i += 1) {
      // Twice the triangle's area; the factor does not change which point is largest.
      const area = Math.abs((ax - avgX) * (y[i]! - ay) - (ax - x[i]!) * (avgY - ay));
      // A non-finite value (a diverging signal) must stay visible, so it always wins its bucket.
      const score = Number.isFinite(area) ? area : Infinity;
      if (score > bestArea) {
        bestArea = score;
        best = i;
      }
    }
    picked.push(best);
    a = best;
  }
  picked.push(n - 1);
  return picked;
}

/**
 * The samples to draw for several signals that share one time axis: the union of each signal's LTTB picks,
 * with the point budget shared between them so that the total stays at most `maxPoints`.
 */
export function decimateSeries(
  time: ArrayLike<number>,
  signals: readonly ArrayLike<number>[],
  maxPoints: number = MAX_PLOT_POINTS,
): number[] {
  const n = time.length;
  if (n <= maxPoints || signals.length === 0) return Array.from({ length: n }, (_, i) => i);
  const each = Math.max(3, Math.floor(maxPoints / signals.length));
  const keep = new Uint8Array(n);
  for (const values of signals) for (const i of lttbIndices(time, values, each)) keep[i] = 1;
  const out: number[] = [];
  for (let i = 0; i < n; i += 1) if (keep[i] === 1) out.push(i);
  return out;
}

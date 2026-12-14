import { abs, sub } from '../complex/complex.ts';
import type { Complex } from '../complex/complex.ts';

/** Default relative tolerance for verification checks (docs/03 section 12). */
export const DEFAULT_RTOL = 1e-9;

export interface Tolerance {
  /** Relative tolerance, applied to the larger of the two magnitudes. */
  rtol?: number;
  /**
   * Absolute tolerance. Default 0, so comparing a value with zero needs an explicit
   * `atol` chosen from the scale of the problem. There is no hidden floor.
   */
  atol?: number;
}

/**
 * True when `|a - b| <= atol + rtol * max(|a|, |b|)`.
 * Exact equality is never required. NaN is never equal to anything.
 */
export function approxEqual(a: number, b: number, tolerance: Tolerance = {}): boolean {
  const { rtol = DEFAULT_RTOL, atol = 0 } = tolerance;
  if (Number.isNaN(a) || Number.isNaN(b)) return false;
  if (a === b) return true; // also equal infinities
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return Math.abs(a - b) <= atol + rtol * Math.max(Math.abs(a), Math.abs(b));
}

/** Complex version: compares the magnitude of the difference with the larger magnitude. */
export function approxEqualComplex(a: Complex, b: Complex, tolerance: Tolerance = {}): boolean {
  const { rtol = DEFAULT_RTOL, atol = 0 } = tolerance;
  const values = [a.re, a.im, b.re, b.im];
  if (values.some(Number.isNaN)) return false;
  if (values.some((v) => !Number.isFinite(v))) return a.re === b.re && a.im === b.im;
  return abs(sub(a, b)) <= atol + rtol * Math.max(abs(a), abs(b));
}

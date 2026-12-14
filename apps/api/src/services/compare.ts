/**
 * Compare two analysis results (NFR-17): the saved one and the one the engine gives now. Numbers agree when they
 * differ by at most the tolerance of NFR-1 (relative 1e-9, with a tiny absolute floor for values that should be
 * zero). Everything else must be equal. The engine version is compared separately, so it is skipped here.
 */
export interface Mismatch {
  path: string;
  then: unknown;
  now: unknown;
}

export interface Comparison {
  identical: boolean;
  /** The largest relative difference between any two numbers, 0 when all are equal. */
  maxRelativeDifference: number;
  /** The first differences beyond the tolerance. */
  mismatches: Mismatch[];
}

export const RELATIVE_TOLERANCE = 1e-9;
export const ABSOLUTE_TOLERANCE = 1e-15;
const MAX_MISMATCHES = 10;
const SKIPPED_KEYS = new Set(['engineVersion']);

export function compareResults(then: unknown, now: unknown): Comparison {
  const mismatches: Mismatch[] = [];
  let identical = true;
  let maxRelative = 0;
  const miss = (path: string, a: unknown, b: unknown): void => {
    identical = false;
    if (mismatches.length < MAX_MISMATCHES) mismatches.push({ path, then: a, now: b });
  };

  const walk = (a: unknown, b: unknown, path: string): void => {
    if (typeof a === 'number' && typeof b === 'number') {
      if (a === b) return;
      const difference = Math.abs(a - b);
      const scale = Math.max(Math.abs(a), Math.abs(b));
      if (Number.isFinite(difference) && scale > 0)
        maxRelative = Math.max(maxRelative, difference / scale);
      if (!(difference <= ABSOLUTE_TOLERANCE + RELATIVE_TOLERANCE * scale)) miss(path, a, b);
      return;
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) {
        miss(`${path}.length`, a.length, b.length);
        return;
      }
      for (let i = 0; i < a.length; i += 1) walk(a[i], b[i], `${path}[${i}]`);
      return;
    }
    if (isRecord(a) && isRecord(b)) {
      const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
      for (const key of [...keys].sort()) {
        if (SKIPPED_KEYS.has(key)) continue;
        const here = path === '' ? key : `${path}.${key}`;
        if (!(key in a)) miss(here, undefined, b[key]);
        else if (!(key in b)) miss(here, a[key], undefined);
        else walk(a[key], b[key], here);
      }
      return;
    }
    if (a !== b) miss(path === '' ? '(result)' : path, a, b);
  };

  walk(then, now, '');
  return { identical, maxRelativeDifference: maxRelative, mismatches };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

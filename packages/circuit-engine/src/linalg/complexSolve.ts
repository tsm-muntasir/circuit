import type { Complex } from '../complex/complex.ts';
import { conditionEstimate, factorize, solveRefined } from './lu.ts';
import type { Factorization } from './lu.ts';

/**
 * Dense complex linear solves, built on the real LU of `lu.ts`.
 *
 * A complex system (Ar + jAi)(xr + jxi) = (br + jbi) is the real system of twice the size
 *
 *     [ Ar  -Ai ] [ xr ]   [ br ]
 *     [ Ai   Ar ] [ xi ] = [ bi ]
 *
 * Both have the same solution, and the same condition number. Reusing the real code means the
 * scaling, pivoting, refinement, residual and condition checks that DC analysis already relies
 * on apply unchanged. The cost is about twice that of a native complex LU, which does not matter
 * at the circuit sizes this engine accepts.
 */

/** A complex vector as separate real and imaginary parts. */
export interface ComplexVector {
  re: Float64Array;
  im: Float64Array;
}

/** A row-major complex matrix as separate real and imaginary parts. */
export interface ComplexMatrix {
  n: number;
  re: Float64Array;
  im: Float64Array;
}

export function embedMatrix(m: ComplexMatrix): Float64Array {
  const { n, re, im } = m;
  const w = 2 * n;
  const out = new Float64Array(w * w);
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      const r = re[i * n + j]!;
      const q = im[i * n + j]!;
      out[i * w + j] = r;
      out[i * w + n + j] = -q;
      out[(n + i) * w + j] = q;
      out[(n + i) * w + n + j] = r;
    }
  }
  return out;
}

function embedVector(b: ComplexVector): Float64Array {
  const n = b.re.length;
  const out = new Float64Array(2 * n);
  out.set(b.re, 0);
  out.set(b.im, n);
  return out;
}

function splitVector(x: Float64Array, n: number): ComplexVector {
  return { re: x.slice(0, n), im: x.slice(n, 2 * n) };
}

export interface ComplexFactorization {
  readonly n: number;
  readonly real: Factorization;
  readonly embedded: Float64Array;
}

export type ComplexFactorResult =
  | { ok: true; factorization: ComplexFactorization }
  /** `column` is the unknown (0 to n-1) whose pivot vanished. */
  | { ok: false; column: number };

export function factorizeComplex(m: ComplexMatrix): ComplexFactorResult {
  const embedded = embedMatrix(m);
  const result = factorize(embedded, 2 * m.n);
  if (!result.ok) return { ok: false, column: result.column % m.n };
  return { ok: true, factorization: { n: m.n, real: result.factorization, embedded } };
}

/** Solve with refinement. The residual is relative, from the embedded real system. */
export function solveComplexRefined(
  f: ComplexFactorization,
  b: ComplexVector,
): { x: ComplexVector; relativeResidual: number } {
  const solved = solveRefined(f.real, f.embedded, embedVector(b));
  return { x: splitVector(solved.x, f.n), relativeResidual: solved.relativeResidual };
}

export function complexConditionEstimate(f: ComplexFactorization): {
  value: number;
  exact: boolean;
} {
  return conditionEstimate(f.real);
}

/** Multiply a complex matrix by a complex vector. */
export function multiplyComplex(m: ComplexMatrix, x: ComplexVector): ComplexVector {
  const { n, re, im } = m;
  const out = { re: new Float64Array(n), im: new Float64Array(n) };
  for (let i = 0; i < n; i += 1) {
    let sr = 0;
    let si = 0;
    for (let j = 0; j < n; j += 1) {
      const ar = re[i * n + j]!;
      const ai = im[i * n + j]!;
      sr += ar * x.re[j]! - ai * x.im[j]!;
      si += ar * x.im[j]! + ai * x.re[j]!;
    }
    out.re[i] = sr;
    out.im[i] = si;
  }
  return out;
}

export function toComplexArray(v: ComplexVector): Complex[] {
  return Array.from(v.re, (re, i) => ({ re, im: v.im[i]! }));
}

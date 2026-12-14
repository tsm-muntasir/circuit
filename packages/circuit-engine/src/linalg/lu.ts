/**
 * Dense LU factorisation with partial pivoting, for the real systems of DC analysis.
 *
 * Before factoring, rows and columns are scaled by powers of two so that the largest entry
 * in each is between 0.5 and 1. Power-of-two scaling is exact (no rounding), and it matters
 * here because an MNA matrix mixes conductances (siemens) with the plus-or-minus-one entries
 * of voltage-source rows. Without scaling, a pivot test could not tell "tiny because the
 * resistor is large" from "tiny because the circuit is singular".
 *
 * Matrices are row-major `Float64Array`s of size n * n.
 *
 * Storage is dense, but the elimination only touches the non-zero columns of each pivot row, and systems of
 * REORDER_THRESHOLD unknowns or more are first permuted symmetrically into a minimum-degree order so that few new
 * non-zeros appear. Partial pivoting still picks rows within that order, so stability is unchanged.
 */
import { minimumDegreeOrder } from './ordering.ts';

export interface Factorization {
  readonly n: number;
  /** Combined L (unit lower, below the diagonal) and U (on and above it), of the scaled matrix. */
  readonly lu: Float64Array;
  /** Row i of the factored matrix is row `perm[i]` of the scaled input. */
  readonly perm: Int32Array;
  /** Column j of the factored matrix is column `columnOrder[j]` of the input. */
  readonly columnOrder: Int32Array;
  readonly rowScale: Float64Array;
  readonly colScale: Float64Array;
  /** The scaled 1-norm of the input, kept for the condition estimate. */
  readonly scaledNorm1: number;
}

export type FactorResult =
  | { ok: true; factorization: Factorization }
  /** `column` is the unknown whose pivot vanished: it depends on the unknowns before it. */
  | { ok: false; column: number };

function powerOfTwoBelow(x: number): number {
  // Largest power of two p with p * x <= 1, so scaled maxima fall in (0.5, 1].
  if (!(x > 0) || !Number.isFinite(x)) return 1;
  return 2 ** -Math.ceil(Math.log2(x));
}

/** Row and column scale factors that equilibrate the matrix (two passes are plenty). */
export function equilibrate(
  a: Float64Array,
  n: number,
): { rowScale: Float64Array; colScale: Float64Array } {
  const rowScale = new Float64Array(n).fill(1);
  const colScale = new Float64Array(n).fill(1);
  for (let pass = 0; pass < 2; pass += 1) {
    for (let i = 0; i < n; i += 1) {
      let max = 0;
      for (let j = 0; j < n; j += 1)
        max = Math.max(max, Math.abs(a[i * n + j]! * rowScale[i]! * colScale[j]!));
      rowScale[i] = rowScale[i]! * powerOfTwoBelow(max);
    }
    for (let j = 0; j < n; j += 1) {
      let max = 0;
      for (let i = 0; i < n; i += 1)
        max = Math.max(max, Math.abs(a[i * n + j]! * rowScale[i]! * colScale[j]!));
      colScale[j] = colScale[j]! * powerOfTwoBelow(max);
    }
  }
  return { rowScale, colScale };
}

function identity(n: number): Int32Array {
  const out = new Int32Array(n);
  for (let i = 0; i < n; i += 1) out[i] = i;
  return out;
}

/** Pivots smaller than this (after scaling, where entries are at most 1) count as zero. */
export function pivotTolerance(n: number): number {
  return Math.max(n, 10) * Number.EPSILON * 4;
}

/** Systems at least this large are reordered to reduce fill-in. Smaller ones are factored in their natural order. */
export const REORDER_THRESHOLD = 64;

export function factorize(a: Float64Array, n: number): FactorResult {
  const { rowScale, colScale } = equilibrate(a, n);
  // Row i and column j of the matrix being factored are row order[i] and column order[j] of the input.
  const order = n >= REORDER_THRESHOLD ? minimumDegreeOrder(a, n) : identity(n);
  const lu = new Float64Array(n * n);
  for (let i = 0; i < n; i += 1) {
    const r = order[i]!;
    for (let j = 0; j < n; j += 1) {
      const c = order[j]!;
      lu[i * n + j] = a[r * n + c]! * rowScale[r]! * colScale[c]!;
    }
  }

  let norm1 = 0;
  for (let j = 0; j < n; j += 1) {
    let column = 0;
    for (let i = 0; i < n; i += 1) column += Math.abs(lu[i * n + j]!);
    norm1 = Math.max(norm1, column);
  }

  const perm = Int32Array.from(order);
  const tolerance = pivotTolerance(n);
  const columns = new Int32Array(n);

  for (let k = 0; k < n; k += 1) {
    let pivotRow = k;
    let pivotMagnitude = Math.abs(lu[k * n + k]!);
    for (let i = k + 1; i < n; i += 1) {
      const magnitude = Math.abs(lu[i * n + k]!);
      if (magnitude > pivotMagnitude) {
        pivotMagnitude = magnitude;
        pivotRow = i;
      }
    }
    if (!(pivotMagnitude > tolerance)) return { ok: false, column: order[k]! };

    if (pivotRow !== k) {
      for (let j = 0; j < n; j += 1) {
        const tmp = lu[k * n + j]!;
        lu[k * n + j] = lu[pivotRow * n + j]!;
        lu[pivotRow * n + j] = tmp;
      }
      const tmpPerm = perm[k]!;
      perm[k] = perm[pivotRow]!;
      perm[pivotRow] = tmpPerm;
    }

    const pivot = lu[k * n + k]!;
    // Circuit matrices are mostly zeros. Only the columns where the pivot row is non-zero can change, so gather them
    // once and update just those. The arithmetic, and so the result, is exactly that of the full loop.
    let count = 0;
    for (let j = k + 1; j < n; j += 1) {
      if (lu[k * n + j] !== 0) columns[count++] = j;
    }
    for (let i = k + 1; i < n; i += 1) {
      const factor = lu[i * n + k]! / pivot;
      lu[i * n + k] = factor;
      if (factor !== 0) {
        const row = i * n;
        for (let c = 0; c < count; c += 1) {
          const j = columns[c]!;
          lu[row + j] = lu[row + j]! - factor * lu[k * n + j]!;
        }
      }
    }
  }
  return {
    ok: true,
    factorization: { n, lu, perm, columnOrder: order, rowScale, colScale, scaledNorm1: norm1 },
  };
}

/** Solve A x = b with an existing factorisation. */
export function solveFactored(f: Factorization, b: Float64Array): Float64Array {
  const { n, lu, perm, rowScale, colScale } = f;
  const y = new Float64Array(n);
  for (let i = 0; i < n; i += 1) y[i] = b[perm[i]!]! * rowScale[perm[i]!]!;
  for (let i = 0; i < n; i += 1) {
    let sum = y[i]!;
    for (let j = 0; j < i; j += 1) sum -= lu[i * n + j]! * y[j]!;
    y[i] = sum;
  }
  for (let i = n - 1; i >= 0; i -= 1) {
    let sum = y[i]!;
    for (let j = i + 1; j < n; j += 1) sum -= lu[i * n + j]! * y[j]!;
    y[i] = sum / lu[i * n + i]!;
  }
  const x = new Float64Array(n);
  for (let j = 0; j < n; j += 1) {
    const c = f.columnOrder[j]!;
    x[c] = y[j]! * colScale[c]!;
  }
  return x;
}

export function multiply(a: Float64Array, n: number, x: Float64Array): Float64Array {
  const out = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    let sum = 0;
    for (let j = 0; j < n; j += 1) sum += a[i * n + j]! * x[j]!;
    out[i] = sum;
  }
  return out;
}

export function normInf(v: Float64Array): number {
  let max = 0;
  for (const value of v) max = Math.max(max, Math.abs(value));
  return max;
}

export function matrixNormInf(a: Float64Array, n: number): number {
  let max = 0;
  for (let i = 0; i < n; i += 1) {
    let row = 0;
    for (let j = 0; j < n; j += 1) row += Math.abs(a[i * n + j]!);
    max = Math.max(max, row);
  }
  return max;
}

/**
 * Solve and then correct once: compute the residual with the original matrix and solve for
 * the correction. Cheap, and removes most of the error from an ill-scaled but non-singular system.
 */
export function solveRefined(
  f: Factorization,
  a: Float64Array,
  b: Float64Array,
): { x: Float64Array; relativeResidual: number } {
  const n = f.n;
  const x = solveFactored(f, b);
  const residual = new Float64Array(n);
  const ax = multiply(a, n, x);
  for (let i = 0; i < n; i += 1) residual[i] = b[i]! - ax[i]!;
  const correction = solveFactored(f, residual);
  for (let i = 0; i < n; i += 1) x[i] = x[i]! + correction[i]!;

  const refinedAx = multiply(a, n, x);
  const finalResidual = new Float64Array(n);
  for (let i = 0; i < n; i += 1) finalResidual[i] = b[i]! - refinedAx[i]!;
  const denominator = matrixNormInf(a, n) * normInf(x) + normInf(b);
  return { x, relativeResidual: denominator === 0 ? 0 : normInf(finalResidual) / denominator };
}

/**
 * 1-norm condition number of the scaled matrix. Exact (n solves) up to 150 unknowns.
 * Above that it is a lower bound from a few probe vectors, which is enough to flag trouble.
 * Computed on the scaled matrix, because the raw MNA matrix mixes units.
 */
export function conditionEstimate(f: Factorization): { value: number; exact: boolean } {
  const { n } = f;
  // Solve in the scaled space: B y = e. Reuse solveFactored with scaling undone.
  const scaledSolve = (rhs: Float64Array): Float64Array => {
    // solveFactored applies row scaling to rhs and column scaling to the result, so undo both.
    const input = new Float64Array(n);
    for (let i = 0; i < n; i += 1) input[i] = rhs[i]! / f.rowScale[i]!;
    const x = solveFactored(f, input);
    for (let j = 0; j < n; j += 1) x[j] = x[j]! / f.colScale[j]!;
    return x;
  };

  if (n <= 150) {
    let inverseNorm = 0;
    const unit = new Float64Array(n);
    for (let j = 0; j < n; j += 1) {
      unit.fill(0);
      unit[j] = 1;
      const column = scaledSolve(unit);
      let sum = 0;
      for (const value of column) sum += Math.abs(value);
      inverseNorm = Math.max(inverseNorm, sum);
    }
    return { value: f.scaledNorm1 * inverseNorm, exact: true };
  }

  let inverseNorm = 0;
  for (const probe of [1, -1, 0.5]) {
    const rhs = new Float64Array(n);
    for (let i = 0; i < n; i += 1) rhs[i] = probe * (i % 2 === 0 ? 1 : -1);
    const x = scaledSolve(rhs);
    let numerator = 0;
    let denominator = 0;
    for (let i = 0; i < n; i += 1) {
      numerator += Math.abs(x[i]!);
      denominator += Math.abs(rhs[i]!);
    }
    inverseNorm = Math.max(inverseNorm, numerator / denominator);
  }
  return { value: f.scaledNorm1 * inverseNorm, exact: false };
}

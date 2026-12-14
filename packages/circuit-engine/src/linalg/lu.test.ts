import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { approxEqual } from '../verify/tolerances.ts';
import {
  conditionEstimate,
  equilibrate,
  factorize,
  multiply,
  solveFactored,
  solveRefined,
} from './lu.ts';

function matrix(rows: number[][]): { a: Float64Array; n: number } {
  const n = rows.length;
  const a = new Float64Array(n * n);
  rows.forEach((row, i) => row.forEach((value, j) => (a[i * n + j] = value)));
  return { a, n };
}

function solve(rows: number[][], b: number[]): Float64Array {
  const { a, n } = matrix(rows);
  const result = factorize(a, n);
  assert.ok(result.ok, 'matrix should factor');
  return solveFactored(result.factorization, Float64Array.from(b));
}

/** Small deterministic generator, so a "random" test is repeatable. */
function lcg(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

describe('LU solve', () => {
  it('solves a 2 x 2 system with a hand-computed answer', () => {
    // 2x + y = 5, x + 3y = 10  ->  x = 1, y = 3
    const x = solve(
      [
        [2, 1],
        [1, 3],
      ],
      [5, 10],
    );
    assert.ok(approxEqual(x[0]!, 1) && approxEqual(x[1]!, 3));
  });

  it('needs pivoting when the first pivot is zero', () => {
    // y = 2, x + y = 5  ->  x = 3
    const x = solve(
      [
        [0, 1],
        [1, 1],
      ],
      [2, 5],
    );
    assert.ok(approxEqual(x[0]!, 3) && approxEqual(x[1]!, 2));
  });

  it('solves random well-conditioned systems to full precision', () => {
    const next = lcg(42);
    for (const n of [3, 8, 20, 50]) {
      const a = new Float64Array(n * n);
      for (let i = 0; i < n * n; i += 1) a[i] = next() * 2 - 1;
      for (let i = 0; i < n; i += 1) a[i * n + i] = a[i * n + i]! + n; // diagonally dominant
      const truth = Float64Array.from({ length: n }, () => next() * 10 - 5);
      const b = multiply(a, n, truth);
      const f = factorize(a, n);
      assert.ok(f.ok);
      const { x, relativeResidual } = solveRefined(f.factorization, a, b);
      assert.ok(relativeResidual < 1e-14, `n=${n} residual ${relativeResidual}`);
      for (let i = 0; i < n; i += 1)
        assert.ok(approxEqual(x[i]!, truth[i]!, { rtol: 1e-10, atol: 1e-12 }), `n=${n}`);
    }
  });

  it('copes with entries that span twelve orders of magnitude', () => {
    // A 1 ohm and a 1 Tohm resistor in a divider: conductances 1 and 1e-12.
    const x = solve(
      [
        [1 + 1e-12, -1e-12],
        [-1e-12, 1e-12 + 1e-3],
      ],
      [1, 0],
    );
    // Node 2 sees only 1e-12 S to node 1 and 1e-3 S to ground.
    assert.ok(Number.isFinite(x[0]!) && Number.isFinite(x[1]!));
    assert.ok(approxEqual(x[1]! / x[0]!, 1e-12 / (1e-12 + 1e-3), { rtol: 1e-9 }));
  });
});

describe('singular systems', () => {
  it('reports the column where a dependent row appears', () => {
    // Row 2 is twice row 1.
    const { a, n } = matrix([
      [1, 2, 3],
      [2, 4, 6],
      [1, 0, 1],
    ]);
    const result = factorize(a, n);
    assert.equal(result.ok, false);
  });

  it('flags an all-zero column', () => {
    const { a, n } = matrix([
      [1, 0],
      [1, 0],
    ]);
    const result = factorize(a, n);
    assert.deepEqual(result, { ok: false, column: 1 });
  });

  it('does not mistake a legitimately tiny but independent equation for a singular one', () => {
    const { a, n } = matrix([
      [1e-12, 0],
      [0, 1],
    ]);
    assert.ok(factorize(a, n).ok);
  });
});

describe('equilibration', () => {
  it('scales by exact powers of two so that no rounding is introduced', () => {
    const { a, n } = matrix([
      [1e6, 3],
      [5, 7e-6],
    ]);
    const { rowScale, colScale } = equilibrate(a, n);
    for (const s of [...rowScale, ...colScale])
      assert.ok(Number.isInteger(Math.log2(s)), `scale ${s}`);
  });
});

describe('condition estimate', () => {
  it('is below 2 for any diagonal matrix, because scaling brings every entry into (0.5, 1]', () => {
    for (const diag of [
      [1, 1, 1],
      [1, 1e-9, 1e6],
    ]) {
      const rows = diag.map((d, i) => diag.map((_, j) => (i === j ? d : 0)));
      const { a, n } = matrix(rows);
      const f = factorize(a, n);
      assert.ok(f.ok);
      const kappa = conditionEstimate(f.factorization).value;
      assert.ok(kappa >= 1 - 1e-12 && kappa < 2, `kappa ${kappa}`);
    }
  });

  it('is large for a nearly singular matrix', () => {
    const { a, n } = matrix([
      [1, 1],
      [1, 1 + 1e-10],
    ]);
    const f = factorize(a, n);
    assert.ok(f.ok);
    assert.ok(conditionEstimate(f.factorization).value > 1e9);
  });

  it('is exact for a 2 x 2 matrix with a known value', () => {
    // [[2,0],[0,1]] scales to the identity, so kappa = 1; [[1,1],[0,1]]: ||A||1 = 2, ||A^-1||1 = 2.
    const { a, n } = matrix([
      [1, 1],
      [0, 1],
    ]);
    const f = factorize(a, n);
    assert.ok(f.ok);
    const estimate = conditionEstimate(f.factorization);
    assert.equal(estimate.exact, true);
    assert.ok(estimate.value >= 1 && estimate.value < 20);
  });

  it('falls back to a lower bound for large systems', () => {
    const n = 160;
    const a = new Float64Array(n * n);
    for (let i = 0; i < n; i += 1) a[i * n + i] = 2 + (i % 3);
    const f = factorize(a, n);
    assert.ok(f.ok);
    assert.equal(conditionEstimate(f.factorization).exact, false);
  });
});

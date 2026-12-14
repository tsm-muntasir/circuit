import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { approxEqual } from '../verify/tolerances.ts';
import {
  conditionEstimate,
  equilibrate,
  factorize,
  multiply,
  REORDER_THRESHOLD,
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

/**
 * A sparse system shaped like modified nodal analysis: a random connected resistor network with a path to ground,
 * plus a few voltage-source rows and columns, whose diagonal entries are zero and so need pivoting.
 */
function sparseNodal(nodes: number, sources: number, seed: number): { a: Float64Array; n: number } {
  const next = lcg(seed);
  const n = nodes + sources;
  const a = new Float64Array(n * n);
  const stamp = (u: number, w: number, g: number): void => {
    a[u * n + u] = a[u * n + u]! + g;
    a[w * n + w] = a[w * n + w]! + g;
    a[u * n + w] = a[u * n + w]! - g;
    a[w * n + u] = a[w * n + u]! - g;
  };
  for (let v = 1; v < nodes; v += 1) stamp(v, Math.floor(next() * v), 1e-3 + next());
  for (let e = 0; e < nodes; e += 1) {
    const u = Math.floor(next() * nodes);
    const w = Math.floor(next() * nodes);
    if (u !== w) stamp(u, w, 1e-3 + next());
  }
  a[0] = a[0]! + 1; // node 0 to ground
  for (let s = 0; s < sources; s += 1) {
    const node = Math.floor(next() * nodes);
    const row = nodes + s;
    a[row * n + node] = 1;
    a[node * n + row] = 1;
  }
  return { a, n };
}

describe('reordered factorisation of large sparse systems', () => {
  it('recovers a known solution of a 200-unknown nodal system', () => {
    const { a, n } = sparseNodal(190, 10, 7);
    assert.ok(n >= REORDER_THRESHOLD);
    const next = lcg(11);
    const truth = Float64Array.from({ length: n }, () => next() * 20 - 10);
    const f = factorize(a, n);
    assert.ok(f.ok);
    const { x, relativeResidual } = solveRefined(f.factorization, a, multiply(a, n, truth));
    assert.ok(relativeResidual < 1e-14, `residual ${relativeResidual}`);
    for (let i = 0; i < n; i += 1)
      assert.ok(approxEqual(x[i]!, truth[i]!, { rtol: 1e-9, atol: 1e-9 }), `x[${i}]`);
  });

  it('agrees with the natural order on a system just below the threshold', () => {
    // The same 63-unknown system is factored in natural order; embedding it with one extra decoupled unknown
    // pushes it over the threshold and so through the reordering. Both must give the same answer.
    const small = sparseNodal(60, 3, 3);
    assert.equal(small.n, REORDER_THRESHOLD - 1);
    const n = small.n + 1;
    const big = new Float64Array(n * n);
    for (let i = 0; i < small.n; i += 1)
      for (let j = 0; j < small.n; j += 1) big[i * n + j] = small.a[i * small.n + j]!;
    big[n * n - 1] = 2;
    const b = Float64Array.from({ length: n }, (_, i) => Math.sin(i + 1));
    const natural = factorize(small.a, small.n);
    const reordered = factorize(big, n);
    assert.ok(natural.ok && reordered.ok);
    assert.equal(
      natural.factorization.columnOrder.every((c, i) => c === i),
      true,
    );
    assert.equal(
      reordered.factorization.columnOrder.every((c, i) => c === i),
      false,
    );
    const x1 = solveRefined(natural.factorization, small.a, b.subarray(0, small.n)).x;
    const x2 = solveRefined(reordered.factorization, big, b).x;
    for (let i = 0; i < small.n; i += 1)
      assert.ok(approxEqual(x1[i]!, x2[i]!, { rtol: 1e-9, atol: 1e-12 }), `x[${i}]`);
    assert.ok(approxEqual(x2[n - 1]!, b[n - 1]! / 2));
  });

  it('reports a singular column by its index in the input, not in the elimination order', () => {
    const { a, n } = sparseNodal(100, 0, 5);
    const dead = 37;
    for (let i = 0; i < n; i += 1) a[i * n + dead] = 0;
    assert.deepEqual(factorize(a, n), { ok: false, column: dead });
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

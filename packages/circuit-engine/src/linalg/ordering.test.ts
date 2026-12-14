import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { minimumDegreeOrder } from './ordering.ts';

/** The adjacency pattern of an undirected graph as a matrix with a non-zero diagonal, like a nodal matrix. */
function pattern(n: number, edges: [number, number][]): Float64Array {
  const a = new Float64Array(n * n);
  for (let i = 0; i < n; i += 1) a[i * n + i] = 1;
  for (const [u, w] of edges) {
    a[u * n + w] = -1;
    a[w * n + u] = -1;
  }
  return a;
}

/** The definition, written plainly: eliminate the live unknown of least degree (lowest index on ties), join its neighbours. */
function referenceOrder(a: Float64Array, n: number): number[] {
  const neighbours = Array.from({ length: n }, () => new Set<number>());
  for (let i = 0; i < n; i += 1)
    for (let j = 0; j < n; j += 1)
      if (i !== j && a[i * n + j] !== 0) {
        neighbours[i]!.add(j);
        neighbours[j]!.add(i);
      }
  const order: number[] = [];
  const live = new Set(Array.from({ length: n }, (_, i) => i));
  while (live.size > 0) {
    let best = -1;
    for (const v of live) if (best < 0 || neighbours[v]!.size < neighbours[best]!.size) best = v;
    order.push(best);
    live.delete(best);
    const around = [...neighbours[best]!];
    for (const u of around) {
      neighbours[u]!.delete(best);
      for (const w of around) if (w !== u) neighbours[u]!.add(w);
    }
  }
  return order;
}

function isPermutation(order: Int32Array, n: number): boolean {
  const seen = new Set(order);
  return order.length === n && seen.size === n && [...seen].every((v) => v >= 0 && v < n);
}

describe('minimum-degree ordering', () => {
  it('returns a permutation of the unknowns', () => {
    const n = 30;
    const edges: [number, number][] = [];
    for (let i = 1; i < n; i += 1) edges.push([i, (i * 7) % i], [i, Math.floor(i / 2)]);
    assert.ok(isPermutation(minimumDegreeOrder(pattern(n, edges), n), n));
  });

  it('keeps the centre of a star until one leaf is left, since eliminating it early would join all the leaves', () => {
    const n = 12;
    const centre = 5;
    const edges: [number, number][] = [];
    for (let v = 0; v < n; v += 1) if (v !== centre) edges.push([centre, v]);
    const order = [...minimumDegreeOrder(pattern(n, edges), n)];
    // With one leaf left, the centre and that leaf both have degree 1, and the tie goes to the lower index.
    assert.ok(order.indexOf(centre) >= n - 2, `centre at position ${order.indexOf(centre)}`);
  });

  it('starts a path at an end, where elimination creates no fill', () => {
    // Path 0-1-2-3-4: the ends have degree 1, so one is taken first.
    const order = minimumDegreeOrder(
      pattern(5, [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 4],
      ]),
      5,
    );
    assert.equal(order[0], 0);
    assert.ok(isPermutation(order, 5));
  });

  it('treats a one-sided entry as joining both unknowns (the pattern of A + Aᵀ)', () => {
    // Only a[2][0] is set, below the diagonal: 0 and 2 each have a neighbour, 1 has none, so 1 goes first.
    const n = 3;
    const a = new Float64Array(n * n);
    a[2 * n + 0] = 1;
    const order = minimumDegreeOrder(a, n);
    assert.equal(order[0], 1);
    assert.ok(isPermutation(order, n));
  });

  it('matches a direct simulation of the elimination on random unsymmetric patterns', () => {
    let state = 99;
    const next = (): number => {
      state = (state * 1664525 + 1013904223) % 4294967296;
      return state / 4294967296;
    };
    for (const n of [10, 40, 120]) {
      const a = new Float64Array(n * n);
      for (let i = 0; i < n; i += 1) a[i * n + i] = 1;
      for (let e = 0; e < 2 * n; e += 1) a[Math.floor(next() * n) * n + Math.floor(next() * n)] = 1;
      assert.deepEqual([...minimumDegreeOrder(a, n)], referenceOrder(a, n), `n=${n}`);
    }
  });

  it('is deterministic', () => {
    const n = 40;
    const edges: [number, number][] = [];
    for (let i = 1; i < n; i += 1) edges.push([i, (i * 13) % i], [i, (i * 5) % n]);
    const a = pattern(n, edges);
    assert.deepEqual(minimumDegreeOrder(a, n), minimumDegreeOrder(a, n));
  });
});

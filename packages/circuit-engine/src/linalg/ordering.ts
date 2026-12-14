/**
 * A fill-reducing order for sparse elimination (greedy minimum degree on the symmetric pattern of A + Aᵀ).
 *
 * Eliminating unknowns in their natural order fills a circuit matrix with non-zeros, and with dense storage that
 * costs time. Eliminating the unknown with the fewest neighbours first keeps the factors sparse. The order changes
 * which unknown is eliminated when, not the answer: the solution is the same up to rounding, and every result is
 * still checked by its residual and the circuit's own laws.
 *
 * The graph is held as an n×n byte matrix (for constant-time "are these joined?") plus a neighbour list per unknown.
 * Edges to eliminated unknowns are never deleted, only skipped, so each step costs O(n) for the minimum scan plus
 * O(d²) for the fill it creates. Ties go to the lowest index, so the order is deterministic.
 */
export function minimumDegreeOrder(a: Float64Array, n: number): Int32Array {
  const joined = new Uint8Array(n * n);
  const lists: number[][] = Array.from({ length: n }, () => []);
  const degree = new Int32Array(n);
  const join = (u: number, w: number): void => {
    joined[u * n + w] = 1;
    joined[w * n + u] = 1;
    lists[u]!.push(w);
    lists[w]!.push(u);
    degree[u] = degree[u]! + 1;
    degree[w] = degree[w]! + 1;
  };
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      if (a[i * n + j] !== 0 || a[j * n + i] !== 0) join(i, j);
    }
  }

  const order = new Int32Array(n);
  const done = new Uint8Array(n);
  const around: number[] = [];
  for (let step = 0; step < n; step += 1) {
    let best = -1;
    let bestDegree = Infinity;
    for (let v = 0; v < n; v += 1) {
      if (done[v] === 0 && degree[v]! < bestDegree) {
        bestDegree = degree[v]!;
        best = v;
      }
    }
    order[step] = best;
    done[best] = 1;

    // The live neighbours of `best`. Its list may still hold unknowns eliminated earlier; drop them here for good.
    around.length = 0;
    for (const u of lists[best]!) if (done[u] === 0) around.push(u);
    lists[best] = [];
    for (const u of around) degree[u] = degree[u]! - 1;
    // Eliminating `best` joins all of its neighbours to each other (the fill it creates).
    for (let p = 0; p < around.length; p += 1) {
      const u = around[p]!;
      for (let q = p + 1; q < around.length; q += 1) {
        const w = around[q]!;
        if (joined[u * n + w] === 0) join(u, w);
      }
    }
    // Keep the lists short: once a list is mostly dead entries, rebuild it from the live ones.
    for (const u of around) {
      const list = lists[u]!;
      if (list.length > 2 * degree[u]! + 8) lists[u] = list.filter((w) => done[w] === 0);
    }
  }
  return order;
}

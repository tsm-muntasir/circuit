/**
 * Solve-time benchmark for NFR-3 (200 nodes under 100 ms, 1000 nodes under 2 s).
 *
 *   node scripts/bench.ts           print the table
 *   node scripts/bench.ts --check   also exit 1 if a size misses its budget
 *
 * Each case is timed three times and the best time is kept, so one slow run on a busy machine does not fail the
 * check. Every result must also be verified: a fast wrong answer does not count.
 */
import { solveAC, solveDC } from '../src/index.ts';
import type { Circuit, Element } from '../src/index.ts';
import { C, L, R, VAC, circuit } from '../src/testing/netlist.ts';
import { randomNetwork, rng } from '../src/testing/random.ts';

/** A random connected R/L/C network of `size` nodes driven by one AC source. */
function acNetwork(size: number): Circuit {
  const next = rng(7);
  const nodes = ['0', ...Array.from({ length: size }, (_, i) => `n${i + 1}`)];
  const elements: Element[] = [];
  for (let i = 1; i < nodes.length; i += 1) {
    const parent = nodes[Math.floor(next() * i)]!;
    const kind = Math.floor(next() * 3);
    const id = `a${i}`;
    elements.push(
      kind === 0
        ? R(id, nodes[i]!, parent, 100 + next() * 1000)
        : kind === 1
          ? C(id, nodes[i]!, parent, 1e-7)
          : L(id, nodes[i]!, parent, 1e-3),
    );
  }
  for (let e = 0; e < size; e += 1) {
    const a = nodes[Math.floor(next() * nodes.length)]!;
    const b = nodes[Math.floor(next() * nodes.length)]!;
    if (a !== b) elements.push(R(`x${e}`, a, b, 1000));
  }
  elements.push(VAC('V1', 'n1', '0', 1, 1000));
  return circuit(...elements);
}

function best(run: () => boolean): { ms: number; verified: boolean } {
  let ms = Infinity;
  let verified = true;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const start = performance.now();
    verified = run() && verified;
    ms = Math.min(ms, performance.now() - start);
  }
  return { ms, verified };
}

const budgets: [size: number, ms: number][] = [
  [200, 100],
  [500, 2000],
  [1000, 2000],
];
const check = process.argv.includes('--check');
let failed = false;
console.log('nodes  analysis  best ms  budget ms  verified');
for (const [size, budget] of budgets) {
  const dc = circuit(...randomNetwork(42, size).elements);
  const ac = acNetwork(size);
  const rows: [string, { ms: number; verified: boolean }][] = [
    [
      'DC',
      best(() => {
        const r = solveDC(dc);
        return r.status === 'ok' && r.verification.verified;
      }),
    ],
    [
      'AC',
      best(() => {
        const r = solveAC(ac);
        return r.status === 'ok' && r.verification.verified;
      }),
    ],
  ];
  for (const [analysis, { ms, verified }] of rows) {
    const ok = verified && ms < budget;
    if (!ok) failed = true;
    console.log(
      `${String(size).padStart(5)}  ${analysis.padEnd(8)}  ${ms.toFixed(0).padStart(7)}  ${String(budget).padStart(9)}  ${verified ? 'yes' : 'NO'}${ok ? '' : '  <- over budget or unverified'}`,
    );
  }
}
if (check && failed) process.exit(1);

/**
 * Solve-time benchmark for NFR-3 (200 nodes under 100 ms, 1000 nodes under 2 s), and for the nonlinear, small-signal and
 * transient solvers (docs/SIMULATION_ENGINE.md section 8).
 *
 *   node scripts/bench.ts           print the table
 *   node scripts/bench.ts --check   also exit 1 if a size misses its budget
 *
 * Each case is timed three times and the best time is kept, so one slow run on a busy machine does not fail the
 * check. Every result must also be verified: a fast wrong answer does not count.
 */
import { solveAC, solveDC, solveOperatingPoint, solveTransient } from '../src/index.ts';
import type { Circuit, Element } from '../src/index.ts';
import { C, D, L, R, V, VAC, circuit } from '../src/testing/netlist.ts';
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

// ---------------------------------------------------------------------------------------------------------------
// Devices and time. A ladder of `n` sections, each a resistor into a diode to ground, fed from 12 V: every section is
// a nonlinear device, so Newton's method has n junctions to settle. The budgets are about two and a half times what the
// solvers took on the machine they were written on, so that a slower CI machine passes and a real slowdown does not.
function diodeLadder(sections: number): Circuit {
  const parts: Element[] = [V('V1', 'n0', '0', 12)];
  for (let i = 0; i < sections; i += 1) {
    parts.push(R(`R${i}`, `n${i}`, `n${i + 1}`, 330));
    parts.push(D(`D${i}`, `n${i + 1}`, '0'));
  }
  return circuit(...parts);
}

/** An RC ladder of `n` sections driven by a 1 kHz square wave: a linear transient with many nodes and many steps. */
function rcLadder(sections: number): Circuit {
  const parts: Element[] = [VAC('V1', 'n0', '0', 1, 1000)];
  for (let i = 0; i < sections; i += 1) {
    parts.push(R(`R${i}`, `n${i}`, `n${i + 1}`, 100));
    parts.push(C(`C${i}`, `n${i + 1}`, '0', 1e-7));
  }
  return circuit(...parts);
}

const second: [string, string, number, () => boolean][] = [
  [
    '  200',
    'diodes: operating point',
    150,
    () => {
      const r = solveOperatingPoint(diodeLadder(200));
      return r.status === 'ok' && r.verification.verified;
    },
  ],
  [
    '  400',
    'diodes: operating point',
    500,
    () => {
      const r = solveOperatingPoint(diodeLadder(400));
      return r.status === 'ok' && r.verification.verified;
    },
  ],
  [
    '  100',
    'RC ladder: transient 2000 steps',
    2500,
    () => {
      const r = solveTransient(rcLadder(100), {
        stopTime: 4e-3,
        timeStep: 2e-6,
        initial: 'zero',
        maxOutputPoints: 400,
      });
      return r.status === 'ok';
    },
  ],
  [
    '    1',
    'rectifier + filter: transient 8000 steps',
    1000,
    () => {
      const c = circuit(
        VAC('V1', 'a', '0', 10, 50),
        D('D1', 'a', 'b'),
        R('R1', 'b', '0', 1000),
        C('C1', 'b', '0', 1e-3),
      );
      const r = solveTransient(c, {
        stopTime: 0.4,
        timeStep: 5e-5,
        initial: 'zero',
        maxOutputPoints: 800,
      });
      return r.status === 'ok';
    },
  ],
];
console.log('\ncount  case                                       best ms  budget ms  ok');
for (const [count, name, budget, run] of second) {
  const { ms, verified } = best(run);
  const ok = verified && ms < budget;
  if (!ok) failed = true;
  console.log(
    `${count}  ${name.padEnd(40)}  ${ms.toFixed(0).padStart(7)}  ${String(budget).padStart(9)}  ${verified ? 'yes' : 'NO'}${ok ? '' : '  <- over budget or failed'}`,
  );
}
if (check && failed) process.exit(1);

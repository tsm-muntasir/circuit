import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { circuit } from '../testing/netlist.ts';
import { randomNetwork, rng } from '../testing/random.ts';
import { approxEqual } from '../verify/tolerances.ts';
import { solveMaxPower } from './maxPower.ts';
import { solveSuperposition } from './superposition.ts';
import { solveNorton, solveThevenin } from './thevenin.ts';
import type { TheoremResult, TheoremSolved } from './types.ts';

const SEEDS = Array.from({ length: 40 }, (_, i) => 5000 + i * 104729);

function ok(result: TheoremResult, seed: number): TheoremSolved {
  assert.equal(
    result.status,
    'ok',
    `seed ${seed}: ${result.status === 'ok' ? '' : result.reasons.join('; ')}`,
  );
  return result as TheoremSolved;
}

/** A random circuit, and a random port across two of its nodes. */
function scenario(seed: number) {
  const { elements, nodes } = randomNetwork(seed, 4 + (seed % 7));
  const next = rng(seed ^ 0x9e3779b9);
  const positive = nodes[1 + Math.floor(next() * (nodes.length - 1))]!;
  const others = nodes.filter((n) => n !== positive);
  const negative = others[Math.floor(next() * others.length)]!;
  return { c: circuit(...elements), port: { positive, negative } };
}

describe('theorems on random resistor networks', () => {
  it('the Thevenin equivalent is verified: it matches the original for every test load', () => {
    for (const seed of SEEDS) {
      const { c, port } = scenario(seed);
      const result = ok(solveThevenin(c, port), seed);
      assert.deepEqual(
        result.verification.checks.filter((k) => !k.passed),
        [],
        `seed ${seed}`,
      );
    }
  });

  it('Norton and Thevenin agree: Vth = In x Rn, and Rn = Rth', () => {
    for (const seed of SEEDS) {
      const { c, port } = scenario(seed);
      const thevenin = ok(solveThevenin(c, port), seed);
      const norton = ok(solveNorton(c, port), seed);
      const vth = thevenin.answer['Vth']!.value;
      const rth = thevenin.answer['Rth']!.value;
      assert.ok(approxEqual(norton.answer['Rn']!.value, rth, { rtol: 1e-9 }), `seed ${seed}`);
      assert.ok(
        approxEqual(norton.answer['In']!.value * rth, vth, { rtol: 1e-8, atol: 1e-9 }),
        `seed ${seed}`,
      );
      assert.equal(norton.verification.verified, true, `seed ${seed}`);
    }
  });

  it('Rth is positive for any network of positive resistors', () => {
    for (const seed of SEEDS) {
      const { c, port } = scenario(seed);
      assert.ok(ok(solveThevenin(c, port), seed).answer['Rth']!.value > 0, `seed ${seed}`);
    }
  });

  it('superposition equals the direct solution at every node and element', () => {
    for (const seed of SEEDS) {
      const { c } = scenario(seed);
      const node = c.nodes[1 + (seed % (c.nodes.length - 1))]!;
      const result = ok(solveSuperposition(c, { kind: 'node', node }), seed);
      assert.deepEqual(
        result.verification.checks.filter((k) => !k.passed),
        [],
        `seed ${seed}`,
      );
    }
  });

  it('maximum power: Pmax = Vth^2 / (4 Rth) and the original circuit confirms it', () => {
    for (const seed of SEEDS) {
      const { c, port } = scenario(seed);
      const result = ok(solveMaxPower(c, port), seed);
      const vth = result.answer['Vth']!.value;
      const rth = result.answer['Rth']!.value;
      assert.ok(
        approxEqual(result.answer['Pmax']!.value, (vth * vth) / (4 * rth), { rtol: 1e-9 }),
        `seed ${seed}`,
      );
      assert.equal(result.verification.verified, true, `seed ${seed}`);
    }
  });
});

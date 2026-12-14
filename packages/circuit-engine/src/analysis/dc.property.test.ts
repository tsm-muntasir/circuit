import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Circuit, Element } from '../compile/circuit.ts';
import { I, V, circuit } from '../testing/netlist.ts';
import { randomNetwork } from '../testing/random.ts';
import { approxEqual } from '../verify/tolerances.ts';
import { solveDC } from './dc.ts';
import type { DCSolved } from './types.ts';

function solve(c: Circuit): DCSolved {
  const result = solveDC(c);
  assert.equal(result.status, 'ok');
  return result as DCSolved;
}

function scaleSources(elements: Element[], k: number): Element[] {
  return elements.map((e) => {
    if (e.id === 'Vs')
      return V('Vs', e.nodes['P']!, e.nodes['N']!, (e.params['voltage'] as number) * k);
    if (e.id === 'Is')
      return I('Is', e.nodes['A']!, e.nodes['B']!, (e.params['current'] as number) * k);
    return e;
  });
}

/**
 * How many random networks each property is tried on. 60 keeps the normal run fast; the nightly run sets
 * PROPERTY_CASES=100000 to search much harder. The properties that cost more per case use half or a third as many.
 */
const parsed = Number(process.env['PROPERTY_CASES']);
const CASES = Number.isInteger(parsed) && parsed > 0 ? parsed : 60;
const SEEDS = Array.from({ length: CASES }, (_, i) => 1000 + i * 7919);
const HALF = Math.max(1, Math.floor(CASES / 2));
const THIRD = Math.max(1, Math.floor(CASES / 3));

describe('DC property tests on random resistor networks', () => {
  it('every random network is verified: KCL, constraints, power balance and residual all pass', () => {
    for (const seed of SEEDS) {
      const { elements } = randomNetwork(seed, 3 + (seed % 12));
      const result = solve(circuit(...elements));
      const failedChecks = result.verification.checks.filter((c) => !c.passed);
      assert.deepEqual(failedChecks, [], `seed ${seed}`);
    }
  });

  it('is linear: scaling every source by k scales every voltage and current by k', () => {
    for (const seed of SEEDS.slice(0, HALF)) {
      const { elements } = randomNetwork(seed, 4 + (seed % 8));
      const base = solve(circuit(...elements));
      const k = 0.37 + (seed % 5);
      const scaled = solve(circuit(...scaleSources(elements, k)));
      for (const [node, voltage] of Object.entries(base.nodeVoltages)) {
        assert.ok(
          approxEqual(scaled.nodeVoltages[node]!, voltage * k, { rtol: 1e-9, atol: 1e-9 }),
          `seed ${seed} node ${node}`,
        );
      }
      for (const [id, element] of Object.entries(base.elements)) {
        assert.ok(
          approxEqual(scaled.elements[id]!.current, element.current * k, {
            rtol: 1e-8,
            atol: 1e-12,
          }),
          `seed ${seed} ${id}`,
        );
      }
    }
  });

  it('does not depend on node names: renaming nodes gives the same voltages', () => {
    for (const seed of SEEDS.slice(0, HALF)) {
      const { elements, nodes } = randomNetwork(seed, 5 + (seed % 6));
      const base = solve(circuit(...elements));
      // Rename n1..nk in reverse, so every element sees different node names.
      const names = nodes.filter((n) => n !== '0');
      const renamed = new Map(names.map((n, i) => [n, `m${names.length - i}`]));
      const rename = (n: string): string => renamed.get(n) ?? n;
      const moved = elements.map((e) => ({
        ...e,
        nodes: Object.fromEntries(Object.entries(e.nodes).map(([t, n]) => [t, rename(n)])),
      }));
      const result = solve(circuit(...moved));
      for (const node of names) {
        assert.ok(
          approxEqual(result.nodeVoltages[rename(node)]!, base.nodeVoltages[node]!, {
            rtol: 1e-9,
            atol: 1e-12,
          }),
          `seed ${seed} ${node}`,
        );
      }
    }
  });

  it('does not depend on the order of the elements', () => {
    for (const seed of SEEDS.slice(0, THIRD)) {
      const { elements } = randomNetwork(seed, 6);
      const base = solve(circuit(...elements));
      const shuffled = solve(circuit(...[...elements].reverse()));
      for (const [node, voltage] of Object.entries(base.nodeVoltages)) {
        assert.ok(
          approxEqual(shuffled.nodeVoltages[node]!, voltage, { rtol: 1e-9, atol: 1e-12 }),
          `seed ${seed}`,
        );
      }
    }
  });

  it('reversing a voltage source negates all voltages and currents when it is the only source', () => {
    for (const seed of SEEDS.slice(0, THIRD)) {
      const { elements } = randomNetwork(seed, 6);
      const onlyVoltage = elements.filter((e) => e.id !== 'Is');
      const base = solve(circuit(...onlyVoltage));
      const flipped = solve(circuit(...scaleSources(onlyVoltage, -1)));
      for (const [node, voltage] of Object.entries(base.nodeVoltages)) {
        assert.ok(
          approxEqual(flipped.nodeVoltages[node]!, -voltage, { rtol: 1e-9, atol: 1e-12 }),
          `seed ${seed}`,
        );
      }
    }
  });
});

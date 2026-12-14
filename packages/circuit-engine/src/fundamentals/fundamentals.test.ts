import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { solveDC } from '../analysis/dc.ts';
import type { DCSolved } from '../analysis/types.ts';
import { C, L, R, V, circuit } from '../testing/netlist.ts';
import { approxEqual } from '../verify/tolerances.ts';
import { currentDivider, voltageDivider } from './dividers.ts';
import { kclAtNode, kvlAroundLoop } from './kirchhoff.ts';
import { solveOhm } from './ohm.ts';
import { energy, powerSummary, storedEnergy } from './power.ts';
import type { FundamentalResult, FundamentalSolved } from './types.ts';

function ok(r: FundamentalResult): FundamentalSolved {
  assert.equal(r.status, 'ok', r.status === 'failed' ? r.reasons.join('; ') : '');
  return r as FundamentalSolved;
}
function close(actual: number, expected: number, what: string): void {
  assert.ok(
    approxEqual(actual, expected, { rtol: 1e-9, atol: 1e-12 }),
    `${what}: got ${actual}, expected ${expected}`,
  );
}
function verified(r: FundamentalSolved): void {
  assert.deepEqual(
    r.verification.checks.filter((c) => !c.passed),
    [],
  );
}

describe("Ohm's law", () => {
  it('finds R and P from V and I', () => {
    const r = ok(solveOhm({ voltage: 12, current: 0.5 }));
    close(r.answer['resistance']!.value, 24, 'R');
    close(r.answer['power']!.value, 6, 'P');
    verified(r);
  });

  it('finds I and P from V and R', () => {
    const r = ok(solveOhm({ voltage: 10, resistance: 200 }));
    close(r.answer['current']!.value, 0.05, 'I');
    close(r.answer['power']!.value, 0.5, 'P');
  });

  it('finds V and P from I and R', () => {
    const r = ok(solveOhm({ current: 0.002, resistance: 4700 }));
    close(r.answer['voltage']!.value, 9.4, 'V');
    close(r.answer['power']!.value, 0.0188, 'P');
  });

  it('finds I and R from V and P', () => {
    const r = ok(solveOhm({ voltage: 12, power: 6 }));
    close(r.answer['current']!.value, 0.5, 'I');
    close(r.answer['resistance']!.value, 24, 'R');
  });

  it('finds V and R from I and P', () => {
    const r = ok(solveOhm({ current: 0.5, power: 6 }));
    close(r.answer['voltage']!.value, 12, 'V');
    close(r.answer['resistance']!.value, 24, 'R');
  });

  it('finds V and I from R and P', () => {
    const r = ok(solveOhm({ resistance: 24, power: 6 }));
    close(r.answer['voltage']!.value, 12, 'V');
    close(r.answer['current']!.value, 0.5, 'I');
    verified(r);
  });

  it('every pair of inputs gives the same four values', () => {
    const truth = { voltage: 15, current: 0.025, resistance: 600, power: 0.375 };
    const names = ['voltage', 'current', 'resistance', 'power'] as const;
    for (let a = 0; a < 4; a += 1) {
      for (let b = a + 1; b < 4; b += 1) {
        const r = ok(solveOhm({ [names[a]!]: truth[names[a]!], [names[b]!]: truth[names[b]!] }));
        for (const name of names)
          close(r.answer[name]!.value, truth[name], `${names[a]}+${names[b]} -> ${name}`);
      }
    }
  });

  it('refuses the wrong number of inputs, impossible values and divisions by zero', () => {
    assert.equal(solveOhm({ voltage: 5 }).status, 'failed');
    assert.equal(solveOhm({ voltage: 5, current: 1, resistance: 5 }).status, 'failed');
    assert.equal(solveOhm({ voltage: 5, current: 0 }).status, 'failed');
    assert.equal(solveOhm({ voltage: 5, resistance: 0 }).status, 'failed');
    assert.equal(solveOhm({ voltage: 5, resistance: -3 }).status, 'failed');
    assert.equal(solveOhm({ resistance: 5, power: -1 }).status, 'failed');
    assert.equal(solveOhm({ voltage: NaN, current: 1 }).status, 'failed');
    assert.equal(solveOhm({ voltage: 0, power: 1 }).status, 'failed');
  });
});

describe('voltage divider', () => {
  it('10 V across 1 k and 2 k: the 2 k takes 6.667 V', () => {
    const r = ok(voltageDivider({ voltage: 10, resistances: [1000, 2000], target: 1 }));
    close(r.answer['voltage']!.value, 20 / 3, 'V(R2)');
    close(r.answer['current']!.value, 10 / 3000, 'I');
    verified(r);
  });

  it('works for three resistors and any target', () => {
    for (const target of [0, 1, 2]) {
      const r = ok(voltageDivider({ voltage: 9, resistances: [100, 200, 300], target }));
      close(r.answer['voltage']!.value, (9 * [100, 200, 300][target]!) / 600, `target ${target}`);
      verified(r);
    }
  });

  it('refuses bad input', () => {
    assert.equal(voltageDivider({ voltage: 5, resistances: [100], target: 0 }).status, 'failed');
    assert.equal(voltageDivider({ voltage: 5, resistances: [100, 0], target: 0 }).status, 'failed');
    assert.equal(
      voltageDivider({ voltage: 5, resistances: [100, 100], target: 2 }).status,
      'failed',
    );
  });
});

describe('current divider', () => {
  it('3 A into 6 ohm and 12 ohm: 2 A and 1 A', () => {
    const a = ok(currentDivider({ current: 3, resistances: [6, 12], target: 0 }));
    const b = ok(currentDivider({ current: 3, resistances: [6, 12], target: 1 }));
    close(a.answer['current']!.value, 2, 'I(R1)');
    close(b.answer['current']!.value, 1, 'I(R2)');
    close(a.answer['equivalentResistance']!.value, 4, 'R_eq');
    verified(a);
  });

  it('three branches: current shares follow conductance', () => {
    const r = ok(currentDivider({ current: 0.011, resistances: [1000, 2000, 4000], target: 2 }));
    close(
      r.answer['current']!.value,
      (0.011 * (1 / 4000)) / (1 / 1000 + 1 / 2000 + 1 / 4000),
      'I(R3)',
    );
    verified(r);
  });
});

describe('KCL, KVL, power and energy on a solved circuit', () => {
  const c = circuit(
    V('V1', 'a', '0', 12),
    R('R1', 'a', 'b', 4),
    R('R2', 'b', '0', 6),
    R('R3', 'b', '0', 12),
    C('C1', 'b', '0', 1e-6),
    L('L1', 'a', 'c', 0.01),
    R('R4', 'c', '0', 3),
  );
  const solved = solveDC(c) as DCSolved;

  it('the circuit solves', () => {
    assert.equal(solved.status, 'ok');
  });

  it('KCL at node b: 1.5 A in, 1 A and 0.5 A out', () => {
    const r = ok(kclAtNode(c, solved, 'b'));
    close(r.answer['sum']!.value, 0, 'sum');
    verified(r);
    assert.match(r.steps[1]!.text, /R1\.B: -1\.5 A/);
  });

  it('KVL around a loop sums to zero', () => {
    const r = ok(kvlAroundLoop(c, solved, ['a', 'b', '0', 'a']));
    close(r.answer['sum']!.value, 0, 'sum');
    verified(r);
  });

  it('rejects an open path, a path with no part between nodes and a missing node', () => {
    assert.equal(kvlAroundLoop(c, solved, ['a', 'b', '0']).status, 'failed');
    assert.equal(kvlAroundLoop(c, solved, ['b', 'c', '0', 'b']).status, 'failed');
    assert.equal(kclAtNode(c, solved, 'zz').status, 'failed');
  });

  it('power: what the source delivers equals what the resistors absorb', () => {
    const r = ok(powerSummary(solved));
    // V1 delivers 12 V x (1.5 A + 4 A) = 66 W. R1: 9 W, R2: 6 W, R3: 3 W, R4: 48 W.
    close(r.answer['delivered']!.value, 66, 'delivered');
    close(r.answer['absorbed']!.value, 66, 'absorbed');
    close(r.answer['P.R1']!.value, 9, 'P(R1)');
    close(r.answer['P.R4']!.value, 48, 'P(R4)');
    verified(r);
  });

  it('stored energy: the capacitor holds 1/2 C V^2 and the inductor 1/2 L I^2', () => {
    const r = ok(storedEnergy(c, solved));
    // V(b) = 12 x (4 / (4 + 4)) = 6 V -> 1/2 x 1e-6 x 36 = 18 uJ. I(L1) = 4 A -> 1/2 x 0.01 x 16 = 0.08 J.
    close(r.answer['W.C1']!.value, 18e-6, 'W(C1)');
    close(r.answer['W.L1']!.value, 0.08, 'W(L1)');
  });

  it('energy = P x t, in joules and kilowatt-hours', () => {
    const r = ok(energy(1500, 3600));
    close(r.answer['energy']!.value, 5.4e6, 'J');
    close(r.answer['kilowattHours']!.value, 1.5, 'kWh');
    assert.equal(energy(5, -1).status, 'failed');
  });
});

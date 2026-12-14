import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { solveFundamental, solveMethod, solveTheorem } from './index.ts';
import { R, V, circuit } from './testing/netlist.ts';

const c = circuit(
  V('V1', 'a', '0', 12),
  R('R1', 'a', 'p', 6),
  R('R2', 'p', '0', 3),
  R('RL', 'p', '0', 2),
);

describe('dispatch', () => {
  it('routes every theorem request to its solver', () => {
    const requests = [
      { theorem: 'thevenin', positive: 'p', negative: '0', loadElementId: 'RL' },
      { theorem: 'norton', positive: 'p', negative: '0', loadElementId: 'RL' },
      { theorem: 'max-power', positive: 'p', negative: '0', loadElementId: 'RL' },
      { theorem: 'superposition' },
      { theorem: 'source-transformation', sourceId: 'V1' },
      { theorem: 'millman', positive: 'p', negative: '0' },
      { theorem: 'compensation', resistorId: 'R2', newResistance: 5 },
      { theorem: 'substitution', elementId: 'R2', as: 'voltage' },
    ] as const;
    for (const request of requests) {
      const result = solveTheorem(c, request);
      assert.equal(result.theorem, request.theorem);
      if (result.status === 'ok') assert.equal(result.verification.verified, true, request.theorem);
    }
  });

  it('routes every method request', () => {
    for (const method of ['nodal', 'mesh', 'loop', 'branch'] as const) {
      const result = solveMethod(c, { method });
      assert.equal(result.method, method);
      assert.equal(result.status, 'ok', method);
    }
    const reduction = solveMethod(circuit(R('R1', 'a', 'x', 4), R('R2', 'x', '0', 6)), {
      method: 'equivalent-resistance',
      positive: 'a',
      negative: '0',
    });
    assert.equal(reduction.status, 'ok');
  });

  it('routes fundamentals, and asks for a circuit when one is needed', () => {
    assert.equal(solveFundamental({ topic: 'ohm', voltage: 12, current: 2 }).status, 'ok');
    assert.equal(
      solveFundamental({
        topic: 'voltage-divider',
        voltage: 10,
        resistances: [1000, 2000],
        target: 1,
      }).status,
      'ok',
    );
    assert.equal(
      solveFundamental({ topic: 'current-divider', current: 3, resistances: [6, 12], target: 0 })
        .status,
      'ok',
    );
    assert.equal(solveFundamental({ topic: 'energy', power: 100, seconds: 60 }).status, 'ok');
    assert.equal(solveFundamental({ topic: 'power' }).status, 'failed');
    assert.equal(solveFundamental({ topic: 'power' }, c).status, 'ok');
    assert.equal(solveFundamental({ topic: 'kcl', node: 'p' }, c).status, 'ok');
    assert.equal(solveFundamental({ topic: 'kvl', loop: ['a', 'p', '0', 'a'] }, c).status, 'ok');
    assert.equal(solveFundamental({ topic: 'energy', stored: true }, c).status, 'ok');
  });

  it('reports an unsolvable circuit instead of throwing', () => {
    const bad = circuit(V('V1', 'a', '0', 5), V('V2', 'a', '0', 3));
    const result = solveFundamental({ topic: 'power' }, bad);
    assert.equal(result.status, 'failed');
  });
});

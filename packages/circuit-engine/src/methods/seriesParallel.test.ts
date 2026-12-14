import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { C, G, I, L, R, V, circuit } from '../testing/netlist.ts';
import { randomNetwork, rng } from '../testing/random.ts';
import { approxEqual } from '../verify/tolerances.ts';
import { equivalentResistance } from './seriesParallel.ts';
import type { MethodResult, MethodSolved } from './types.ts';

function ok(r: MethodResult): MethodSolved {
  assert.equal(r.status, 'ok', r.status === 'ok' ? '' : r.reasons.join('; '));
  return r as MethodSolved;
}
function req(r: MethodSolved): number {
  return r.answer['Req']!.value;
}
function close(actual: number, expected: number, what: string): void {
  assert.ok(
    approxEqual(actual, expected, { rtol: 1e-9, atol: 1e-12 }),
    `${what}: got ${actual}, expected ${expected}`,
  );
}
function verified(r: MethodSolved): void {
  assert.deepEqual(
    r.verification.checks.filter((c) => !c.passed),
    [],
  );
}

describe('equivalent resistance by reduction', () => {
  it('series: 100 + 220 + 330 = 650 ohm', () => {
    const r = ok(
      equivalentResistance(
        circuit(R('R1', 'a', 'x', 100), R('R2', 'x', 'y', 220), R('R3', 'y', '0', 330)),
        { positive: 'a', negative: '0' },
      ),
    );
    close(req(r), 650, 'Req');
    verified(r);
    assert.equal(r.steps.filter((s) => s.title.includes('series')).length, 2);
  });

  it('parallel: 6 and 12 give 4 ohm', () => {
    const r = ok(
      equivalentResistance(circuit(R('R1', 'a', '0', 6), R('R2', 'a', '0', 12)), {
        positive: 'a',
        negative: '0',
      }),
    );
    close(req(r), 4, 'Req');
    verified(r);
  });

  it('golden case 2: 4 ohm in series with 6 ohm parallel 12 ohm is 8 ohm, in two steps', () => {
    const r = ok(
      equivalentResistance(
        circuit(R('R1', 'a', 'x', 4), R('R2', 'x', '0', 6), R('R3', 'x', '0', 12)),
        { positive: 'a', negative: '0' },
      ),
    );
    close(req(r), 8, 'Req');
    verified(r);
    const reductions = r.steps.filter((s) => s.id.startsWith('reduce'));
    assert.equal(reductions.length, 2);
    assert.match(reductions[0]!.title, /parallel/);
    assert.match(reductions[1]!.title, /series/);
  });

  it('a bridge needs a star-delta conversion, and the answer matches a hand solution', () => {
    // Unbalanced bridge: R1=100 (top-a), R2=200 (a-0), R3=100 (top-b), R4=300 (b-0), Rg=100 (a-b).
    // Apply 1 V at the top and solve the two node equations by Cramer's rule.
    const g1 = 1 / 100;
    const g2 = 1 / 200;
    const g3 = 1 / 100;
    const g4 = 1 / 300;
    const gg = 1 / 100;
    const a11 = g1 + g2 + gg;
    const a12 = -gg;
    const a22 = g3 + g4 + gg;
    const det = a11 * a22 - a12 * a12;
    const va = (g1 * a22 - a12 * g3) / det;
    const vb = (a11 * g3 - a12 * g1) / det;
    const current = g1 * (1 - va) + g3 * (1 - vb);
    const r = ok(
      equivalentResistance(
        circuit(
          R('R1', 'top', 'a', 100),
          R('R2', 'a', '0', 200),
          R('R3', 'top', 'b', 100),
          R('R4', 'b', '0', 300),
          R('Rg', 'a', 'b', 100),
        ),
        { positive: 'top', negative: '0' },
      ),
    );
    close(req(r), 1 / current, 'Req');
    verified(r);
    assert.ok(r.steps.some((s) => /star/.test(s.title)));
  });

  it('a balanced bridge is the same as ignoring the detector', () => {
    const r = ok(
      equivalentResistance(
        circuit(
          R('R1', 'top', 'a', 100),
          R('R2', 'a', '0', 200),
          R('R3', 'top', 'b', 300),
          R('R4', 'b', '0', 600),
          R('Rg', 'a', 'b', 50),
        ),
        { positive: 'top', negative: '0' },
      ),
    );
    close(req(r), 1 / (1 / 300 + 1 / 900), 'Req');
    verified(r);
  });

  it('switches off sources: a voltage source is a short, a current source is open', () => {
    const r = ok(
      equivalentResistance(
        circuit(
          V('V1', 'a', '0', 12),
          R('R1', 'a', 'p', 6),
          R('R2', 'p', '0', 3),
          I('I1', '0', 'p', 0.5),
        ),
        { positive: 'p', negative: '0' },
      ),
    );
    close(req(r), 2, 'Req');
    verified(r);
  });

  it('treats a capacitor as open and an inductor as short', () => {
    const r = ok(
      equivalentResistance(
        circuit(
          R('R1', 'a', 'x', 100),
          C('C1', 'x', '0', 1e-6),
          L('L1', 'x', 'y', 1e-3),
          R('R2', 'y', '0', 50),
        ),
        { positive: 'a', negative: '0' },
      ),
    );
    close(req(r), 150, 'Req');
    verified(r);
  });

  it('drops a resistor that goes nowhere, and one that is shorted out', () => {
    const r = ok(
      equivalentResistance(
        circuit(
          R('R1', 'a', '0', 10),
          R('Rdead', 'a', 'z', 99),
          R('Rshort', 'a', 'a2', 5),
          V('Vs', 'a', 'a2', 3),
        ),
        { positive: 'a', negative: '0' },
      ),
    );
    close(req(r), 10, 'Req');
    verified(r);
    assert.ok(r.steps.some((s) => /carries no current/.test(s.title)));
  });

  it('reports 0 for terminals joined by a short and an infinite resistance for terminals that are not joined', () => {
    const shorted = ok(
      equivalentResistance(
        circuit(V('V1', 'a', '0', 5), R('R1', 'a', 'x', 10), R('R2', 'x', '0', 10)),
        { positive: 'a', negative: '0' },
      ),
    );
    close(req(shorted), 0, 'Req');
    const open = ok(
      equivalentResistance(circuit(R('R1', 'a', 'x', 10), R('R2', 'b', '0', 10)), {
        positive: 'a',
        negative: 'b',
      }),
    );
    assert.equal(req(open), Number.POSITIVE_INFINITY);
  });

  it('uses the test source when there are dependent sources', () => {
    // R1 = 4 ohm with a VCCS that behaves like 4 ohm in parallel: 2 ohm.
    const r = ok(
      equivalentResistance(circuit(R('R1', 'x', '0', 4), G('G1', 'x', '0', 'x', '0', 0.25)), {
        positive: 'x',
        negative: '0',
      }),
    );
    close(req(r), 2, 'Req');
    assert.match(r.steps[0]!.title, /does not apply/);
    verified(r);
  });

  it('refuses a missing node or equal terminals', () => {
    const c = circuit(R('R1', 'a', '0', 10));
    assert.equal(
      equivalentResistance(c, { positive: 'zz', negative: '0' }).status,
      'not_applicable',
    );
    assert.equal(
      equivalentResistance(c, { positive: 'a', negative: 'a' }).status,
      'not_applicable',
    );
  });

  it('gives each step a drawable circuit', () => {
    const r = ok(
      equivalentResistance(
        circuit(R('R1', 'a', 'x', 4), R('R2', 'x', '0', 6), R('R3', 'x', '0', 12)),
        { positive: 'a', negative: '0' },
      ),
    );
    for (const step of r.steps.filter((s) => s.circuit !== undefined)) {
      assert.ok(step.circuit!.elements.length >= 1);
      assert.ok(step.circuit!.nodes.includes('0'));
    }
  });
});

describe('equivalent resistance: random networks agree with the test-source solution', () => {
  it('for 60 random resistor networks and ports', () => {
    for (let k = 0; k < 60; k += 1) {
      const seed = 7000 + k * 31;
      const { elements, nodes } = randomNetwork(seed, 3 + (seed % 9));
      const next = rng(seed + 1);
      const positive = nodes[Math.floor(next() * nodes.length)]!;
      const negative = nodes.filter((n) => n !== positive)[
        Math.floor(next() * (nodes.length - 1))
      ]!;
      const r = ok(equivalentResistance(circuit(...elements), { positive, negative }));
      assert.deepEqual(
        r.verification.checks.filter((c) => !c.passed),
        [],
        `seed ${seed}`,
      );
      // Zero is correct when the random port lands across the voltage source, which is shorted when switched off.
      assert.ok(req(r) >= 0, `seed ${seed}`);
    }
  });
});

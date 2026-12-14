import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AMP, C, D, E, F, G, H, I, L, OPAMP, R, V, circuit } from '../testing/netlist.ts';
import { randomNetwork } from '../testing/random.ts';
import { approxEqual } from '../verify/tolerances.ts';
import { solveNodal } from './nodal.ts';
import type { MethodResult, MethodSolved } from './types.ts';

function ok(r: MethodResult): MethodSolved {
  assert.equal(r.status, 'ok', r.status === 'ok' ? '' : r.reasons.join('; '));
  return r as MethodSolved;
}
function v(r: MethodSolved, node: string): number {
  return r.nodeVoltages![node]!;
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

describe('nodal analysis', () => {
  it('golden case 1, the divider: V(n2) = 20/3 V, with one KCL equation and one constraint', () => {
    const r = ok(
      solveNodal(
        circuit(V('V1', 'n1', '0', 10), R('R1', 'n1', 'n2', 1000), R('R2', 'n2', '0', 2000)),
      ),
    );
    close(v(r, 'n2'), 20 / 3, 'V(n2)');
    close(v(r, 'n1'), 10, 'V(n1)');
    verified(r);
    assert.deepEqual(r.equations.map((e) => e.kind).sort(), ['constraint', 'kcl']);
    assert.ok(r.equations.some((e) => e.label === 'KCL at node n2'));
  });

  it('golden case 3, two sources into a node: V(x) = 6 V', () => {
    const r = ok(
      solveNodal(
        circuit(
          V('V1', 'a', '0', 10),
          V('V2', 'b', '0', 5),
          R('R1', 'a', 'x', 2),
          R('R2', 'b', 'x', 2),
          R('R3', 'x', '0', 4),
        ),
      ),
    );
    close(v(r, 'x'), 6, 'V(x)');
    verified(r);
  });

  it('a floating voltage source makes a supernode, with one KCL for the pair', () => {
    // p = 10 V. R1 p-a 1k, Vs a-b 5 V, R2 b-0 2k, R3 a-0 3k. 6(a-10) + 2a + 3(a-5) = 0 -> a = 75/11.
    const r = ok(
      solveNodal(
        circuit(
          V('V0', 'p', '0', 10),
          R('R1', 'p', 'a', 1000),
          V('Vs', 'a', 'b', 5),
          R('R2', 'b', '0', 2000),
          R('R3', 'a', '0', 3000),
        ),
      ),
    );
    close(v(r, 'a'), 75 / 11, 'V(a)');
    close(v(r, 'b'), 75 / 11 - 5, 'V(b)');
    verified(r);
    assert.ok(r.equations.some((e) => e.kind === 'supernode' && e.label.includes('a, b')));
    assert.ok(r.steps.some((s) => /Supernode/.test(s.title)));
  });

  it('current sources go to the right-hand side', () => {
    // 2 mA into node x, which has 1k to ground and 3k to ground: V = 2 mA x 750 ohm = 1.5 V
    const r = ok(
      solveNodal(
        circuit(I('I1', '0', 'x', 0.002), R('R1', 'x', '0', 1000), R('R2', 'x', '0', 3000)),
      ),
    );
    close(v(r, 'x'), 1.5, 'V(x)');
    verified(r);
  });

  it('dependent sources: VCCS, VCVS and CCCS with a resistor as the controller', () => {
    const vccs = ok(
      solveNodal(
        circuit(
          V('V1', 'in', '0', 3),
          G('G1', '0', 'out', 'in', '0', 0.002),
          R('RL', 'out', '0', 1000),
        ),
      ),
    );
    close(v(vccs, 'out'), 6, 'VCCS output');
    const vcvs = ok(
      solveNodal(
        circuit(V('V1', 'in', '0', 2), E('E1', 'out', '0', 'in', '0', 5), R('RL', 'out', '0', 100)),
      ),
    );
    close(v(vcvs, 'out'), 10, 'VCVS output');
    const cccs = ok(
      solveNodal(
        circuit(
          V('V1', 'n1', '0', 10),
          R('Ra', 'n1', '0', 2000),
          F('F1', '0', 'x', 'Ra', 2),
          R('R2', 'x', '0', 1000),
        ),
      ),
    );
    close(v(cccs, 'x'), 10, 'CCCS output');
    for (const r of [vccs, vcvs, cccs]) verified(r);
  });

  it('CCVS with a resistor as the controller', () => {
    const r = ok(
      solveNodal(
        circuit(
          V('V1', 'n1', '0', 1),
          R('Rs', 'n1', '0', 100),
          H('H1', 'out', '0', 'Rs', 50),
          R('RL', 'out', '0', 1000),
        ),
      ),
    );
    close(v(r, 'out'), 0.5, 'V(out)');
    verified(r);
  });

  it('ideal op-amps: no KCL is written at the output, and the gain is right', () => {
    const inverting = ok(
      solveNodal(
        circuit(
          V('Vin', 'in', '0', 1),
          R('R1', 'in', 'inn', 1000),
          R('Rf', 'inn', 'out', 10000),
          OPAMP('U1', '0', 'inn', 'out'),
        ),
      ),
    );
    close(v(inverting, 'out'), -10, 'inverting gain');
    assert.ok(!inverting.equations.some((e) => e.label === 'KCL at node out'));
    verified(inverting);
    const noninverting = ok(
      solveNodal(
        circuit(
          V('Vin', 'in', '0', 0.5),
          OPAMP('U1', 'in', 'inn', 'out'),
          R('Rf', 'inn', 'out', 10000),
          R('R1', 'inn', '0', 1000),
        ),
      ),
    );
    close(v(noninverting, 'out'), 5.5, 'non-inverting gain');
    verified(noninverting);
    const amp = ok(
      solveNodal(
        circuit(V('Vin', 'in', '0', 0.2), AMP('A1', 'in', 'out', 25), R('RL', 'out', '0', 10)),
      ),
    );
    close(v(amp, 'out'), 5, 'amplifier');
  });

  it('capacitors are open and inductors are a short, which makes a supernode with ground', () => {
    const r = ok(
      solveNodal(
        circuit(
          V('V1', 'a', '0', 9),
          R('R1', 'a', 'b', 1000),
          C('C1', 'b', '0', 1e-6),
          R('R2', 'b', 'c', 2000),
          L('L1', 'c', '0', 1e-3),
        ),
      ),
    );
    // 9 V across 1k + 2k (the capacitor is open and the inductor a short): 3 mA, so V(b) = 9 - 3 = 6 V and V(c) = 0.
    close(v(r, 'c'), 0, 'V(c)');
    close(v(r, 'b'), 6, 'V(b)');
    verified(r);
  });

  it('gives a step with an answer for every node, for learning mode', () => {
    const r = ok(
      solveNodal(
        circuit(V('V1', 'n1', '0', 10), R('R1', 'n1', 'n2', 1000), R('R2', 'n2', '0', 2000)),
      ),
    );
    assert.deepEqual(
      r.steps.filter((s) => s.answer !== undefined).map((s) => s.id),
      ['solve-n1', 'solve-n2'],
    );
  });

  it('refuses unsupported parts and controllers it cannot express, and reports unsolvable circuits by cause', () => {
    assert.equal(
      solveNodal(circuit(V('V1', 'a', '0', 5), D('D1', 'a', '0'))).status,
      'not_applicable',
    );
    // CCCS controlled by a voltage source's current: not expressible with node voltages alone.
    const bad = solveNodal(
      circuit(
        V('V1', 'a', '0', 5),
        R('R1', 'a', 'b', 100),
        R('R2', 'b', '0', 100),
        F('F1', '0', 'x', 'V1', 2),
        R('R3', 'x', '0', 10),
      ),
    );
    assert.equal(bad.status, 'not_applicable');
    const loop = solveNodal(
      circuit(V('V1', 'a', '0', 5), V('V2', 'a', '0', 3), R('R1', 'a', '0', 10)),
    );
    assert.equal(loop.status, 'failed');
    assert.ok(
      loop.status === 'failed' && loop.diagnostics.some((d) => d.code === 'E_VSOURCE_LOOP'),
    );
  });

  it('agrees with the MNA solver on 40 random networks', () => {
    for (let k = 0; k < 40; k += 1) {
      const seed = 9100 + k * 17;
      const { elements } = randomNetwork(seed, 3 + (seed % 9));
      const r = ok(solveNodal(circuit(...elements)));
      verified(r);
    }
  });
});

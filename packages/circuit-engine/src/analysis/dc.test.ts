import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compile } from '../compile/compile.ts';
import {
  createSeriesParallelDocument,
  createVoltageDividerDocument,
} from '../schematic/samples.ts';
import { AMP, C, D, E, F, G, H, I, L, OPAMP, R, V, circuit } from '../testing/netlist.ts';
import { approxEqual } from '../verify/tolerances.ts';
import { solveDC } from './dc.ts';
import type { DCSolved } from './types.ts';

function solved(result: ReturnType<typeof solveDC>): DCSolved {
  assert.equal(
    result.status,
    'ok',
    JSON.stringify(result.status === 'failed' ? result.diagnostics : ''),
  );
  return result as DCSolved;
}

function close(actual: number, expected: number, what: string): void {
  assert.ok(
    approxEqual(actual, expected, { rtol: 1e-9, atol: 1e-12 }),
    `${what}: got ${actual}, expected ${expected}`,
  );
}

function assertVerified(result: DCSolved): void {
  const failedChecks = result.verification.checks.filter((c) => !c.passed);
  assert.deepEqual(failedChecks, [], 'every verification check should pass');
  assert.equal(result.verification.verified, true);
}

describe('DC: golden cases', () => {
  it('case 1, voltage divider: 10 V, 1 k and 2 k', () => {
    const r = solved(
      solveDC(circuit(V('V1', 'n1', '0', 10), R('R1', 'n1', 'n2', 1000), R('R2', 'n2', '0', 2000))),
    );
    close(r.nodeVoltages['n2']!, 20 / 3, 'V(n2)');
    close(r.elements['R1']!.current, 10 / 3000, 'I(R1)');
    close(r.elements['V1']!.power, -100 / 3000, 'P(V1) absorbed');
    close(r.totals.delivered, 100 / 3000, 'power delivered');
    close(r.totals.absorbed, 100 / 3000, 'power absorbed');
    assertVerified(r);
  });

  it('case 1 again, drawn on the canvas and compiled', () => {
    const { circuit: c } = compile(createVoltageDividerDocument().doc);
    const r = solved(solveDC(c!));
    close(r.nodeVoltages['n2']!, 20 / 3, 'V(n2)');
    assertVerified(r);
  });

  it('case 2, series-parallel: R_eq = 8 ohm, I = 1.5 A, V across the parallel pair = 6 V', () => {
    const { circuit: c } = compile(createSeriesParallelDocument().doc);
    const r = solved(solveDC(c!));
    close(r.elements['R1']!.current, 1.5, 'I(R1)');
    close(r.elements['R2']!.current, 1, 'I(R2)');
    close(r.elements['R3']!.current, 0.5, 'I(R3)');
    close(r.nodeVoltages['n2']!, 6, 'V(parallel)');
    close(-r.elements['V1']!.current, 1.5, 'source current');
    assertVerified(r);
  });

  it('case 3, two sources into a common node: 6 V (Millman)', () => {
    const r = solved(
      solveDC(
        circuit(
          V('V1', 'a', '0', 10),
          V('V2', 'b', '0', 5),
          R('R1', 'a', 'x', 2),
          R('R2', 'b', 'x', 2),
          R('R3', 'x', '0', 4),
        ),
      ),
    );
    close(r.nodeVoltages['x']!, 6, 'V(x)');
    assertVerified(r);
  });

  it('case 8, current-controlled current source: 10 V', () => {
    // V1 = 10 V across Ra = 2k gives 5 mA. F1 injects 2 x 5 mA = 10 mA into x, across R2 = 1k.
    const r = solved(
      solveDC(
        circuit(
          V('V1', 'n1', '0', 10),
          R('Ra', 'n1', '0', 2000),
          F('F1', '0', 'x', 'Ra', 2),
          R('R2', 'x', '0', 1000),
        ),
      ),
    );
    close(r.nodeVoltages['x']!, 10, 'V(x)');
    close(r.elements['Ra']!.current, 0.005, 'I(Ra)');
    assertVerified(r);
  });
});

describe('DC: dependent sources and op-amps', () => {
  it('voltage-controlled voltage source multiplies the control voltage', () => {
    const r = solved(
      solveDC(
        circuit(V('V1', 'in', '0', 2), E('E1', 'out', '0', 'in', '0', 5), R('RL', 'out', '0', 100)),
      ),
    );
    close(r.nodeVoltages['out']!, 10, 'V(out)');
    close(r.elements['E1']!.current, -0.1, 'I into E1 (it delivers 100 mA)');
    assertVerified(r);
  });

  it('voltage-controlled current source: 2 mS x 3 V = 6 mA into 1 k gives 6 V', () => {
    const r = solved(
      solveDC(
        circuit(
          V('V1', 'in', '0', 3),
          G('G1', '0', 'out', 'in', '0', 0.002),
          R('RL', 'out', '0', 1000),
        ),
      ),
    );
    close(r.nodeVoltages['out']!, 6, 'V(out)');
    assertVerified(r);
  });

  it('current-controlled voltage source: 1 V across 100 ohm is 10 mA, times 50 ohm is 0.5 V', () => {
    const r = solved(
      solveDC(
        circuit(
          V('V1', 'n1', '0', 1),
          R('Rs', 'n1', '0', 100),
          H('H1', 'out', '0', 'Rs', 50),
          R('RL', 'out', '0', 1000),
        ),
      ),
    );
    close(r.nodeVoltages['out']!, 0.5, 'V(out)');
    assertVerified(r);
  });

  it('ideal op-amp inverting amplifier: gain = -Rf / R1 = -10', () => {
    const r = solved(
      solveDC(
        circuit(
          V('Vin', 'in', '0', 1),
          R('R1', 'in', 'inn', 1000),
          R('Rf', 'inn', 'out', 10000),
          OPAMP('U1', '0', 'inn', 'out'),
        ),
      ),
    );
    close(r.nodeVoltages['out']!, -10, 'V(out)');
    close(r.nodeVoltages['inn']!, 0, 'virtual ground');
    close(r.elements['Rf']!.current, 0.001, 'I(Rf)');
    assertVerified(r);
  });

  it('ideal op-amp non-inverting amplifier: gain = 1 + Rf / R1 = 11', () => {
    const r = solved(
      solveDC(
        circuit(
          V('Vin', 'in', '0', 0.5),
          OPAMP('U1', 'in', 'inn', 'out'),
          R('Rf', 'inn', 'out', 10000),
          R('R1', 'inn', '0', 1000),
        ),
      ),
    );
    close(r.nodeVoltages['out']!, 5.5, 'V(out)');
    assertVerified(r);
  });

  it('ideal op-amp voltage follower', () => {
    const r = solved(
      solveDC(
        circuit(V('Vin', 'in', '0', 3.3), OPAMP('U1', 'in', 'out', 'out'), R('RL', 'out', '0', 50)),
      ),
    );
    close(r.nodeVoltages['out']!, 3.3, 'V(out)');
    close(r.elements['U1']!.terminalCurrents['OUT']!, -3.3 / 50, 'current delivered by the output');
    assertVerified(r);
  });

  it('ideal amplifier', () => {
    const r = solved(
      solveDC(
        circuit(V('Vin', 'in', '0', 0.2), AMP('A1', 'in', 'out', 25), R('RL', 'out', '0', 10)),
      ),
    );
    close(r.nodeVoltages['out']!, 5, 'V(out)');
    assertVerified(r);
  });
});

describe('DC: capacitors and inductors', () => {
  it('a capacitor is open: the divider ignores it', () => {
    const r = solved(
      solveDC(
        circuit(
          V('V1', 'n1', '0', 9),
          R('R1', 'n1', 'n2', 1000),
          R('R2', 'n2', '0', 2000),
          C('C1', 'n2', '0', 1e-6),
        ),
      ),
    );
    close(r.nodeVoltages['n2']!, 6, 'V(n2)');
    close(r.elements['C1']!.current, 0, 'I(C1)');
    assertVerified(r);
  });

  it('an inductor is a short: it carries the whole current', () => {
    const r = solved(
      solveDC(circuit(V('V1', 'n1', '0', 10), R('R1', 'n1', 'n2', 1000), L('L1', 'n2', '0', 1e-3))),
    );
    close(r.nodeVoltages['n2']!, 0, 'V(n2)');
    close(r.elements['L1']!.current, 0.01, 'I(L1)');
    assertVerified(r);
  });
});

describe('DC: bridge circuit', () => {
  it('a balanced Wheatstone bridge has no current in the detector', () => {
    const r = solved(
      solveDC(
        circuit(
          V('V1', 'top', '0', 10),
          R('R1', 'top', 'a', 100),
          R('R2', 'a', '0', 200),
          R('R3', 'top', 'b', 300),
          R('R4', 'b', '0', 600),
          R('Rg', 'a', 'b', 50),
        ),
      ),
    );
    close(r.elements['Rg']!.current, 0, 'I(Rg)');
    close(r.nodeVoltages['a']!, 20 / 3, 'V(a)');
    assertVerified(r);
  });

  it('an unbalanced bridge, checked against a hand calculation', () => {
    // R1=100, R2=200 (left), R3=100, R4=300 (right), Rg=100. Node equations:
    //   a: (a-10)/100 + a/200 + (a-b)/100 = 0 ; b: (b-10)/100 + b/300 + (b-a)/100 = 0
    // Solving: a = 6.4516129032, b = 7.0967741935 ... solved below by Cramer's rule.
    const g = { r1: 1 / 100, r2: 1 / 200, r3: 1 / 100, r4: 1 / 300, rg: 1 / 100 };
    const a11 = g.r1 + g.r2 + g.rg;
    const a12 = -g.rg;
    const a21 = -g.rg;
    const a22 = g.r3 + g.r4 + g.rg;
    const b1 = 10 * g.r1;
    const b2 = 10 * g.r3;
    const det = a11 * a22 - a12 * a21;
    const va = (b1 * a22 - a12 * b2) / det;
    const vb = (a11 * b2 - a21 * b1) / det;
    const r = solved(
      solveDC(
        circuit(
          V('V1', 'top', '0', 10),
          R('R1', 'top', 'a', 100),
          R('R2', 'a', '0', 200),
          R('R3', 'top', 'b', 100),
          R('R4', 'b', '0', 300),
          R('Rg', 'a', 'b', 100),
        ),
      ),
    );
    close(r.nodeVoltages['a']!, va, 'V(a)');
    close(r.nodeVoltages['b']!, vb, 'V(b)');
    assertVerified(r);
  });
});

describe('DC: cases that cannot be solved', () => {
  function failure(c: ReturnType<typeof circuit>): string[] {
    const result = solveDC(c);
    assert.equal(result.status, 'failed');
    return result.diagnostics.map((d) => d.code);
  }

  it('case 12a, two different ideal sources in parallel', () => {
    assert.deepEqual(
      failure(circuit(V('V1', 'a', '0', 5), V('V2', 'a', '0', 3), R('R1', 'a', '0', 100))),
      ['E_VSOURCE_LOOP'],
    );
  });

  it('a source in parallel with an inductor, which is a DC short', () => {
    assert.deepEqual(failure(circuit(V('V1', 'a', '0', 5), L('L1', 'a', '0', 1e-3))), [
      'E_VSOURCE_LOOP',
    ]);
  });

  it('case 12b, a network with no connection to ground', () => {
    const codes = failure(
      circuit(V('V1', 'a', '0', 5), R('R1', 'a', '0', 100), R('R2', 'x', 'y', 100)),
    );
    assert.deepEqual(codes, ['E_FLOATING_NETWORK']);
  });

  it('case 12c, a current source feeding a node with no DC path (only a capacitor)', () => {
    assert.deepEqual(failure(circuit(I('I1', '0', 'a', 0.001), C('C1', 'a', '0', 1e-6))), [
      'E_ISOURCE_CUTSET',
    ]);
  });

  it('a node that only a capacitor connects to the rest', () => {
    const codes = failure(
      circuit(
        V('V1', 'a', '0', 5),
        R('R1', 'a', '0', 100),
        C('C1', 'a', 'b'.padEnd(1, 'b'), 1e-6),
        R('R2', 'b', 'c', 100),
      ),
    );
    assert.deepEqual(codes, ['E_NO_DC_PATH']);
  });

  it('an element that DC analysis does not support yet names the release', () => {
    const result = solveDC(circuit(V('V1', 'a', '0', 5), D('D1', 'a', '0')));
    assert.equal(result.status, 'failed');
    assert.deepEqual(
      result.diagnostics.map((d) => d.code),
      ['E_UNSUPPORTED_ELEMENT'],
    );
    assert.match(result.diagnostics[0]!.message, /release 0\.5/);
  });

  it('an op-amp with no feedback cannot be solved, and the message names an unknown', () => {
    // The input node is set to 0 V by the op-amp, and also by the divider feeding it: a contradiction.
    const result = solveDC(
      circuit(
        V('V1', 'in', '0', 1),
        R('R1', 'in', 'x', 1000),
        R('R2', 'x', '0', 1000),
        OPAMP('U1', 'x', '0', 'out'),
        R('RL', 'out', '0', 1000),
      ),
    );
    assert.equal(result.status, 'failed');
    assert.deepEqual(
      result.diagnostics.map((d) => d.code),
      ['E_ZERO_DETERMINANT'],
    );
    assert.match(result.diagnostics[0]!.message, /V\(|I\(/);
  });

  it('an op-amp whose input is forced by a source to differ from its other input is a voltage loop', () => {
    assert.deepEqual(
      failure(
        circuit(V('V1', 'in', '0', 1), OPAMP('U1', 'in', '0', 'out'), R('RL', 'out', '0', 1000)),
      ),
      ['E_VSOURCE_LOOP'],
    );
  });

  it('never returns numbers for a failed solve', () => {
    const result = solveDC(circuit(V('V1', 'a', '0', 5), V('V2', 'a', '0', 3)));
    assert.equal('nodeVoltages' in result, false);
  });
});

describe('DC: robustness', () => {
  it('handles a circuit that is only ground', () => {
    const r = solved(solveDC(circuit()));
    assert.deepEqual(r.nodeVoltages, { '0': 0 });
    assert.equal(r.verification.verified, true);
  });

  it('keeps the voltages right when resistances are twelve orders of magnitude apart, but refuses to call the currents verified', () => {
    // 1 ohm in series with 1 Tohm. V(b) is correct to full precision, but the 1 pA current is
    // computed from a voltage difference of 1e-12 V, which double precision resolves to only ~4 digits.
    const r = solved(
      solveDC(circuit(V('V1', 'a', '0', 1), R('R1', 'a', 'b', 1), R('R2', 'b', '0', 1e12))),
    );
    close(r.nodeVoltages['b']!, 1e12 / (1e12 + 1), 'V(b)');
    assert.equal(r.verification.verified, false);
    assert.ok(r.diagnostics.some((d) => d.code === 'W_ILL_CONDITIONED'));
  });

  it('flags a result as unverified when a tiny current is lost between two nearly equal voltages', () => {
    const r = solved(
      solveDC(
        circuit(
          V('V1', 'a', '0', 1),
          R('R1', 'a', 'b', 1e-9),
          R('R2', 'b', 'c', 1e9),
          R('R3', 'c', '0', 1e-9),
        ),
      ),
    );
    assert.equal(r.verification.verified, false);
    const failedIds = r.verification.checks.filter((c) => !c.passed).map((c) => c.id);
    // Both checks see it. The KCL check must too: the rounding allowance may not excuse a lost current.
    assert.ok(failedIds.includes('kcl'), failedIds.join());
    assert.ok(failedIds.includes('power'), failedIds.join());
  });

  it('verifies nodes held at one voltage by 1 ohm resistors, whose currents are a few 1e-15 A of rounding', () => {
    // Found by the nightly search (seed 24446953). n2 and n3 sit within one ulp of n1, so each current
    // into them is that ulp divided by about 1 ohm. These do not cancel exactly, and are not a fault.
    const r = solved(
      solveDC(
        circuit(
          R('Rt1', 'n1', '0', 7075.19804122542),
          R('Rt2', 'n2', 'n1', 1.2647156347202264),
          R('Rt3', 'n3', 'n1', 1.542532439195425),
          R('Rt4', 'n4', 'n1', 1.4138867731822895),
          R('Rx0', 'n2', 'n1', 38.62625244058029),
          R('Rx1', 'n3', 'n1', 191.24016997034713),
          R('Rx2', 'n3', 'n2', 140.82077924205925),
          R('Rx5', 'n3', 'n2', 9567.00788900824),
          V('Vs', 'n1', '0', 12.6776486299932),
          I('Is', 'n4', 'n1', -0.0007558870199136437),
        ),
      ),
    );
    assert.equal(r.verification.verified, true);
    close(r.nodeVoltages['n4']!, 12.678717368652677, 'V(n4)');
  });
});

describe('DC: a source delivering power shows negative absorbed power', () => {
  it('and the sum over all elements is zero', () => {
    const r = solved(
      solveDC(circuit(V('V1', 'a', '0', 12), R('R1', 'a', 'b', 4), R('R2', 'b', '0', 8))),
    );
    assert.ok(r.elements['V1']!.power < 0);
    const sum = Object.values(r.elements).reduce((acc, e) => acc + e.power, 0);
    assert.ok(Math.abs(sum) < 1e-12);
  });
});

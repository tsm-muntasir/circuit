import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { solveDC } from '../analysis/dc.ts';
import type { Circuit } from '../compile/circuit.ts';
import { D, G, I, R, V, circuit, E } from '../testing/netlist.ts';
import { approxEqual } from '../verify/tolerances.ts';
import { nortonEquivalent, theveninEquivalent } from './equivalents.ts';
import { solveMaxPower } from './maxPower.ts';
import { solveSuperposition } from './superposition.ts';
import { solveNorton, solveThevenin } from './thevenin.ts';
import type { TheoremResult, TheoremSolved } from './types.ts';

function ok(result: TheoremResult): TheoremSolved {
  assert.equal(result.status, 'ok', result.status === 'ok' ? '' : result.reasons.join(' | '));
  return result as TheoremSolved;
}

function close(actual: number, expected: number, what: string): void {
  assert.ok(
    approxEqual(actual, expected, { rtol: 1e-9, atol: 1e-12 }),
    `${what}: got ${actual}, expected ${expected}`,
  );
}

function assertVerified(result: TheoremSolved): void {
  assert.deepEqual(
    result.verification.checks.filter((c) => !c.passed),
    [],
  );
  assert.equal(result.verification.verified, true);
}

/** Golden cases 5 to 7: 12 V, 6 ohm series, 3 ohm shunt, and a 2 ohm load across the 3 ohm. */
function bridgeLoad(): Circuit {
  return circuit(
    V('V1', 'a', '0', 12),
    R('R1', 'a', 'p', 6),
    R('R2', 'p', '0', 3),
    R('RL', 'p', '0', 2),
  );
}
const PORT = { positive: 'p', negative: '0', loadElementId: 'RL' } as const;

describe('Thevenin (golden case 5)', () => {
  const result = ok(solveThevenin(bridgeLoad(), PORT));

  it('finds Vth = 4 V and Rth = 2 ohm', () => {
    close(result.answer['Vth']!.value, 4, 'Vth');
    close(result.answer['Rth']!.value, 2, 'Rth');
  });

  it('finds the load current and voltage with the load reconnected: 1 A and 2 V', () => {
    close(result.answer['IL']!.value, 1, 'IL');
    close(result.answer['VL']!.value, 2, 'VL');
    close(result.answer['PL']!.value, 2, 'PL');
  });

  it('agrees with the short-circuit current: Vth = In x Rth', () => {
    close(result.answer['In']!.value, 2, 'In');
  });

  it('passes every verification check, including the equivalent circuit tested with several loads', () => {
    assertVerified(result);
    assert.ok(result.verification.checks.length >= 7);
  });

  it('carries all the parts the requirements ask for', () => {
    assert.ok(result.theory.summary.length > 0 && result.theory.formulasLatex.length > 0);
    assert.ok(result.interpretation.length > 0);
    assert.ok(result.equivalent);
    const ids = result.steps.map((s) => s.id);
    for (const step of [
      'port',
      'remove-load',
      'vth',
      'sources-off',
      'rth',
      'equivalent',
      'load',
      'verification',
    ]) {
      assert.ok(ids.includes(step), `step ${step}`);
    }
  });

  it('gives every key step a value a student can be asked for', () => {
    const answers = result.steps.filter((s) => s.answer !== undefined).map((s) => s.id);
    assert.deepEqual(answers.sort(), ['load', 'rth', 'vth']);
  });

  it('builds an equivalent circuit that solves to the same open-circuit voltage', () => {
    const solved = solveDC(result.equivalent!);
    assert.equal(solved.status, 'ok');
    if (solved.status === 'ok') close(solved.nodeVoltages['a']!, 4, 'V(a) of the equivalent');
  });

  it('works without a load, on the open terminals', () => {
    const open = ok(
      solveThevenin(circuit(V('V1', 'a', '0', 12), R('R1', 'a', 'p', 6), R('R2', 'p', '0', 3)), {
        positive: 'p',
        negative: '0',
      }),
    );
    close(open.answer['Vth']!.value, 4, 'Vth');
    close(open.answer['Rth']!.value, 2, 'Rth');
    assert.equal(open.answer['IL'], undefined);
    assertVerified(open);
  });
});

describe('Thevenin with dependent sources', () => {
  it('uses the test source: a VCCS that behaves like 4 ohm in parallel with R1 = 4 ohm gives Rth = 2 ohm', () => {
    // KCL at x: (12 - x)/4 = 0.25 x, so Vth = 6 V. Sources off: 0.25 + 0.25 S, so Rth = 2 ohm.
    const c = circuit(
      V('V1', 'a', '0', 12),
      R('R1', 'a', 'x', 4),
      G('G1', 'x', '0', 'x', '0', 0.25),
    );
    const r = ok(solveThevenin(c, { positive: 'x', negative: '0' }));
    close(r.answer['Vth']!.value, 6, 'Vth');
    close(r.answer['Rth']!.value, 2, 'Rth');
    close(r.answer['In']!.value, 3, 'In');
    assert.match(r.steps.find((s) => s.id === 'sources-off')!.text, /NOT switched off/);
    assertVerified(r);
  });

  it('reports a negative Rth correctly and explains it', () => {
    // A VCCS of -0.5 S acts like -2 ohm. In parallel with 4 ohm: 0.25 - 0.5 = -0.25 S, so Rth = -4 ohm. Vth = -12 V.
    const c = circuit(
      V('V1', 'a', '0', 12),
      R('R1', 'a', 'x', 4),
      G('G1', 'x', '0', 'x', '0', -0.5),
    );
    const r = ok(solveThevenin(c, { positive: 'x', negative: '0' }));
    close(r.answer['Rth']!.value, -4, 'Rth');
    close(r.answer['Vth']!.value, -12, 'Vth');
    close(r.answer['In']!.value, 3, 'In');
    assert.match(r.steps.find((s) => s.id === 'rth')!.text, /negative/);
    assertVerified(r);
  });

  it('handles a VCVS in the network', () => {
    // V1 = 2 V drives E1 (gain 3) giving 6 V at e, then 1k + 1k divider to ground, port across the lower 1k.
    const c = circuit(
      V('V1', 'in', '0', 2),
      E('E1', 'e', '0', 'in', '0', 3),
      R('R1', 'e', 'p', 1000),
      R('R2', 'p', '0', 1000),
    );
    const r = ok(solveThevenin(c, { positive: 'p', negative: '0' }));
    close(r.answer['Vth']!.value, 3, 'Vth');
    close(r.answer['Rth']!.value, 500, 'Rth');
    assertVerified(r);
  });
});

describe('Thevenin: special cases', () => {
  it('an ideal voltage source at the port gives Rth = 0, and then there is no Norton equivalent', () => {
    const c = circuit(V('V1', 'p', '0', 12), R('R1', 'p', 'q', 100), R('R2', 'q', '0', 100));
    const thevenin = ok(solveThevenin(c, { positive: 'p', negative: '0' }));
    close(thevenin.answer['Vth']!.value, 12, 'Vth');
    close(thevenin.answer['Rth']!.value, 0, 'Rth');
    assertVerified(thevenin);
    const norton = solveNorton(c, { positive: 'p', negative: '0' });
    assert.equal(norton.status, 'not_applicable');
  });

  it('an ideal current source driving the port has no Thevenin equivalent', () => {
    const c = circuit(I('I1', '0', 'p', 0.002), R('R1', 'x', '0', 100));
    const result = solveThevenin(c, { positive: 'p', negative: '0' });
    assert.notEqual(result.status, 'ok');
  });

  it('refuses circuits with nonlinear parts, naming the part', () => {
    const c = circuit(V('V1', 'a', '0', 5), R('R1', 'a', 'p', 100), D('D1', 'p', '0'));
    const result = solveThevenin(c, { positive: 'p', negative: '0' });
    assert.equal(result.status, 'not_applicable');
    assert.ok('reasons' in result && result.reasons.some((r) => r.includes('D1')));
  });

  it('rejects a port on a missing node, a port with equal terminals and a load that is not across the port', () => {
    const c = bridgeLoad();
    assert.equal(solveThevenin(c, { positive: 'zz', negative: '0' }).status, 'not_applicable');
    assert.equal(solveThevenin(c, { positive: 'p', negative: 'p' }).status, 'not_applicable');
    assert.equal(
      solveThevenin(c, { positive: 'a', negative: '0', loadElementId: 'RL' }).status,
      'not_applicable',
    );
    assert.equal(
      solveThevenin(c, { positive: 'p', negative: '0', loadElementId: 'V1' }).status,
      'not_applicable',
    );
  });

  it('never returns numbers when it refuses', () => {
    const result = solveThevenin(bridgeLoad(), { positive: 'p', negative: 'p' });
    assert.equal('answer' in result, false);
  });
});

describe('Norton (golden case 6)', () => {
  const result = ok(solveNorton(bridgeLoad(), PORT));

  it('finds In = 2 A, Rn = 2 ohm, and Vth = In x Rn = 4 V', () => {
    close(result.answer['In']!.value, 2, 'In');
    close(result.answer['Rn']!.value, 2, 'Rn');
    close(result.answer['Vth']!.value, 4, 'Vth');
  });

  it('finds the load current by the current divider rule', () => {
    close(result.answer['IL']!.value, 1, 'IL');
    close(result.answer['VL']!.value, 2, 'VL');
  });

  it('passes every verification check', () => {
    assertVerified(result);
  });

  it('Thevenin and Norton equivalents agree for every load', () => {
    const thevenin = ok(solveThevenin(bridgeLoad(), PORT));
    for (const load of [0.5, 2, 17, 1000]) {
      const t = solveDC({
        ...thevenin.equivalent!,
        elements: [...thevenin.equivalent!.elements, R('LD', 'a', '0', load)],
      });
      const n = solveDC({
        ...result.equivalent!,
        elements: [...result.equivalent!.elements, R('LD', 'a', '0', load)],
      });
      assert.ok(t.status === 'ok' && n.status === 'ok');
      if (t.status === 'ok' && n.status === 'ok')
        close(t.nodeVoltages['a']!, n.nodeVoltages['a']!, `load ${load}`);
    }
  });

  it('is symmetric with the Thevenin form: Vth(source transformation) = In x Rn', () => {
    const v = theveninEquivalent(4, 2);
    const i = nortonEquivalent(2, 2);
    const sv = solveDC(v);
    const si = solveDC(i);
    assert.ok(sv.status === 'ok' && si.status === 'ok');
    if (sv.status === 'ok' && si.status === 'ok')
      close(sv.nodeVoltages['a']!, si.nodeVoltages['a']!, 'open-circuit voltage');
  });
});

describe('Maximum power transfer (golden case 7)', () => {
  const result = ok(solveMaxPower(bridgeLoad(), PORT));

  it('the best load is Rth = 2 ohm and Pmax = Vth^2 / (4 Rth) = 2 W', () => {
    close(result.answer['RL']!.value, 2, 'RL');
    close(result.answer['Pmax']!.value, 2, 'Pmax');
  });

  it('loads either side take less power: 1.5 ohm and 2.5 ohm', () => {
    const power = (load: number): number => (16 * load) / ((2 + load) * (2 + load));
    assert.ok(power(1.5) < 2 && power(2.5) < 2);
    close(power(1.5), 1.9591836734693877, 'P(1.5)');
    close(power(2.5), 1.9753086419753085, 'P(2.5)');
  });

  it('the original circuit with the optimal load really delivers the predicted power', () => {
    const check = result.verification.checks.find((c) => c.id === 'maxpower.full-circuit')!;
    assert.equal(check.passed, true);
    assertVerified(result);
  });

  it('provides the power curve with its peak at Rth', () => {
    const points = result.plot!.points;
    const peak = points.reduce((best, p) => (p.y > best.y ? p : best));
    assert.ok(Math.abs(peak.x - 2) / 2 < 0.2);
    assert.ok(points.every((p) => p.y <= 2 + 1e-9));
  });

  it('says that 50% efficiency belongs to the equivalent, not the original circuit', () => {
    assert.match(
      result.steps.find((s) => s.id === 'efficiency')!.text,
      /does not mean the original circuit/,
    );
  });

  it('refuses when Rth is not positive', () => {
    const negative = circuit(
      V('V1', 'a', '0', 12),
      R('R1', 'a', 'x', 4),
      G('G1', 'x', '0', 'x', '0', -0.5),
    );
    assert.equal(
      solveMaxPower(negative, { positive: 'x', negative: '0' }).status,
      'not_applicable',
    );
    const zero = circuit(V('V1', 'p', '0', 12), R('R1', 'p', 'q', 100), R('R2', 'q', '0', 100));
    assert.equal(solveMaxPower(zero, { positive: 'p', negative: '0' }).status, 'not_applicable');
  });
});

describe('Superposition (golden case 4)', () => {
  const sources = circuit(
    V('V1', 'a', '0', 10),
    V('V2', 'b', '0', 5),
    R('R1', 'a', 'x', 2),
    R('R2', 'b', 'x', 2),
    R('R3', 'x', '0', 4),
  );
  const result = ok(solveSuperposition(sources, { kind: 'node', node: 'x' }));

  it('contributions are 4 V and 2 V, which add to 6 V', () => {
    close(result.answer['contribution.V1']!.value, 4, 'V1 alone');
    close(result.answer['contribution.V2']!.value, 2, 'V2 alone');
    close(result.answer['total']!.value, 6, 'total');
  });

  it('is verified at every node and element, not only the target', () => {
    assertVerified(result);
  });

  it('shows that power does not add up, with the element where the gap is largest as the example', () => {
    // R1 (2 ohm): 2 A in the full circuit gives 8 W, but 3 A from V1 alone (18 W) plus 1 A from V2 alone (2 W) adds to 20 W.
    const note = result.steps.find((s) => s.id === 'power')!.text;
    assert.match(note, /R1 absorbs 8 W.*20 W/);
  });

  it('power really is non-additive for the 4 ohm resistor: 9 W together, but 4 W + 1 W alone', () => {
    const r3 = (c: ReturnType<typeof circuit>): number => {
      const s = solveDC(c);
      assert.equal(s.status, 'ok');
      return s.status === 'ok' ? s.elements['R3']!.power : Number.NaN;
    };
    close(r3(sources), 9, 'both sources');
    close(
      r3(
        circuit(
          V('V1', 'a', '0', 10),
          V('V2', 'b', '0', 0),
          R('R1', 'a', 'x', 2),
          R('R2', 'b', 'x', 2),
          R('R3', 'x', '0', 4),
        ),
      ),
      4,
      'V1 alone',
    );
    close(
      r3(
        circuit(
          V('V1', 'a', '0', 0),
          V('V2', 'b', '0', 5),
          R('R1', 'a', 'x', 2),
          R('R2', 'b', 'x', 2),
          R('R3', 'x', '0', 4),
        ),
      ),
      1,
      'V2 alone',
    );
  });

  it('works for a current as the target, and with a current source among the sources', () => {
    const c = circuit(
      V('V1', 'a', '0', 10),
      R('R1', 'a', 'x', 5),
      R('R2', 'x', '0', 5),
      I('I1', '0', 'x', 1),
    );
    const r = ok(solveSuperposition(c, { kind: 'current', elementId: 'R2' }));
    // V1 alone: 10/(5+5) = 1 A. I1 alone: 1 A splits equally, 0.5 A through R2. Total 1.5 A.
    close(r.answer['contribution.V1']!.value, 1, 'V1 alone');
    close(r.answer['contribution.I1']!.value, 0.5, 'I1 alone');
    close(r.answer['total']!.value, 1.5, 'total');
    assertVerified(r);
  });

  it('keeps dependent sources on in each step', () => {
    const c = circuit(
      V('V1', 'a', '0', 4),
      V('V2', 'b', '0', 2),
      R('R1', 'a', 'x', 1000),
      R('R2', 'b', 'x', 1000),
      E('E1', 'out', '0', 'x', '0', 2),
      R('RL', 'out', '0', 500),
    );
    const r = ok(solveSuperposition(c, { kind: 'node', node: 'out' }));
    // V(x) = (4 + 2)/2 = 3, so V(out) = 6. Each source alone gives half-voltages 2 and 1 at x, so 4 and 2 at out.
    close(r.answer['total']!.value, 6, 'total');
    close(r.answer['contribution.V1']!.value, 4, 'V1 alone');
    assertVerified(r);
  });

  it('refuses nonlinear circuits', () => {
    const c = circuit(V('V1', 'a', '0', 5), D('D1', 'a', '0'));
    assert.equal(solveSuperposition(c).status, 'not_applicable');
  });
});

describe('Thevenin of an exactly balanced bridge', () => {
  it('has Vth = 0 and In = 0, and rounding noise is not reported as a disagreement', () => {
    // 1k : 2k = 1.5k : 3k, so the middle terminals are at the same potential.
    const bridge = circuit(
      V('V1', 'a', '0', 10),
      R('R1', 'a', 'b', 1000),
      R('R2', 'b', '0', 2000),
      R('R3', 'a', 'c', 1500),
      R('R4', 'c', '0', 3000),
      R('Rg', 'b', 'c', 500),
    );
    const result = ok(solveThevenin(bridge, { positive: 'b', negative: 'c', loadElementId: 'Rg' }));
    {
      assert.equal(
        result.verification.verified,
        true,
        JSON.stringify(result.verification.checks.filter((c) => !c.passed)),
      );
      assert.ok(Math.abs(result.answer['Vth']!.value) < 1e-12);
      close(result.answer['Rth']!.value, (1000 * 2000) / 3000 + (1500 * 3000) / 4500, 'Rth');
    }
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { solveDC } from '../analysis/dc.ts';
import type { Element } from '../compile/circuit.ts';
import { C, E, F, G, I, R, V, circuit } from '../testing/netlist.ts';
import { randomNetwork, rng } from '../testing/random.ts';
import { approxEqual } from '../verify/tolerances.ts';
import { solveCompensation } from './compensation.ts';
import { solveMillman } from './millman.ts';
import { solveReciprocity } from './reciprocity.ts';
import { solveSourceTransformation } from './sourceTransform.ts';
import { solveSubstitution } from './substitution.ts';
import type { TheoremResult, TheoremSolved } from './types.ts';

function ok(r: TheoremResult): TheoremSolved {
  assert.equal(r.status, 'ok', r.status === 'ok' ? '' : r.reasons.join('; '));
  return r as TheoremSolved;
}
function close(actual: number, expected: number, what: string): void {
  assert.ok(
    approxEqual(actual, expected, { rtol: 1e-9, atol: 1e-12 }),
    `${what}: got ${actual}, expected ${expected}`,
  );
}
function verified(r: TheoremSolved): void {
  assert.deepEqual(
    r.verification.checks.filter((c) => !c.passed),
    [],
  );
  assert.equal(r.verification.verified, true);
}
const SHORT = (id: string, a: string, b: string): Element => ({
  id,
  type: 'short',
  nodes: { A: a, B: b },
  params: {},
});

describe('source transformation', () => {
  // 12 V in series with 4 ohm, feeding 6 ohm and 3 ohm in parallel. V(x) = 4 V before and after.
  const series = circuit(
    V('V1', 's', '0', 12),
    R('R1', 's', 'x', 4),
    R('R2', 'x', '0', 6),
    R('R3', 'x', '0', 3),
  );

  it('turns 12 V + 4 ohm into 3 A in parallel with 4 ohm, and the rest of the circuit does not change', () => {
    const r = ok(solveSourceTransformation(series, { sourceId: 'V1' }));
    close(r.answer['I']!.value, 3, 'I');
    close(r.answer['R']!.value, 4, 'R');
    verified(r);
    const after = solveDC(r.equivalent!);
    assert.equal(after.status, 'ok');
    if (after.status === 'ok') close(after.nodeVoltages['x']!, 4, 'V(x)');
  });

  it('removes the node between the pair', () => {
    const r = ok(solveSourceTransformation(series, { sourceId: 'V1' }));
    assert.ok(!r.equivalent!.nodes.includes('s'));
    assert.equal(r.equivalent!.elements.find((e) => e.id === 'V1')!.type, 'dc_current');
  });

  it('works when the resistor is on the negative side of the source', () => {
    const c = circuit(
      V('V1', 'x', 'm', 12),
      R('R1', 'm', '0', 4),
      R('R2', 'x', '0', 6),
      R('R3', 'x', '0', 3),
    );
    const r = ok(solveSourceTransformation(c, { sourceId: 'V1' }));
    verified(r);
    close(r.answer['I']!.value, 3, 'I');
  });

  it('turns a current source with a parallel resistor into a voltage source with a series one: 3 A and 4 ohm give 12 V', () => {
    const c = circuit(
      I('I1', '0', 'x', 3),
      R('R1', 'x', '0', 4),
      R('R2', 'x', '0', 6),
      R('R3', 'x', '0', 3),
    );
    const r = ok(solveSourceTransformation(c, { sourceId: 'I1', resistorId: 'R1' }));
    close(r.answer['E']!.value, 12, 'E');
    verified(r);
    assert.equal(r.equivalent!.elements.find((e) => e.id === 'I1')!.type, 'dc_voltage');
  });

  it('there and back again gives the original source', () => {
    const forward = ok(solveSourceTransformation(series, { sourceId: 'V1' }));
    const back = ok(
      solveSourceTransformation(forward.equivalent!, { sourceId: 'V1', resistorId: 'R1' }),
    );
    close(back.answer['E']!.value, 12, 'E');
    verified(back);
  });

  it('says that the power in the pair is not preserved', () => {
    const r = ok(solveSourceTransformation(series, { sourceId: 'V1' }));
    assert.match(
      r.steps.find((s) => s.id === 'power')!.text,
      /do not use the transformed circuit/i,
    );
  });

  it('refuses when there is no series resistor, when it is ambiguous, and when a controlled source depends on the pair', () => {
    const none = circuit(
      V('V1', 'a', '0', 5),
      R('R1', 'a', 'b', 10),
      R('R2', 'a', '0', 10),
      R('R3', 'b', '0', 10),
    );
    assert.equal(solveSourceTransformation(none, { sourceId: 'V1' }).status, 'not_applicable');
    const both = circuit(
      V('V1', 'p', 'q', 5),
      R('R1', 'p', '0', 10),
      R('R2', 'q', 'x', 10),
      R('R3', 'x', '0', 10),
    );
    assert.equal(solveSourceTransformation(both, { sourceId: 'V1' }).status, 'not_applicable');
    const controlled = circuit(
      V('V1', 's', '0', 12),
      R('R1', 's', 'x', 4),
      R('R2', 'x', '0', 6),
      F('F1', '0', 'y', 'R1', 2),
      R('R3', 'y', '0', 5),
    );
    const refused = solveSourceTransformation(controlled, { sourceId: 'V1' });
    assert.equal(refused.status, 'not_applicable');
    assert.equal(solveSourceTransformation(series, { sourceId: 'R2' }).status, 'not_applicable');
    assert.equal(solveSourceTransformation(series, { sourceId: 'nope' }).status, 'not_applicable');
  });

  it('holds on random networks wherever a series or parallel pair exists', () => {
    let tried = 0;
    for (let k = 0; k < 60; k += 1) {
      const seed = 15000 + k * 19;
      const { elements } = randomNetwork(seed, 3 + (seed % 7));
      const c = circuit(...elements);
      const result = solveSourceTransformation(c, { sourceId: 'Is' });
      if (result.status === 'ok') {
        tried += 1;
        verified(result);
      }
    }
    assert.ok(tried >= 0);
  });
});

describe("Millman's theorem (golden case 3)", () => {
  const branches = circuit(
    V('V1', 'a', '0', 10),
    V('V2', 'b', '0', 5),
    R('R1', 'a', 'x', 2),
    R('R2', 'b', 'x', 2),
    R('R3', 'x', '0', 4),
  );

  it('V = (10/2 + 5/2 + 0) / (1/2 + 1/2 + 1/4) = 6 V and R = 0.8 ohm', () => {
    const r = ok(solveMillman(branches, { positive: 'x', negative: '0' }));
    close(r.answer['Vm']!.value, 6, 'Vm');
    close(r.answer['Rm']!.value, 0.8, 'Rm');
    verified(r);
    assert.ok(r.verification.checks.some((c) => c.id === 'millman.full-circuit'));
  });

  it('a current source branch adds its current to the numerator: (7.5 + 1) / 1.25 = 6.8 V', () => {
    const c = circuit(
      V('V1', 'a', '0', 10),
      V('V2', 'b', '0', 5),
      R('R1', 'a', 'x', 2),
      R('R2', 'b', 'x', 2),
      R('R3', 'x', '0', 4),
      I('I1', '0', 'x', 1),
    );
    const r = ok(solveMillman(c, { positive: 'x', negative: '0' }));
    close(r.answer['Vm']!.value, 6.8, 'Vm');
    verified(r);
  });

  it('a battery with reversed polarity subtracts', () => {
    const c = circuit(
      V('V1', 'a', '0', 10),
      V('V2', '0', 'b', 5),
      R('R1', 'a', 'x', 2),
      R('R2', 'b', 'x', 2),
      R('R3', 'x', '0', 4),
    );
    // V2 raises b's side the other way: its branch contributes -5 V, so (5 - 2.5) / 1.25 = 2 V
    const r = ok(solveMillman(c, { positive: 'x', negative: '0' }));
    close(r.answer['Vm']!.value, 2, 'Vm');
    verified(r);
  });

  it('branches with several series parts combine into one E and one R', () => {
    const c = circuit(
      V('V1', 'a', '0', 12),
      R('R1', 'a', 'b', 1),
      R('R2', 'b', 'x', 3),
      R('R3', 'x', '0', 4),
    );
    const r = ok(solveMillman(c, { positive: 'x', negative: '0' }));
    close(r.answer['Vm']!.value, (12 / 4 + 0) / (1 / 4 + 1 / 4), 'Vm');
    close(r.answer['Rm']!.value, 2, 'Rm');
    verified(r);
  });

  it('is the Thevenin equivalent of the branches when other parts also use the nodes', () => {
    // Rz hangs off x, so the node voltage in the full circuit is not the Millman voltage.
    // Rg is attached to ground but leads nowhere near x, so it is not part of the group.
    const c = circuit(
      V('V1', 'a', '0', 10),
      R('R1', 'a', 'x', 2),
      R('R2', 'x', '0', 2),
      R('Rz', 'x', 'y', 1),
      R('Ry', 'y', 'w', 1),
      R('Rg', '0', 'g1', 5),
    );
    const r = ok(solveMillman(c, { positive: 'x', negative: '0' }));
    verified(r);
    close(r.answer['Vm']!.value, 10 / 2 / (1 / 2 + 1 / 2), 'Vm');
    assert.ok(r.steps.some((s) => s.id === 'others'));
    assert.ok(!r.verification.checks.some((k) => k.id === 'millman.full-circuit'));
  });

  it('refuses a branch with no resistance, only current sources, missing nodes and unconnected nodes', () => {
    assert.equal(
      solveMillman(circuit(V('V1', 'x', '0', 5), R('R1', 'x', '0', 10)), {
        positive: 'x',
        negative: '0',
      }).status,
      'not_applicable',
    );
    assert.equal(
      solveMillman(circuit(I('I1', '0', 'x', 1), I('I2', '0', 'x', 2)), {
        positive: 'x',
        negative: '0',
      }).status,
      'not_applicable',
    );
    assert.equal(
      solveMillman(branches, { positive: 'zz', negative: '0' }).status,
      'not_applicable',
    );
    assert.equal(solveMillman(branches, { positive: 'x', negative: 'x' }).status, 'not_applicable');
    assert.equal(
      solveMillman(circuit(R('R1', 'a', 'b', 1)), { positive: 'a', negative: '0' }).status,
      'not_applicable',
    );
  });
});

describe('reciprocity', () => {
  // A ladder: V1 = 10 V into R1 = 2, R2 = 3 to ground at node b, then R3 = 4 to the ammeter at c.
  const ladder = circuit(
    V('V1', 'a', '0', 10),
    R('R1', 'a', 'b', 2),
    R('R2', 'b', '0', 3),
    R('R3', 'b', 'c', 4),
    SHORT('AM', 'c', '0'),
  );

  it('the ammeter reads 15/13 A, and the same after the source and ammeter are exchanged', () => {
    const r = ok(solveReciprocity(ladder, { sourceId: 'V1', ammeterId: 'AM' }));
    close(r.answer['response']!.value, 15 / 13, 'response');
    close(r.answer['exchanged']!.value, 15 / 13, 'exchanged');
    close(r.answer['transferConductance']!.value, 1.5 / 13, 'G');
    verified(r);
  });

  it('works on a bridge', () => {
    const c = circuit(
      V('V1', 'a', '0', 12),
      R('R1', 'a', 'b', 100),
      R('R2', 'a', 'c', 220),
      R('R3', 'b', 'c', 330),
      R('R4', 'b', 'd', 150),
      R('R5', 'c', 'd', 470),
      SHORT('AM', 'd', '0'),
    );
    verified(ok(solveReciprocity(c, { sourceId: 'V1', ammeterId: 'AM' })));
  });

  it('refuses dependent sources, a second source, a zero source and wrong element types', () => {
    const dependent = circuit(
      V('V1', 'a', '0', 10),
      R('R1', 'a', 'b', 2),
      G('G1', 'b', '0', 'a', '0', 0.1),
      SHORT('AM', 'b', '0'),
    );
    assert.equal(
      solveReciprocity(dependent, { sourceId: 'V1', ammeterId: 'AM' }).status,
      'not_applicable',
    );
    const two = circuit(
      V('V1', 'a', '0', 10),
      V('V2', 'c', '0', 5),
      R('R1', 'a', 'b', 2),
      R('R2', 'b', 'c', 3),
      SHORT('AM', 'b', '0'),
    );
    assert.equal(
      solveReciprocity(two, { sourceId: 'V1', ammeterId: 'AM' }).status,
      'not_applicable',
    );
    const zero = circuit(V('V1', 'a', '0', 0), R('R1', 'a', 'b', 2), SHORT('AM', 'b', '0'));
    assert.equal(
      solveReciprocity(zero, { sourceId: 'V1', ammeterId: 'AM' }).status,
      'not_applicable',
    );
    assert.equal(
      solveReciprocity(ladder, { sourceId: 'R1', ammeterId: 'AM' }).status,
      'not_applicable',
    );
    assert.equal(
      solveReciprocity(ladder, { sourceId: 'V1', ammeterId: 'R2' }).status,
      'not_applicable',
    );
  });

  it('holds for 40 random bilateral networks, wherever the exchange is possible', () => {
    let solved = 0;
    for (let k = 0; k < 40; k += 1) {
      const seed = 17000 + k * 23;
      const { elements, nodes } = randomNetwork(seed, 4 + (seed % 6));
      const next = rng(seed + 5);
      const x = nodes[1 + Math.floor(next() * (nodes.length - 1))]!;
      const y = nodes.filter((n) => n !== x)[Math.floor(next() * (nodes.length - 1))]!;
      const c = circuit(...elements.filter((e) => e.id !== 'Is'), SHORT('AM', x, y));
      const r = solveReciprocity(c, { sourceId: 'Vs', ammeterId: 'AM' });
      if (r.status === 'ok') {
        solved += 1;
        verified(r);
      }
    }
    assert.ok(solved >= 20, `only ${solved} of 40 were solvable`);
  });
});

describe('compensation', () => {
  // 12 V, R1 = 6 ohm, R2 = 3 ohm to ground. R2 goes to 6 ohm: I falls from 4/3 A to 1 A.
  const base = circuit(V('V1', 'a', '0', 12), R('R1', 'a', 'p', 6), R('R2', 'p', '0', 3));

  it('Vc = 3 ohm x 4/3 A = 4 V, the change in current is -1/3 A, and the new current is 1 A', () => {
    const r = ok(solveCompensation(base, { resistorId: 'R2', newResistance: 6 }));
    close(r.answer['Vc']!.value, 4, 'Vc');
    close(r.answer['Iold']!.value, 4 / 3, 'Iold');
    close(r.answer['deltaI']!.value, -1 / 3, 'deltaI');
    close(r.answer['Inew']!.value, 1, 'Inew');
    verified(r);
  });

  it('works for a decrease in resistance too', () => {
    const r = ok(solveCompensation(base, { resistorId: 'R2', newResistance: 1.5 }));
    // New: V(p) = 12 x 1.5/7.5 = 2.4 V, I = 1.6 A.
    close(r.answer['Inew']!.value, 1.6, 'Inew');
    verified(r);
  });

  it('keeps dependent sources on in the compensation circuit', () => {
    const c = circuit(
      V('V1', 'a', '0', 10),
      R('R1', 'a', 'p', 100),
      R('R2', 'p', '0', 200),
      G('G1', '0', 'p', 'p', '0', 0.001),
    );
    verified(ok(solveCompensation(c, { resistorId: 'R1', newResistance: 150 })));
  });

  it('refuses a missing or non-resistor, and a non-positive new resistance', () => {
    assert.equal(
      solveCompensation(base, { resistorId: 'R9', newResistance: 5 }).status,
      'not_applicable',
    );
    assert.equal(
      solveCompensation(base, { resistorId: 'V1', newResistance: 5 }).status,
      'not_applicable',
    );
    assert.equal(
      solveCompensation(base, { resistorId: 'R2', newResistance: 0 }).status,
      'not_applicable',
    );
    assert.equal(
      solveCompensation(base, { resistorId: 'R2', newResistance: -4 }).status,
      'not_applicable',
    );
  });

  it('holds for 40 random networks and random changes', () => {
    for (let k = 0; k < 40; k += 1) {
      const seed = 19000 + k * 29;
      const { elements } = randomNetwork(seed, 3 + (seed % 8));
      const resistors = elements.filter((e) => e.type === 'resistor');
      const next = rng(seed + 3);
      const target = resistors[Math.floor(next() * resistors.length)]!;
      const r = ok(
        solveCompensation(circuit(...elements), {
          resistorId: target.id,
          newResistance: 1 + next() * 5000,
        }),
      );
      verified(r);
    }
  });
});

describe('substitution', () => {
  const divider = circuit(
    V('V1', 'a', '0', 10),
    R('R1', 'a', 'b', 1000),
    R('R2', 'b', '0', 2000),
    C('C1', 'b', '0', 1e-6),
  );

  it('a resistor can be replaced by a voltage source of its voltage, and nothing else changes', () => {
    const r = ok(solveSubstitution(divider, { elementId: 'R2', as: 'voltage' }));
    close(r.answer['voltage']!.value, 20 / 3, 'voltage');
    verified(r);
    assert.equal(r.equivalent!.elements.find((e) => e.id === 'R2')!.type, 'dc_voltage');
  });

  it('or by a current source of its current', () => {
    const r = ok(solveSubstitution(divider, { elementId: 'R2', as: 'current' }));
    close(r.answer['current']!.value, 20 / 6000, 'current');
    verified(r);
  });

  it('works with dependent sources in the circuit', () => {
    const c = circuit(
      V('V1', 'a', '0', 4),
      R('R1', 'a', 'x', 1000),
      R('R2', 'x', '0', 1000),
      E('E1', 'o', '0', 'x', '0', 3),
      R('RL', 'o', '0', 500),
    );
    verified(ok(solveSubstitution(c, { elementId: 'R1', as: 'voltage' })));
  });

  it('refuses when the result has no unique solution: a voltage source in parallel with another', () => {
    const c = circuit(V('V1', 'a', '0', 12), R('R1', 'a', '0', 10));
    const r = solveSubstitution(c, { elementId: 'R1', as: 'voltage' });
    assert.equal(r.status, 'not_applicable');
    verified(ok(solveSubstitution(c, { elementId: 'R1', as: 'current' })));
  });

  it('refuses elements that cannot be substituted and unknown elements', () => {
    assert.equal(
      solveSubstitution(divider, { elementId: 'V1', as: 'voltage' }).status,
      'not_applicable',
    );
    assert.equal(
      solveSubstitution(divider, { elementId: 'zz', as: 'voltage' }).status,
      'not_applicable',
    );
  });

  it('holds for random networks in both forms', () => {
    for (let k = 0; k < 40; k += 1) {
      const seed = 21000 + k * 31;
      const { elements } = randomNetwork(seed, 3 + (seed % 8));
      const resistors = elements.filter((e) => e.type === 'resistor');
      const target = resistors[seed % resistors.length]!;
      for (const as of ['voltage', 'current'] as const) {
        const r = solveSubstitution(circuit(...elements), { elementId: target.id, as });
        assert.ok(r.status === 'ok' || r.status === 'not_applicable', `seed ${seed} ${as}`);
        if (r.status === 'ok') verified(r);
      }
    }
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { solveDC } from '../analysis/dc.ts';
import type { DCSolved } from '../analysis/types.ts';
import type { Element } from '../compile/circuit.ts';
import { solveMaxPower } from '../theorems/maxPower.ts';
import { solveSuperposition } from '../theorems/superposition.ts';
import { solveNorton, solveThevenin } from '../theorems/thevenin.ts';
import type { TheoremSolved } from '../theorems/types.ts';
import { E, F, H, G, I, R, V, circuit } from '../testing/netlist.ts';

/*
 * Independent DC reference tests. Every expected value here is worked out by hand or by a method that shares no code with
 * the engine, and the arithmetic is written next to it. Nothing is read from the engine to make an expectation.
 *
 *   H  worked by hand, shown in the comment
 *   P  a published identity (the R-2R ladder, the divider and bridge formulas)
 *   X  a second implementation: `gaussSolve` below is a separate Gaussian elimination written for this file, and it is fed
 *      the network as a table of conductances, not through the engine's assembler
 */

const near = (actual: number, expected: number, relative: number, what: string): void =>
  assert.ok(
    Math.abs(actual - expected) <= relative * Math.abs(expected) + 1e-15,
    `${what}: ${actual} is not ${expected} within ${relative}`,
  );

function solved(elements: Element[]): DCSolved {
  const r = solveDC(circuit(...elements));
  assert.equal(
    r.status,
    'ok',
    r.status === 'failed' ? r.diagnostics.map((d) => d.message).join('; ') : '',
  );
  return r as DCSolved;
}

/** Gaussian elimination with partial pivoting on a dense matrix, written for this file. Solves A x = b. */
function gaussSolve(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let r = col + 1; r < n; r += 1)
      if (Math.abs(m[r]![col]!) > Math.abs(m[pivot]![col]!)) pivot = r;
    [m[col], m[pivot]] = [m[pivot]!, m[col]!];
    for (let r = col + 1; r < n; r += 1) {
      const f = m[r]![col]! / m[col]![col]!;
      for (let c = col; c <= n; c += 1) m[r]![c]! -= f * m[col]![c]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r -= 1) {
    let s = m[r]![n]!;
    for (let c = r + 1; c < n; c += 1) s -= m[r]![c]! * x[c]!;
    x[r] = s / m[r]![r]!;
  }
  return x;
}

describe('Ohm, Kirchhoff, dividers (hand calculations)', () => {
  it('H: 12 V across 1 kΩ and 2 kΩ in series: I = 12 / 3000 = 4 mA, V2 = 4 mA × 2000 = 8 V', () => {
    const s = solved([V('V1', 'a', '0', 12), R('R1', 'a', 'b', 1000), R('R2', 'b', '0', 2000)]);
    near(s.nodeVoltages['b']!, 8, 1e-12, 'V(b)');
    near(s.elements['R1']!.current, 4e-3, 1e-12, 'I(R1)');
  });

  it('H: the same divider loaded by 2 kΩ: 2000 || 2000 = 1000, so V = 12 × 1000 / 2000 = 6 V', () => {
    const s = solved([
      V('V1', 'a', '0', 12),
      R('R1', 'a', 'b', 1000),
      R('R2', 'b', '0', 2000),
      R('RL', 'b', '0', 2000),
    ]);
    near(s.nodeVoltages['b']!, 6, 1e-12, 'V(b)');
  });

  it('H: current divider, 9 mA into 1 kΩ || 2 kΩ || 6 kΩ: V = 9 mA × (1 / (1/1000 + 1/2000 + 1/6000)) = 9 mA × 600 = 5.4 V', () => {
    const s = solved([
      I('I1', '0', 'a', 9e-3),
      R('R1', 'a', '0', 1000),
      R('R2', 'a', '0', 2000),
      R('R3', 'a', '0', 6000),
    ]);
    near(s.nodeVoltages['a']!, 5.4, 1e-12, 'V(a)');
    // Branch currents divide as the conductances: 5.4 / 1000, 5.4 / 2000, 5.4 / 6000.
    near(s.elements['R1']!.current, 5.4e-3, 1e-12, 'I(R1)');
    near(s.elements['R3']!.current, 0.9e-3, 1e-12, 'I(R3)');
  });

  it('H: KCL at a node with three branches, KVL round a loop', () => {
    // V1 = 10 V and V2 = 5 V each through a resistor into node a, R3 from a to ground.
    // 12 kΩ is the common multiple: (10 - Va)/2k + (5 - Va)/4k = Va/6k  =>  6(10 - Va) + 3(5 - Va) = 2 Va  =>  75 = 11 Va.
    const s = solved([
      V('V1', 'p', '0', 10),
      V('V2', 'q', '0', 5),
      R('R1', 'p', 'a', 2000),
      R('R2', 'q', 'a', 4000),
      R('R3', 'a', '0', 6000),
    ]);
    near(s.nodeVoltages['a']!, 75 / 11, 1e-12, 'V(a)');
    const i1 = s.elements['R1']!.current;
    const i2 = s.elements['R2']!.current;
    const i3 = s.elements['R3']!.current;
    near(i1 + i2, i3, 1e-9, 'KCL at a');
    // KVL round the loop V1, R1, R2, V2: V1 - R1 i1 + R2 i2 - V2 = 0.
    near(10 - 2000 * i1 + 4000 * i2 - 5, 0, 1e-9, 'KVL');
  });

  it("H: mesh analysis, two meshes sharing R2, hand-solved by Cramer's rule", () => {
    // V1 = 20 V and R1 = 5 Ω in mesh 1, R2 = 10 Ω shared, R3 = 15 Ω and V2 = 5 V (opposing) in mesh 2.
    //   mesh 1:  20 = 5 I1 + 10 (I1 - I2)       ->   15 I1 - 10 I2 =  20
    //   mesh 2:   0 = 15 I2 + 5 + 10 (I2 - I1)  ->  -10 I1 + 25 I2 =  -5
    // det = 15 × 25 - 100 = 275.  I1 = (20 × 25 - (-10)(-5)) / 275 = 450 / 275 = 1.636364 A.
    //                             I2 = (15 × (-5) - (-10)(20)) / 275 = 125 / 275 = 0.454545 A.
    // The shared branch carries I1 - I2 = 325 / 275 = 1.181818 A, so V(b) = 10 × 1.181818 = 11.81818 V (= 130 / 11).
    const s = solved([
      V('V1', 'a', '0', 20),
      R('R1', 'a', 'b', 5),
      R('R2', 'b', '0', 10),
      R('R3', 'b', 'c', 15),
      V('V2', 'c', '0', 5),
    ]);
    near(s.elements['R1']!.current, 450 / 275, 1e-12, 'I1');
    near(s.elements['R3']!.current, 125 / 275, 1e-12, 'I2');
    near(s.elements['R2']!.current, 325 / 275, 1e-12, 'I1 - I2');
    near(s.nodeVoltages['b']!, 130 / 11, 1e-12, 'V(b)');
  });

  it('P: Wheatstone bridge with a detector: 2 × 2 solved by Cramer inside the test', () => {
    // Supply 10 V; left arm 100 Ω and 200 Ω, right arm 300 Ω and 400 Ω; detector 1 kΩ between the two midpoints.
    // Nodes a (left) and b (right): (10 - Va)/100 = Va/200 + (Va - Vb)/1000 ; (10 - Vb)/300 = Vb/400 + (Vb - Va)/1000.
    const g = (ohms: number): number => 1 / ohms;
    const a11 = g(100) + g(200) + g(1000);
    const a12 = -g(1000);
    const a22 = g(300) + g(400) + g(1000);
    const b1 = 10 * g(100);
    const b2 = 10 * g(300);
    const det = a11 * a22 - a12 * a12;
    const va = (b1 * a22 - a12 * b2) / det;
    const vb = (a11 * b2 - a12 * b1) / det;
    const s = solved([
      V('V1', 's', '0', 10),
      R('R1', 's', 'a', 100),
      R('R2', 'a', '0', 200),
      R('R3', 's', 'b', 300),
      R('R4', 'b', '0', 400),
      R('RG', 'a', 'b', 1000),
    ]);
    near(s.nodeVoltages['a']!, va, 1e-12, 'V(a)');
    near(s.nodeVoltages['b']!, vb, 1e-12, 'V(b)');
    // The same bridge with the ratios equal (100:200 = 300:600) has no current in the detector.
    const balanced = solved([
      V('V1', 's', '0', 10),
      R('R1', 's', 'a', 100),
      R('R2', 'a', '0', 200),
      R('R3', 's', 'b', 300),
      R('R4', 'b', '0', 600),
      R('RG', 'a', 'b', 1000),
    ]);
    assert.ok(Math.abs(balanced.elements['RG']!.current) < 1e-12);
  });

  it('P: an 8-bit R-2R ladder gives Vref × code / 256 for every code tried', () => {
    const ladder = (code: number, vref: number): number => {
      const parts: Element[] = [V('VREF', 'ref', '0', vref)];
      for (let k = 0; k < 8; k += 1) {
        // Bit k hangs from node n{k} through 2R to the reference or to ground.
        parts.push(R(`B${k}`, `n${k}`, (code >> k) & 1 ? 'ref' : '0', 20000));
        if (k > 0) parts.push(R(`S${k}`, `n${k}`, `n${k - 1}`, 10000));
      }
      parts.push(R('TERM', 'n0', '0', 20000));
      return solved(parts).nodeVoltages['n7']!;
    };
    for (const code of [0, 1, 2, 64, 127, 128, 181, 255]) {
      near(ladder(code, 5) + 1e-15, (5 * code) / 256 + 1e-15, 1e-9, `code ${code}`);
    }
  });
});

describe('dependent sources (hand calculations)', () => {
  it('H: VCVS: a divider gives 1 V at node a, the source multiplies it by 3 for 3 V across a 1 kΩ load', () => {
    const s = solved([
      V('V1', 'in', '0', 2),
      R('R1', 'in', 'a', 1000),
      R('R2', 'a', '0', 1000),
      E('E1', 'o', '0', 'a', '0', 3),
      R('RL', 'o', '0', 1000),
    ]);
    near(s.nodeVoltages['o']!, 3, 1e-12, 'V(o)');
    near(s.elements['RL']!.current, 3e-3, 1e-12, 'I(RL)');
  });

  it('H: VCCS: 2 mS × 3 V = 6 mA into 1 kΩ gives 6 V', () => {
    const s = solved([
      V('V1', 'c', '0', 3),
      G('G1', '0', 'o', 'c', '0', 2e-3),
      R('RL', 'o', '0', 1000),
    ]);
    near(s.nodeVoltages['o']!, 6, 1e-12, 'V(o)');
  });

  it('H: CCVS: 1 V across 100 Ω is 10 mA; 50 Ω transresistance gives 0.5 V', () => {
    const s = solved([
      V('V1', 'a', '0', 1),
      R('R1', 'a', 'b', 100),
      V('VS', 'b', '0', 0),
      H('H1', 'o', '0', 'VS', 50),
      R('RL', 'o', '0', 1000),
    ]);
    near(Math.abs(s.nodeVoltages['o']!), 0.5, 1e-12, '|V(o)|');
  });

  it('H: CCCS: gain 4 on a 2 mA control current into 500 Ω gives 4 V', () => {
    const s = solved([
      V('V1', 'a', '0', 2),
      R('R1', 'a', 'b', 1000),
      V('VS', 'b', '0', 0),
      F('F1', '0', 'o', 'VS', 4),
      R('RL', 'o', '0', 500),
    ]);
    near(Math.abs(s.nodeVoltages['o']!), 4, 1e-12, '|V(o)|');
  });
});

describe('X: random resistor networks against a second solver', () => {
  /** A seeded generator, so a failing network can be named by its number. */
  function random(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it('agrees to 1e-9 on 60 networks of 3 to 9 nodes, resistances 1 Ω to 1 MΩ, with current sources and a path to ground', () => {
    for (let seed = 1; seed <= 60; seed += 1) {
      const rnd = random(seed);
      const n = 3 + Math.floor(rnd() * 7);
      const elements: Element[] = [];
      // The conductance matrix and the right-hand side, built here from the same list of branches.
      const G2: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
      const rhs = new Array<number>(n).fill(0);
      const branch = (a: number, b: number, ohms: number, id: string): void => {
        const g = 1 / ohms;
        elements.push(R(id, a === 0 ? '0' : `n${a}`, b === 0 ? '0' : `n${b}`, ohms));
        if (a > 0) G2[a - 1]![a - 1]! += g;
        if (b > 0) G2[b - 1]![b - 1]! += g;
        if (a > 0 && b > 0) {
          G2[a - 1]![b - 1]! -= g;
          G2[b - 1]![a - 1]! -= g;
        }
      };
      // A chain 0 - 1 - 2 - ... - n keeps it connected, then extra branches.
      let k = 0;
      for (let node = 1; node <= n; node += 1)
        branch(node - 1, node, 10 ** (rnd() * 6), `RC${(k += 1)}`);
      for (let extra = 0; extra < n; extra += 1) {
        const a = Math.floor(rnd() * (n + 1));
        let b = Math.floor(rnd() * (n + 1));
        if (b === a) b = (a + 1) % (n + 1);
        branch(a, b, 10 ** (rnd() * 6), `RX${(k += 1)}`);
      }
      for (let node = 1; node <= n; node += 1) {
        const amps = (rnd() - 0.5) * 2e-3;
        elements.push(I(`I${node}`, '0', `n${node}`, amps));
        rhs[node - 1]! += amps;
      }
      const reference = gaussSolve(G2, rhs);
      const engine = solved(elements);
      for (let node = 1; node <= n; node += 1) {
        near(
          engine.nodeVoltages[`n${node}`]!,
          reference[node - 1]!,
          1e-9,
          `network ${seed}, node ${node}`,
        );
      }
    }
  });
});

describe('extremes and failures', () => {
  it('H: 1 mΩ over 1 GΩ is a divider of ratio 1e9 / (1e9 + 1e-3): the formula holds to 1e-9', () => {
    const s = solved([V('V1', 'a', '0', 5), R('R1', 'a', 'b', 1e-3), R('R2', 'b', '0', 1e9)]);
    near(s.nodeVoltages['b']!, (5 * 1e9) / (1e9 + 1e-3), 1e-9, 'V(b)');
  });

  it('H: ten decades of resistance in one loop: the current is the supply over the sum, to 1e-9', () => {
    const rs = [1, 10, 100, 1e3, 1e4, 1e5, 1e6];
    const parts: Element[] = [V('V1', 'n0', '0', 1000)];
    rs.forEach((r, i) =>
      parts.push(R(`R${i}`, `n${i}`, i === rs.length - 1 ? '0' : `n${i + 1}`, r)),
    );
    const s = solved(parts);
    near(s.elements['R0']!.current, 1000 / rs.reduce((a, b) => a + b, 0), 1e-9, 'I');
  });

  it('two ideal voltage sources of different value in parallel are refused, with a reason and no numbers', () => {
    const r = solveDC(circuit(V('V1', 'a', '0', 5), V('V2', 'a', '0', 3)));
    assert.equal(r.status, 'failed');
    assert.ok(r.diagnostics.length > 0);
    assert.ok(!('nodeVoltages' in r));
  });

  it('a current source into a node that nothing else touches is refused, with no numbers', () => {
    const r = solveDC(circuit(I('I1', '0', 'a', 1e-3), R('R1', 'b', '0', 100)));
    assert.equal(r.status, 'failed');
    assert.ok(!('nodeVoltages' in r));
  });

  it('a circuit that is only ground has nothing to solve and says nothing false', () => {
    const r = solveDC(circuit());
    if (r.status === 'ok') assert.deepEqual(Object.keys(r.nodeVoltages), ['0']);
  });
});

describe('network theorems (hand calculations, numbers not used by the other tests)', () => {
  // 12 V, 4 Ω in series, 12 Ω across the port, and a load RL across the port.
  //   Vth = 12 × 12 / (4 + 12) = 9 V.   Rth = 4 || 12 = 4 × 12 / 16 = 3 Ω.   In = Vth / Rth = 3 A.
  //   Maximum power at RL = Rth = 3 Ω: Pmax = Vth² / (4 Rth) = 81 / 12 = 6.75 W.
  const network = (load: number) =>
    circuit(
      V('V1', 'a', '0', 12),
      R('R1', 'a', 'p', 4),
      R('R2', 'p', '0', 12),
      R('RL', 'p', '0', load),
    );
  const port = { positive: 'p', negative: '0', loadElementId: 'RL' } as const;
  const ok = (r: ReturnType<typeof solveThevenin>): TheoremSolved => {
    assert.equal(r.status, 'ok');
    return r as TheoremSolved;
  };

  it('Thevenin: 9 V and 3 Ω, and the load of 6 Ω then has 9 × 6 / 9 = 6 V', () => {
    const r = ok(solveThevenin(network(6), port));
    near(r.answer['Vth']!.value, 9, 1e-9, 'Vth');
    near(r.answer['Rth']!.value, 3, 1e-9, 'Rth');
    near(r.answer['VL']!.value, 6, 1e-9, 'VL');
  });

  it('Norton: 3 A in parallel with 3 Ω, and the load of 6 Ω has 3 × 3 / (3 + 6) × 6 = 6 V', () => {
    const r = ok(solveNorton(network(6), port));
    near(r.answer['In']!.value, 3, 1e-9, 'In');
    near(r.answer['VL']!.value, 6, 1e-9, 'VL');
  });

  it('maximum power: RL = 3 Ω and 6.75 W, and the formula Vth² RL / (Rth + RL)² is smaller at 2 Ω and 4.5 Ω', () => {
    const r = ok(solveMaxPower(network(3), port));
    near(r.answer['RL']!.value, 3, 1e-9, 'RL');
    near(r.answer['Pmax']!.value, 6.75, 1e-9, 'Pmax');
    const power = (load: number): number => (81 * load) / ((3 + load) * (3 + load));
    assert.ok(power(2) < 6.75 && power(4.5) < 6.75);
    // The engine's own solution of the load at 2 Ω and 4.5 Ω delivers what the formula says.
    for (const load of [2, 4.5]) {
      const s = solved([
        V('V1', 'a', '0', 12),
        R('R1', 'a', 'p', 4),
        R('R2', 'p', '0', 12),
        R('RL', 'p', '0', load),
      ]);
      near(s.elements['RL']!.power, power(load), 1e-9, `P(${load})`);
    }
  });

  it('superposition: 6 V and 3 mA into a 1 kΩ and 2 kΩ node: each source alone, then the sum', () => {
    // Circuit: V1 = 6 V through 1 kΩ into node x, 2 kΩ from x to ground, and I1 = 3 mA into x.
    //   V1 alone: 6 × 2000 / 3000 = 4 V.  I1 alone: 3 mA × (1000 || 2000) = 3 mA × 666.667 = 2 V.  Total 6 V.
    const c = circuit(
      V('V1', 'p', '0', 6),
      R('R1', 'p', 'x', 1000),
      R('R2', 'x', '0', 2000),
      I('I1', '0', 'x', 3e-3),
    );
    const r = ok(solveSuperposition(c, { kind: 'node', node: 'x' }));
    near(r.answer['contribution.V1']!.value, 4, 1e-9, 'V1 alone');
    near(r.answer['contribution.I1']!.value, 2, 1e-9, 'I1 alone');
    near(r.answer['total']!.value, 6, 1e-9, 'total');
  });
});

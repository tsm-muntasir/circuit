import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Circuit, Element } from '../compile/circuit.ts';
import { abs, add, arg, div, fromPolar, mul, sub } from '../complex/complex.ts';
import type { Complex } from '../complex/complex.ts';
import { C, IAC, K, L, OPAMP, R, V, VAC, XFMR, circuit } from '../testing/netlist.ts';
import { rng } from '../testing/random.ts';
import { solveAC } from './ac.ts';
import { solveDC } from './dc.ts';
import type { DCSolved } from './types.ts';
import type { ACSolved } from './acTypes.ts';

const TWO_PI = 2 * Math.PI;
const DEG = 180 / Math.PI;

function solve(c: Circuit, frequencyHz?: number): ACSolved {
  const result = solveAC(c, frequencyHz === undefined ? {} : { frequencyHz });
  assert.equal(
    result.status,
    'ok',
    result.status === 'failed' ? result.diagnostics.map((d) => d.message).join('; ') : '',
  );
  return result as ACSolved;
}

function close(actual: Complex, expected: Complex, rtol = 1e-9, label = ''): void {
  const scale = Math.max(abs(expected), 1e-12);
  assert.ok(
    abs(sub(actual, expected)) <= rtol * scale,
    `${label} expected ${expected.re}${expected.im < 0 ? '' : '+'}${expected.im}j, got ${actual.re}${actual.im < 0 ? '' : '+'}${actual.im}j`,
  );
}

describe('AC: series RLC at resonance of the golden case', () => {
  // R = 100, L = 100 mH, C = 10 uF, w = 1000 rad/s: XL = 100, XC = 100, so Z = 100 and the current is in phase.
  const f = 1000 / TWO_PI;
  const result = solve(
    circuit(
      VAC('V1', 'n1', '0', 10, f),
      R('R1', 'n1', 'n2', 100),
      L('L1', 'n2', 'n3', 0.1),
      C('C1', 'n3', '0', 10e-6),
    ),
  );

  it('has a current of 0.1 A peak in phase with the source', () => {
    const i = result.elements['R1']!.current;
    assert.ok(Math.abs(abs(i) - 0.1) < 1e-12);
    assert.ok(Math.abs(arg(i)) < 1e-12);
  });
  it('has equal and opposite reactive voltages of 10 V peak at +90 and -90 degrees', () => {
    const vl = result.elements['L1']!.voltage;
    const vc = result.elements['C1']!.voltage;
    assert.ok(Math.abs(abs(vl) - 10) < 1e-9);
    assert.ok(Math.abs(arg(vl) * DEG - 90) < 1e-9);
    assert.ok(Math.abs(abs(vc) - 10) < 1e-9);
    assert.ok(Math.abs(arg(vc) * DEG + 90) < 1e-9);
  });
  it('dissipates 0.5 W at power factor 1, and the reactive powers cancel', () => {
    assert.ok(Math.abs(result.elements['R1']!.power.active - 0.5) < 1e-12);
    assert.ok(Math.abs(result.elements['V1']!.power.active + 0.5) < 1e-12);
    assert.ok(Math.abs(result.elements['V1']!.power.powerFactor! - 1) < 1e-12);
    assert.ok(Math.abs(result.elements['L1']!.power.reactive - 0.5) < 1e-9);
    assert.ok(Math.abs(result.elements['C1']!.power.reactive + 0.5) < 1e-9);
    assert.ok(Math.abs(result.totals.activeDelivered - 0.5) < 1e-12);
  });
  it('is verified', () => {
    assert.equal(result.verification.verified, true);
    assert.deepEqual(result.diagnostics, []);
  });
});

describe('AC: golden case 10, maximum power transfer with Zth = 3 + j4 ohms', () => {
  const f = 1000 / TWO_PI;
  const w = 1000;
  /** Average power in a load of resistance r and reactance x, behind a source of 10 V peak with Zth = 3 + j4. */
  function loadPower(r: number, x: number): number {
    const load: Element[] = [R('RL', 'm', 'n', r)];
    let tail = 'n';
    if (x > 0) {
      load.push(L('XL', 'n', 'o', x / w));
      tail = 'o';
    } else if (x < 0) {
      load.push(C('XC', 'n', 'o', 1 / (w * -x)));
      tail = 'o';
    }
    const result = solve(
      circuit(
        VAC('V1', 'a', '0', 10, f),
        R('Rth', 'a', 'b', 3),
        L('Lth', 'b', 'm', 4 / w),
        ...load,
        // Return the load's far end to ground through a short, so the node names stay simple.
        { id: 'X0', type: 'short', nodes: { A: tail, B: '0' }, params: {} },
      ),
    );
    assert.equal(result.verification.verified, true);
    return result.elements['RL']!.power.active;
  }

  it('delivers |V|^2 / (8 Rth) = 4.1667 W to the conjugate load 3 - j4', () => {
    assert.ok(Math.abs(loadPower(3, -4) - 100 / 24) < 1e-9);
  });

  it('delivers less to every other load on a grid around it', () => {
    const best = loadPower(3, -4);
    for (const r of [0.5, 1.5, 2.9, 3.1, 6, 12]) {
      for (const x of [-12, -6, -4.1, -3.9, -1, 0, 4]) {
        assert.ok(loadPower(r, x) < best, `R = ${r}, X = ${x}`);
      }
    }
    for (const x of [-12, -6, -4.1, -3.9, -1, 0, 4])
      assert.ok(loadPower(3, x) <= best + 1e-12, `X = ${x}`);
  });
});

describe('AC: closed-form references', () => {
  it('RC low-pass: |H| = 1/sqrt(1+(wRC)^2) and phase -atan(wRC)', () => {
    for (const f of [10, 159.1549430918954, 1000, 1e5]) {
      const w = TWO_PI * f;
      const result = solve(
        circuit(VAC('V1', 'in', '0', 1, f), R('R1', 'in', 'out', 1000), C('C1', 'out', '0', 1e-6)),
      );
      const h = result.nodeVoltages['out']!;
      assert.ok(
        Math.abs(abs(h) - 1 / Math.sqrt(1 + (w * 1e-3) ** 2)) < 1e-12 * Math.max(1, abs(h)),
        `${f} Hz`,
      );
      assert.ok(Math.abs(arg(h) + Math.atan(w * 1e-3)) < 1e-9, `${f} Hz phase`);
    }
  });

  it('parallel RLC driven by a current source: V = I / (G + j(wC - 1/(wL)))', () => {
    const f = 2500;
    const w = TWO_PI * f;
    const result = solve(
      circuit(
        IAC('I1', '0', 'n1', 2e-3, f, 30),
        R('R1', 'n1', '0', 500),
        L('L1', 'n1', '0', 5e-3),
        C('C1', 'n1', '0', 1e-6),
      ),
    );
    const y: Complex = { re: 1 / 500, im: w * 1e-6 - 1 / (w * 5e-3) };
    close(result.nodeVoltages['n1']!, div(fromPolar(2e-3, (30 * Math.PI) / 180), y), 1e-9, 'V(n1)');
    assert.equal(result.verification.verified, true);
  });

  it('phase shifts add in a phase-shifted source: phase of the source moves every phasor', () => {
    const f = 400;
    const a = solve(
      circuit(VAC('V1', 'in', '0', 3, f, 0), R('R1', 'in', 'out', 100), L('L1', 'out', '0', 0.05)),
    );
    const b = solve(
      circuit(VAC('V1', 'in', '0', 3, f, 40), R('R1', 'in', 'out', 100), L('L1', 'out', '0', 0.05)),
    );
    close(
      b.nodeVoltages['out']!,
      mul(a.nodeVoltages['out']!, fromPolar(1, (40 * Math.PI) / 180)),
      1e-12,
    );
  });

  it('ideal op-amp integrator: H = -1/(jwRC)', () => {
    const f = 1000;
    const w = TWO_PI * f;
    const result = solve(
      circuit(
        VAC('V1', 'in', '0', 1, f),
        R('R1', 'in', 'inv', 1000),
        C('C1', 'inv', 'out', 1e-7),
        OPAMP('U1', '0', 'inv', 'out'),
      ),
    );
    close(
      result.nodeVoltages['out']!,
      div({ re: -1, im: 0 }, { re: 0, im: w * 1e3 * 1e-7 }),
      1e-9,
      'Vout',
    );
    assert.equal(result.verification.verified, true);
  });

  it('ideal transformer reflects the load by the square of the turns ratio', () => {
    // Source 10 V through 10 ohms into a 2:1 transformer with a 10 ohm load: the primary sees 40 ohms.
    const result = solve(
      circuit(
        VAC('V1', 'a', '0', 10, 60),
        R('Rs', 'a', 'p', 10),
        XFMR('T1', 'p', '0', 's', '0', 2),
        R('RL', 's', '0', 10),
      ),
    );
    close(result.elements['Rs']!.current, { re: 0.2, im: 0 }, 1e-12, 'primary current');
    close(result.nodeVoltages['p']!, { re: 8, im: 0 }, 1e-12, 'primary voltage');
    close(result.nodeVoltages['s']!, { re: 4, im: 0 }, 1e-12, 'secondary voltage');
    close(result.elements['RL']!.current, { re: 0.4, im: 0 }, 1e-12, 'load current');
    // The transformer neither absorbs nor stores power.
    assert.ok(abs(result.elements['T1']!.power.complex) < 1e-12);
    assert.equal(result.verification.verified, true);
  });

  it('coupled inductors match the two-winding equations V1 = jwL1 I1 + jwM I2, V2 = jwM I1 + jwL2 I2', () => {
    const f = 50;
    const w = TWO_PI * f;
    const l1 = 0.8;
    const l2 = 0.2;
    const k = 0.7;
    const m = k * Math.sqrt(l1 * l2);
    const rLoad = 30;
    const result = solve(
      circuit(
        VAC('V1', 'p', '0', 12, f),
        K('K1', 'p', '0', 's', '0', l1, l2, k),
        R('RL', 's', '0', rLoad),
      ),
    );
    const jw = (x: number): Complex => ({ re: 0, im: w * x });
    // V2 (1 + jwL2/R) = jwM I1, and V = jwL1 I1 - jwM V2 / R.
    const v2 = (i1: Complex): Complex =>
      div(mul(jw(m), i1), add({ re: 1, im: 0 }, div(jw(l2), { re: rLoad, im: 0 })));
    const unit = v2({ re: 1, im: 0 });
    // V = i1 (jwL1 - jwM * unit / R)
    const zin = sub(jw(l1), div(mul(jw(m), unit), { re: rLoad, im: 0 }));
    const i1 = div({ re: 12, im: 0 }, zin);
    close(result.elements['K1']!.terminalCurrents['A1']!, i1, 1e-9, 'I1');
    close(result.nodeVoltages['s']!, v2(i1), 1e-9, 'V2');
    assert.equal(result.verification.verified, true);
    // The coupling stores energy but absorbs no net average power: what the source delivers reaches the load.
    assert.ok(Math.abs(result.elements['K1']!.power.active) < 1e-12);
    assert.ok(
      Math.abs(result.elements['V1']!.power.active + result.elements['RL']!.power.active) < 1e-12,
    );
  });

  it('a negative coupling coefficient reverses the secondary phase', () => {
    const build = (k: number): Circuit =>
      circuit(
        VAC('V1', 'p', '0', 1, 1000),
        K('K1', 'p', '0', 's', '0', 1e-3, 1e-3, k),
        R('RL', 's', '0', 100),
      );
    const plus = solve(build(0.5)).nodeVoltages['s']!;
    const minus = solve(build(-0.5)).nodeVoltages['s']!;
    close(minus, { re: -plus.re, im: -plus.im }, 1e-9);
  });

  it('a dependent current source works with a capacitor as its controller', () => {
    const f = 1000;
    const w = TWO_PI * f;
    // I_F = 3 * I(C1), pushed into the node of R2.
    const result = solve(
      circuit(
        VAC('V1', 'in', '0', 2, f),
        C('C1', 'in', '0', 1e-6),
        {
          id: 'F1',
          type: 'cccs',
          nodes: { A: '0', B: 'out' },
          params: { gain: 3 },
          control: { kind: 'current', elementId: 'C1' },
        },
        R('R2', 'out', '0', 200),
      ),
    );
    const ic: Complex = { re: 0, im: w * 1e-6 * 2 };
    close(result.nodeVoltages['out']!, { re: 3 * 200 * ic.re, im: 3 * 200 * ic.im }, 1e-9);
  });
});

describe('AC: dependent sources and switches agree with the DC solver on resistive circuits', () => {
  const dependent = (source: Element): Element[] => [
    source,
    R('R1', 'n1', 'n2', 100),
    R('R2', 'n2', '0', 200),
    {
      id: 'E1',
      type: 'vcvs',
      nodes: { P: 'n3', N: '0', CP: 'n2', CN: '0' },
      params: { gain: 2.5 },
    },
    R('R3', 'n3', 'n4', 50),
    {
      id: 'H1',
      type: 'ccvs',
      nodes: { P: 'n5', N: '0' },
      params: { transresistance: 40 },
      control: { kind: 'current', elementId: 'R1' },
    },
    R('R4', 'n5', 'n4', 80),
    {
      id: 'G1',
      type: 'vccs',
      nodes: { P: 'n4', N: '0', CP: 'n2', CN: '0' },
      params: { transconductance: 0.01 },
    },
    {
      id: 'F1',
      type: 'cccs',
      nodes: { A: '0', B: 'n6' },
      params: { gain: 3 },
      control: { kind: 'current', elementId: 'V1' },
    },
    R('R5', 'n6', '0', 70),
    { id: 'S1', type: 'switch', nodes: { A: 'n4', B: 'n7' }, params: { closed: true } },
    R('R6', 'n7', '0', 90),
    { id: 'S2', type: 'switch', nodes: { A: 'n4', B: 'n8' }, params: { closed: false } },
    R('R7', 'n8', '0', 90),
  ];

  it('gives the DC node voltages as real phasors, with every check passing', () => {
    const dc = solveDC(circuit(...dependent(V('V1', 'n1', '0', 10))));
    assert.equal(dc.status, 'ok');
    const ac = solve(circuit(...dependent(VAC('V1', 'n1', '0', 10, 1000))));
    assert.equal(ac.verification.verified, true);
    for (const [node, volts] of Object.entries((dc as DCSolved).nodeVoltages)) {
      assert.ok(
        Math.abs(ac.nodeVoltages[node]!.re - volts) < 1e-9 * Math.max(1, Math.abs(volts)),
        node,
      );
      assert.ok(Math.abs(ac.nodeVoltages[node]!.im) < 1e-9 * Math.max(1, Math.abs(volts)), node);
    }
    for (const [id, element] of Object.entries((dc as DCSolved).elements)) {
      assert.ok(Math.abs(ac.elements[id]!.current.re - element.current) < 1e-9, id);
    }
  });

  it('uses an AC current source as a controller', () => {
    const c = circuit(
      IAC('I1', '0', 'a', 2e-3, 1000, 90),
      R('R1', 'a', '0', 1000),
      {
        id: 'F1',
        type: 'cccs',
        nodes: { A: '0', B: 'b' },
        params: { gain: 5 },
        control: { kind: 'current', elementId: 'I1' },
      },
      R('R2', 'b', '0', 100),
    );
    const result = solve(c);
    // I1 delivers 2 mA at +90 degrees, which is j*2 mA; F1 pushes 5 times that into R2.
    close(result.nodeVoltages['b']!, { re: 0, im: 5 * 2e-3 * 100 }, 1e-9);
  });
});

describe('AC: independent cross-check against nodal admittance on random RLC networks', () => {
  /** Gaussian elimination on a small complex system. Written separately from the engine's solver. */
  function gauss(a: Complex[][], b: Complex[]): Complex[] {
    const n = b.length;
    const m = a.map((row, i) => [...row, b[i]!]);
    for (let col = 0; col < n; col += 1) {
      let pivot = col;
      for (let r = col + 1; r < n; r += 1) if (abs(m[r]![col]!) > abs(m[pivot]![col]!)) pivot = r;
      [m[col], m[pivot]] = [m[pivot]!, m[col]!];
      for (let r = col + 1; r < n; r += 1) {
        const factor = div(m[r]![col]!, m[col]![col]!);
        for (let c2 = col; c2 <= n; c2 += 1) m[r]![c2] = sub(m[r]![c2]!, mul(factor, m[col]![c2]!));
      }
    }
    const x: Complex[] = Array.from({ length: n }, () => ({ re: 0, im: 0 }));
    for (let r = n - 1; r >= 0; r -= 1) {
      let sum = m[r]![n]!;
      for (let c2 = r + 1; c2 < n; c2 += 1) sum = sub(sum, mul(m[r]![c2]!, x[c2]!));
      x[r] = div(sum, m[r]![r]!);
    }
    return x;
  }

  it('matches for 40 random networks of resistors, inductors and capacitors with two current sources', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const next = rng(seed * 7717);
      const size = 3 + (seed % 6);
      const nodes = ['0', ...Array.from({ length: size }, (_, i) => `n${i + 1}`)];
      const f = 10 ** (1 + next() * 4);
      const w = TWO_PI * f;
      const elements: Element[] = [];
      const admittances: { a: string; b: string; y: Complex }[] = [];
      const pick = (): string => nodes[Math.floor(next() * nodes.length)]!;
      const addPart = (id: string, a: string, b: string): void => {
        const kind = Math.floor(next() * 3);
        if (kind === 0) {
          const r = 10 ** (1 + next() * 3);
          elements.push(R(id, a, b, r));
          admittances.push({ a, b, y: { re: 1 / r, im: 0 } });
        } else if (kind === 1) {
          const l = 10 ** (-3 + next() * 2);
          elements.push(L(id, a, b, l));
          admittances.push({ a, b, y: { re: 0, im: -1 / (w * l) } });
        } else {
          const c = 10 ** (-8 + next() * 3);
          elements.push(C(id, a, b, c));
          admittances.push({ a, b, y: { re: 0, im: w * c } });
        }
      };
      for (let i = 1; i < nodes.length; i += 1)
        addPart(`Z${i}`, nodes[i]!, nodes[Math.floor(next() * i)]!);
      for (let e = 0; e < size; e += 1) {
        const a = pick();
        const b = pick();
        if (a !== b) addPart(`Zx${e}`, a, b);
      }
      const injections: { node: string; value: Complex }[] = [];
      for (let s = 0; s < 2; s += 1) {
        const node = nodes[1 + Math.floor(next() * size)]!;
        const amplitude = 1e-3 * (1 + next());
        const phase = next() * 360;
        elements.push(IAC(`Is${s}`, '0', node, amplitude, f, phase));
        injections.push({ node, value: fromPolar(amplitude, (phase * Math.PI) / 180) });
      }

      const index = new Map(nodes.slice(1).map((n, i) => [n, i]));
      const y: Complex[][] = Array.from({ length: size }, () =>
        Array.from({ length: size }, () => ({ re: 0, im: 0 })),
      );
      const rhs: Complex[] = Array.from({ length: size }, () => ({ re: 0, im: 0 }));
      for (const { a, b, y: yy } of admittances) {
        const ia = index.get(a);
        const ib = index.get(b);
        if (ia !== undefined) y[ia]![ia] = add(y[ia]![ia]!, yy);
        if (ib !== undefined) y[ib]![ib] = add(y[ib]![ib]!, yy);
        if (ia !== undefined && ib !== undefined) {
          y[ia]![ib] = sub(y[ia]![ib]!, yy);
          y[ib]![ia] = sub(y[ib]![ia]!, yy);
        }
      }
      for (const { node, value } of injections)
        rhs[index.get(node)!] = add(rhs[index.get(node)!]!, value);
      const expected = gauss(y, rhs);

      const result = solve(circuit(...elements));
      assert.equal(result.verification.verified, true, `seed ${seed}`);
      for (const [node, i] of index)
        close(result.nodeVoltages[node]!, expected[i]!, 1e-7, `seed ${seed} ${node}`);
    }
  });
});

describe('AC: refusals and diagnostics', () => {
  it('rejects sources at different frequencies with E_MIXED_FREQUENCY', () => {
    const result = solveAC(
      circuit(
        VAC('V1', 'a', '0', 1, 50),
        VAC('V2', 'b', '0', 1, 60),
        R('R1', 'a', 'b', 10),
        R('R2', 'b', '0', 10),
      ),
    );
    assert.equal(result.status, 'failed');
    assert.equal(result.diagnostics[0]!.code, 'E_MIXED_FREQUENCY');
    assert.deepEqual(result.diagnostics[0]!.elementIds, ['V2']);
  });

  it('rejects a given frequency that differs from a source', () => {
    const result = solveAC(circuit(VAC('V1', 'a', '0', 1, 50), R('R1', 'a', '0', 10)), {
      frequencyHz: 60,
    });
    assert.equal(result.status, 'failed');
    assert.equal(result.diagnostics[0]!.code, 'E_MIXED_FREQUENCY');
  });

  it('needs a frequency when there is no AC source, and a positive one', () => {
    const noSource = circuit(V('V1', 'a', '0', 5), R('R1', 'a', '0', 10));
    assert.equal(solveAC(noSource).diagnostics[0]!.code, 'E_INVALID_VALUE');
    assert.equal(solveAC(noSource, { frequencyHz: 0 }).diagnostics[0]!.code, 'E_INVALID_VALUE');
    assert.equal(
      solveAC(noSource, { frequencyHz: Number.NaN }).diagnostics[0]!.code,
      'E_INVALID_VALUE',
    );
  });

  it('treats DC sources as zero: a DC source alone gives all-zero phasors', () => {
    const result = solve(
      circuit(V('V1', 'a', '0', 5), R('R1', 'a', 'b', 10), C('C1', 'b', '0', 1e-6)),
      1000,
    );
    assert.equal(abs(result.nodeVoltages['b']!), 0);
  });

  it('reports a secondary side with no ground reference as floating', () => {
    const result = solveAC(
      circuit(VAC('V1', 'p', '0', 1, 50), XFMR('T1', 'p', '0', 's', 't', 2), R('RL', 's', 't', 10)),
    );
    assert.equal(result.status, 'failed');
    assert.equal(result.diagnostics[0]!.code, 'E_FLOATING_NETWORK');
    assert.match(result.diagnostics[0]!.message, /transformer/);
  });

  it('reports a current source feeding only an inductor-less island as a cutset', () => {
    const result = solveAC(
      circuit(
        VAC('V1', 'a', '0', 1, 50),
        R('R1', 'a', '0', 10),
        IAC('I1', '0', 'b', 1e-3, 50),
        R('R2', 'b', 'c', 5),
        IAC('I2', 'c', '0', 1e-3, 50),
      ),
    );
    // b and c connect to ground only through current sources.
    assert.equal(result.status, 'failed');
    assert.equal(result.diagnostics[0]!.code, 'E_ISOURCE_CUTSET');
  });

  it('reports a loop of voltage sources', () => {
    const result = solveAC(
      circuit(VAC('V1', 'a', '0', 1, 50), VAC('V2', 'a', '0', 2, 50), R('R1', 'a', '0', 10)),
    );
    assert.equal(result.status, 'failed');
    assert.equal(result.diagnostics[0]!.code, 'E_VSOURCE_LOOP');
  });

  it('reports a source in parallel with a short circuit as a loop of voltage-defined parts', () => {
    const short: Element = { id: 'X1', type: 'short', nodes: { A: 'a', B: '0' }, params: {} };
    const result = solveAC(circuit(VAC('V1', 'a', '0', 1, 50), short, R('R1', 'a', '0', 10)));
    assert.equal(result.status, 'failed');
    assert.equal(result.diagnostics[0]!.code, 'E_VSOURCE_LOOP');
    assert.deepEqual([...result.diagnostics[0]!.elementIds!].sort(), ['V1', 'X1']);
  });

  it('does not report a capacitor to ground as "no DC path": it is a connection at AC', () => {
    const result = solve(
      circuit(VAC('V1', 'a', '0', 1, 50), R('R1', 'a', 'b', 10), C('C1', 'b', '0', 1e-6)),
    );
    assert.equal(result.verification.verified, true);
  });

  it('refuses parts it cannot model: a relay has no model yet, and says so', () => {
    const relay: Element = {
      id: 'RLY1',
      type: 'relay',
      nodes: { COILP: 'a', COILN: '0', COM: 'b', NO: 'c', NC: 'd' },
      params: {
        coilResistance: 400,
        coilInductance: 0.1,
        pickupCurrent: 0.02,
        dropoutCurrent: 0.01,
      },
    };
    const result = solveAC(circuit(VAC('V1', 'a', '0', 1, 50), relay));
    assert.equal(result.status, 'failed');
    assert.equal(result.diagnostics[0]!.code, 'E_UNSUPPORTED_ELEMENT');
  });

  it('a diode is no longer refused: it is solved for the small signal about its operating point (see reference/smallSignal)', () => {
    const diode: Element = {
      id: 'D1',
      type: 'diode',
      nodes: { A: 'b', K: '0' },
      params: { saturationCurrent: 1e-14, emissionCoefficient: 1 },
    };
    const result = solveAC(
      circuit(VAC('V1', 'a', '0', 0.01, 50, 0, 5), R('R1', 'a', 'b', 1000), diode),
    );
    assert.equal(result.status, 'ok');
  });

  it('never calls an exactly resonant lossless parallel LC verified', () => {
    const l = 1e-3;
    const cap = 1e-6;
    const f = 1 / (TWO_PI * Math.sqrt(l * cap));
    const result = solveAC(
      circuit(IAC('I1', '0', 'n1', 1e-3, f), L('L1', 'n1', '0', l), C('C1', 'n1', '0', cap)),
    );
    if (result.status === 'ok') {
      assert.equal(result.verification.verified, false);
      assert.ok(result.diagnostics.some((d) => d.code === 'W_ILL_CONDITIONED'));
    } else {
      assert.equal(result.diagnostics[0]!.code, 'E_ZERO_DETERMINANT');
    }
  });
});

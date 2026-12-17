import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Element } from '../compile/circuit.ts';
import { solveTransient } from '../analysis/transient.ts';
import type { TransientSolved } from '../analysis/transient.ts';
import { BJT, C, D, DZ, LEDEL, MOS, R, V, VAC, VWAVE, circuit } from '../testing/netlist.ts';
import { THERMAL_VOLTAGE, companions, controlNames, evaluate } from './devices.ts';
import { fetlim, limvds, pnjlim, solveOperatingPoint } from './newton.ts';
import type { NonlinearSolved } from './newton.ts';

function solve(c: ReturnType<typeof circuit>): NonlinearSolved {
  const result = solveOperatingPoint(c);
  assert.equal(
    result.status,
    'ok',
    result.status === 'failed' ? result.diagnostics.map((d) => d.message).join('; ') : '',
  );
  return result as NonlinearSolved;
}

/** A root by bisection: independent of Newton, for the scalar problems the tests set. */
function bisect(f: (x: number) => number, lo: number, hi: number): number {
  let a = lo;
  let b = hi;
  for (let k = 0; k < 200; k += 1) {
    const m = (a + b) / 2;
    if (f(a) * f(m) <= 0) b = m;
    else a = m;
  }
  return (a + b) / 2;
}

const near = (actual: number, expected: number, relative: number, what = ''): void =>
  assert.ok(
    Math.abs(actual - expected) <= relative * Math.abs(expected) + 1e-15,
    `${what}: ${actual} is not ${expected} within ${relative}`,
  );

describe('Devices: derivatives against finite differences', () => {
  const devices: [Element, number[][]][] = [
    [D('D1', 'a', 'k'), [[-0.5], [0], [0.3], [0.65], [0.72]]],
    [DZ('Z1', 'a', 'k', 5.1), [[-5.3], [-5.1], [-4.9], [0.6]]],
    [LEDEL('L1', 'a', 'k'), [[0], [1.5], [1.9]]],
    [
      BJT('Q1', 'bjt_npn', 'c', 'b', 'e'),
      [
        [0.65, -4],
        [0.7, 0.2],
        [0.3, -1],
        [-0.5, -5],
        [0.72, 0.62],
      ],
    ],
    [
      BJT('Q2', 'bjt_pnp', 'c', 'b', 'e'),
      [
        [-0.65, 4],
        [-0.7, -0.2],
        [0.2, 3],
      ],
    ],
    [
      MOS('M1', 'mosfet_n', 'd', 'g', 's', { channelLengthModulation: 0.05 }),
      [
        [0.5, 1],
        [3, 0.5],
        [3, 6],
        [2.5, -0.7],
        [5, -3],
        [0.2, 2],
      ],
    ],
    [
      MOS('M2', 'mosfet_p', 'd', 'g', 's', { channelLengthModulation: 0.05 }),
      [
        [-3, -6],
        [-3, -0.5],
        [-0.5, -1],
        [-4, 2],
      ],
    ],
  ];
  for (const [device, points] of devices) {
    it(`${device.id} (${device.type}): the written Jacobian is the derivative of the written current`, () => {
      for (const controls of points) {
        const here = evaluate(device, controls);
        for (let k = 0; k < controls.length; k += 1) {
          const h = 1e-6 * Math.max(1, Math.abs(controls[k]!));
          const up = controls.map((v, i) => (i === k ? v + h : v));
          const down = controls.map((v, i) => (i === k ? v - h : v));
          const a = evaluate(device, up).currents;
          const b = evaluate(device, down).currents;
          for (let t = 0; t < here.currents.length; t += 1) {
            const numeric = (a[t]! - b[t]!) / (2 * h);
            const analytic = here.jacobian[t]![k]!;
            const scale = Math.max(Math.abs(numeric), Math.abs(analytic), 1e-9);
            assert.ok(
              Math.abs(numeric - analytic) <= 1e-4 * scale + 1e-12,
              `${device.id} at ${controls}: dI${t}/d${controlNames(device.type)[k]} is ${analytic}, finite difference ${numeric}`,
            );
          }
        }
        // The currents into the terminals add to zero.
        near(here.currents.reduce((s, i) => s + i, 0) + 1e-30, 1e-30, 1, 'sum of currents');
      }
    });
  }

  it('the companion of a device at a point carries its current and its slope there', () => {
    const d = D('D1', 'a', 'k');
    const e = evaluate(d, [0.6]);
    const parts = companions(d, [0.6]);
    assert.equal(parts.length, 2);
    assert.equal(parts[0]!.params['transconductance'], e.jacobian[0]![0]);
    near(parts[1]!.params['current'] as number, e.currents[0]! - e.jacobian[0]![0]! * 0.6, 1e-12);
  });

  it('the step limiters follow SPICE: a big step up is shortened, a big one down is not', () => {
    const vt = THERMAL_VOLTAGE;
    const vcrit = 0.6;
    assert.ok(pnjlim(5, 0.6, vt, vcrit) < 0.8);
    assert.ok(pnjlim(5, 0, vt, vcrit) < 0.7);
    assert.equal(pnjlim(0.3, 0.2, vt, vcrit), 0.3);
    assert.equal(pnjlim(-3, 0, vt, vcrit), -1);
    assert.ok(fetlim(10, 0, 1) <= 1.5);
    assert.equal(fetlim(2, 1.9, 1), 2);
    assert.equal(limvds(20, 0), 4);
    assert.equal(limvds(1, 10), 2);
  });
});

describe('AT-N1: a diode on 5 V through 1 kΩ', () => {
  it('V_d from the diode equation, by a scalar solve that does not use Newton, and I = (5 - V_d) / R', () => {
    const result = solve(
      circuit(V('V1', 'in', '0', 5), R('R1', 'in', 'a', 1000), D('D1', 'a', '0')),
    );
    const is = 1e-14;
    const vd = bisect((v) => is * (Math.exp(v / THERMAL_VOLTAGE) - 1) - (5 - v) / 1000, 0, 5);
    near(result.nodeVoltages['a']!, vd, 1e-6, 'V_d');
    near(result.elements['R1']!.current, (5 - vd) / 1000, 1e-6, 'current');
    near(result.elements['D1']!.current, (5 - vd) / 1000, 1e-6, 'diode current');
    assert.ok(result.nodeVoltages['a']! > 0.6 && result.nodeVoltages['a']! < 0.8);
    assert.equal(result.verification.verified, true, JSON.stringify(result.verification.checks));
    assert.equal(result.newton.method, 'newton');
  });

  it('reverse biased, it carries almost nothing, and the voltage across it is nearly the supply', () => {
    const result = solve(
      circuit(V('V1', 'in', '0', 5), R('R1', 'in', 'a', 1000), D('D1', '0', 'a')),
    );
    near(result.nodeVoltages['a']!, 5, 1e-6);
    assert.ok(Math.abs(result.elements['D1']!.current) < 1e-9);
    assert.equal(result.verification.verified, true);
  });

  it('an LED on 5 V through 220 Ω lights at its forward voltage', () => {
    const result = solve(
      circuit(V('V1', 'in', '0', 5), R('R1', 'in', 'a', 220), LEDEL('LED1', 'a', '0')),
    );
    const i = result.elements['LED1']!.current;
    assert.ok(i > 10e-3 && i < 20e-3, `current ${i}`);
    assert.ok(result.nodeVoltages['a']! > 1.7 && result.nodeVoltages['a']! < 2.1);
    assert.equal(result.verification.verified, true);
  });

  it('a string of ten diodes on 12 V settles at ten forward drops', () => {
    const parts: Element[] = [V('V1', 'in', '0', 12), R('R1', 'in', 'd0', 100)];
    for (let k = 0; k < 10; k += 1)
      parts.push(D(`D${k + 1}`, `d${k}`, k === 9 ? '0' : `d${k + 1}`));
    const result = solve(circuit(...parts));
    near(
      result.nodeVoltages['d0']! / 10,
      result.nodeVoltages['d1']! - result.nodeVoltages['d2']!,
      1e-3,
    );
    assert.equal(result.verification.verified, true);
  });
});

describe('Zener, transistors and MOSFETs at the operating point', () => {
  it('a Zener on 12 V through 470 Ω holds 5.1 V, at the voltage its equation gives', () => {
    const result = solve(
      circuit(V('V1', 'in', '0', 12), R('R1', 'in', 'z', 470), DZ('Z1', '0', 'z', 5.1)),
    );
    const current = (v: number): number =>
      5e-3 * Math.exp((v - 5.1) / (1.5 * THERMAL_VOLTAGE)) +
      1e-14 * (Math.exp(-v / THERMAL_VOLTAGE) - 1);
    const vz = bisect((v) => current(v) - (12 - v) / 470, 3, 12);
    near(result.nodeVoltages['z']!, vz, 1e-5, 'Zener voltage');
    assert.ok(Math.abs(vz - 5.1) < 0.1);
    assert.equal(result.verification.verified, true);
  });

  it('an NPN in the active region: collector current is beta times base current, a little more by the Early effect', () => {
    const result = solve(
      circuit(
        V('V1', 'vcc', '0', 10),
        R('RB', 'vcc', 'b', 930e3),
        R('RC', 'vcc', 'c', 4700),
        BJT('Q1', 'bjt_npn', 'c', 'b', '0'),
      ),
    );
    const ib = result.elements['Q1']!.terminalCurrents['B']!;
    const ic = result.elements['Q1']!.terminalCurrents['C']!;
    near(ib, (10 - 0.65) / 930e3, 0.05);
    const vce = result.nodeVoltages['c']!;
    near(ic / ib, 100 * (1 + vce / 100), 0.01, 'current gain with the Early effect');
    near(result.elements['Q1']!.terminalCurrents['E']!, -(ic + ib), 1e-9);
    assert.ok(vce > 1 && vce < 9);
    assert.equal(result.verification.verified, true);
  });

  it('an NPN driven hard is in saturation: V_CE is a few tenths of a volt', () => {
    const result = solve(
      circuit(
        V('V1', 'vcc', '0', 10),
        R('RB', 'vcc', 'b', 10e3),
        R('RC', 'vcc', 'c', 4700),
        BJT('Q1', 'bjt_npn', 'c', 'b', '0'),
      ),
    );
    assert.ok(result.nodeVoltages['c']! < 0.3, `V_CE ${result.nodeVoltages['c']}`);
    assert.ok(
      result.elements['Q1']!.terminalCurrents['C']! /
        result.elements['Q1']!.terminalCurrents['B']! <
        100,
    );
    assert.equal(result.verification.verified, true);
  });

  it('a PNP is the mirror of the NPN', () => {
    const npn = solve(
      circuit(
        V('V1', 'vcc', '0', 10),
        R('RB', 'vcc', 'b', 930e3),
        R('RC', 'vcc', 'c', 4700),
        BJT('Q1', 'bjt_npn', 'c', 'b', '0'),
      ),
    );
    const pnp = solve(
      circuit(
        V('V1', '0', 'vee', 10),
        R('RB', 'b', 'vee', 930e3),
        R('RC', 'c', 'vee', 4700),
        BJT('Q1', 'bjt_pnp', 'c', 'b', '0'),
      ),
    );
    near(pnp.nodeVoltages['c']!, -npn.nodeVoltages['c']!, 1e-6);
    near(
      pnp.elements['Q1']!.terminalCurrents['C']!,
      -npn.elements['Q1']!.terminalCurrents['C']!,
      1e-6,
    );
  });

  it('an NMOS in saturation: I_D = K/2 (V_GS - V_T)^2', () => {
    const result = solve(
      circuit(
        V('VDD', 'vdd', '0', 10),
        V('VG', 'g', '0', 3),
        R('RD', 'vdd', 'd', 1000),
        MOS('M1', 'mosfet_n', 'd', 'g', '0'),
      ),
    );
    const id = result.elements['M1']!.terminalCurrents['D']!;
    near(id, 0.5 * 2e-3 * 4, 1e-6, 'drain current');
    near(result.nodeVoltages['d']!, 10 - id * 1000, 1e-6);
    assert.equal(result.elements['M1']!.terminalCurrents['G']!, 0);
    assert.equal(result.verification.verified, true);
  });

  it('an NMOS in the triode region follows the triode equation', () => {
    // Vgs 10: Id = K ((Vgs - Vt) Vds - Vds^2/2), and Vds = 10 - Id R.
    const result = solve(
      circuit(
        V('VDD', 'vdd', '0', 10),
        V('VG', 'g', '0', 10),
        R('RD', 'vdd', 'd', 10000),
        MOS('M1', 'mosfet_n', 'd', 'g', '0'),
      ),
    );
    const vds = bisect((v) => 2e-3 * (9 * v - (v * v) / 2) - (10 - v) / 10000, 0, 9);
    near(result.nodeVoltages['d']!, vds, 1e-5, 'V_DS');
    assert.ok(vds < 9);
  });

  it('a PMOS with the source at the supply mirrors the NMOS', () => {
    const result = solve(
      circuit(
        V('VDD', 'vdd', '0', 10),
        V('VG', 'g', '0', 7),
        R('RD', 'd', '0', 1000),
        MOS('M1', 'mosfet_p', 'd', 'g', 'vdd', { transconductanceParameter: 2e-3 }),
      ),
    );
    near(result.elements['M1']!.terminalCurrents['D']!, -0.5 * 2e-3 * 4, 1e-6);
    near(result.nodeVoltages['d']!, 4, 1e-6);
  });
});

describe('Newton: aids, and refusing instead of inventing', () => {
  it('an LED across 5 V with 1 Ω in series is solved, with a very large but real current', () => {
    const result = solve(
      circuit(V('V1', 'in', '0', 5), R('R1', 'in', 'a', 1), LEDEL('LED1', 'a', '0')),
    );
    assert.ok(result.elements['LED1']!.current > 1);
    assert.equal(
      result.verification.verified,
      true,
      JSON.stringify(result.verification.checks.filter((c) => !c.passed)),
    );
  });

  it('when plain Newton is not given enough iterations, source stepping finds the same answer', () => {
    const parts: Element[] = [V('V1', 'in', '0', 12), R('R1', 'in', 'd0', 100)];
    for (let k = 0; k < 10; k += 1)
      parts.push(D(`D${k + 1}`, `d${k}`, k === 9 ? '0' : `d${k + 1}`));
    const plain = solve(circuit(...parts));
    const stepped = solveOperatingPoint(circuit(...parts), { maxIterations: 8 }) as NonlinearSolved;
    assert.equal(stepped.status, 'ok');
    assert.equal(stepped.newton.method, 'source-stepping');
    assert.equal(stepped.verification.verified, true);
    near(stepped.nodeVoltages['d0']!, plain.nodeVoltages['d0']!, 1e-6, 'top of the string');
  });

  it('and when nothing converges the result says so, with the node that was still moving', () => {
    const result = solveOperatingPoint(
      circuit(
        V('V1', 'in', '0', 12),
        R('R1', 'in', 'a', 100),
        D('D1', 'a', 'b'),
        D('D2', 'b', 'c'),
        D('D3', 'c', '0'),
      ),
      { maxIterations: 2 },
    );
    assert.equal(result.status, 'failed');
    assert.match(
      result.status === 'failed' ? result.diagnostics.map((d) => d.message).join(' ') : '',
      /node that was still moving/,
    );
  });

  it('two supplies facing across a diode and a small resistor converge', () => {
    const result = solve(
      circuit(
        V('V1', 'a', '0', 5),
        V('V2', 'b', '0', -5),
        D('D1', 'a', 'x'),
        R('R1', 'x', 'b', 10),
      ),
    );
    assert.ok(result.elements['D1']!.current > 0.4);
    assert.equal(result.verification.verified, true);
  });

  it('a source straight across a forward diode is refused: the current would be a made-up number', () => {
    const result = solveOperatingPoint(circuit(V('V1', 'a', '0', 30), D('D1', 'a', '0')));
    assert.equal(result.status, 'failed');
    assert.match(
      result.status === 'failed' ? result.diagnostics.map((d) => d.message).join(' ') : '',
      /D1/,
    );
  });

  it('a circuit without devices is solved by the linear solver, unchanged', () => {
    const c = circuit(V('V1', 'a', '0', 5), R('R1', 'a', '0', 100));
    const result = solveOperatingPoint(c);
    assert.equal(result.status, 'ok');
    assert.equal('newton' in result, false);
  });

  it('a half-wave rectifier at DC, and the same circuit twice, give the same answer', () => {
    const c = circuit(V('V1', 'in', '0', 6), D('D1', 'in', 'out'), R('RL', 'out', '0', 1000));
    const a = solve(c);
    const b = solve(c);
    assert.deepEqual(a.nodeVoltages, b.nodeVoltages);
    assert.ok(a.nodeVoltages['out']! > 5 && a.nodeVoltages['out']! < 5.5);
  });
});

describe('Transient with devices: a rectifier', () => {
  const peak = 5;
  const f = 1000;
  const load = 1000;
  const run = (
    c: ReturnType<typeof circuit>,
    stopTime: number,
    timeStep: number,
  ): TransientSolved => {
    const result = solveTransient(c, { stopTime, timeStep, initial: 'zero' });
    assert.equal(
      result.status,
      'ok',
      result.status === 'failed' ? result.diagnostics.map((d) => d.message).join('; ') : '',
    );
    return result as TransientSolved;
  };

  it('a half-wave rectifier follows the diode equation at every instant, against a scalar solve that does not use Newton', () => {
    const result = run(
      circuit(VAC('V1', 'in', '0', peak, f), D('D1', 'in', 'out'), R('RL', 'out', '0', load)),
      3e-3,
      2e-6,
    );
    let worst = 0;
    const out = result.nodeVoltages['out']!;
    result.time.forEach((t, k) => {
      const source = peak * Math.cos(2 * Math.PI * f * t);
      // The diode current at its own drop equals the load current: Is (exp((s - v)/Vt) - 1) = v / R.
      const expected = bisect(
        (v) =>
          1e-14 * (Math.exp((source - v) / THERMAL_VOLTAGE) - 1) + 1e-12 * (source - v) - v / load,
        Math.min(source, 0) - 1e-3,
        Math.max(source, 0) + 1e-3,
      );
      worst = Math.max(worst, Math.abs(out[k]! - expected));
    });
    assert.ok(worst < 2e-3, `worst departure from the diode equation is ${worst} V`);
    assert.ok(Math.max(...out) > 4.2 && Math.max(...out) < 4.5, `peak ${Math.max(...out)}`);
    assert.ok(Math.min(...out) > -1e-3);
    assert.equal(
      result.verification.verified,
      true,
      JSON.stringify(result.verification.checks.filter((c) => !c.passed)),
    );
  });

  it('with a smoothing capacitor the output holds near the peak, and the diode conducts only near the top of the wave', () => {
    const result = run(
      circuit(
        VAC('V1', 'in', '0', peak, f),
        D('D1', 'in', 'out'),
        R('RL', 'out', '0', load),
        C('C1', 'out', '0', 100e-6),
      ),
      6e-3,
      2e-6,
    );
    const out = result.nodeVoltages['out']!;
    const late = out.slice(Math.floor(out.length / 2));
    assert.ok(Math.min(...late) > 3.8, `lowest output ${Math.min(...late)}`);
    assert.ok(Math.max(...late) < 4.6);
    // The ripple is about I T / C = 4.4 mA * 1 ms / 100 uF = 44 mV.
    const ripple = Math.max(...late) - Math.min(...late);
    assert.ok(ripple > 0.02 && ripple < 0.09, `ripple ${ripple}`);
    const diode = result.elementCurrents['D1']!;
    assert.ok(
      diode.every((i) => i > -1e-6),
      'the diode never conducts backwards',
    );
    assert.equal(
      result.verification.verified,
      true,
      JSON.stringify(result.verification.checks.filter((c) => !c.passed)),
    );
  });

  it('a transistor switch on a square wave turns the collector over', () => {
    const result = run(
      circuit(
        V('VCC', 'vcc', '0', 5),
        VWAVE('VIN', 'in', '0', 'square', 2.5, 1000, { dcOffset: 2.5 }),
        R('RB', 'in', 'b', 10e3),
        R('RC', 'vcc', 'c', 1000),
        BJT('Q1', 'bjt_npn', 'c', 'b', '0'),
      ),
      3e-3,
      2e-6,
    );
    const c = result.nodeVoltages['c']!;
    assert.ok(Math.min(...c) < 0.3, `on: ${Math.min(...c)}`);
    assert.ok(Math.max(...c) > 4.9, `off: ${Math.max(...c)}`);
    assert.equal(
      result.verification.verified,
      true,
      JSON.stringify(result.verification.checks.filter((c) => !c.passed)),
    );
  });
});

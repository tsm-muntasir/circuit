import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { solveAC } from '../analysis/ac.ts';
import type { ACSolved } from '../analysis/acTypes.ts';
import { solveACSweep } from '../analysis/acSweep.ts';
import type { ACSweepSolved } from '../analysis/acSweep.ts';
import { BJT, D, MOS, R, V, VAC, circuit } from '../testing/netlist.ts';
import type { Element } from '../compile/circuit.ts';

/*
 * Small-signal AC about an operating point (docs/SIMULATION_ENGINE.md section 4.3), against textbook formulas worked out in
 * this file with the physical constants and the device equations as they are written in the books. The bias point is found
 * here by bisection on the device equation, and the small-signal parameters by the textbook expressions (r = nVt / I,
 * g_m = I_C / V_T) or by a central finite difference of the equation, never from the engine's Jacobian.
 */

const K_BOLTZMANN = 1.380649e-23;
const Q_ELECTRON = 1.602176634e-19;
const VT = (K_BOLTZMANN * 300) / Q_ELECTRON; // 25.852 mV at 300 K

const near = (actual: number, expected: number, relative: number, what: string): void =>
  assert.ok(
    Math.abs(actual - expected) <= relative * Math.abs(expected) + 1e-15,
    `${what}: ${actual} is not ${expected} within ${relative}`,
  );

function solveAt(elements: Element[], frequencyHz: number): ACSolved {
  const r = solveAC(circuit(...elements), { frequencyHz });
  assert.equal(
    r.status,
    'ok',
    r.status === 'failed' ? r.diagnostics.map((d) => d.message).join('; ') : '',
  );
  return r as ACSolved;
}

/** Root of a decreasing function on [lo, hi] by bisection. */
function bisect(f: (x: number) => number, lo: number, hi: number): number {
  let a = lo;
  let b = hi;
  for (let k = 0; k < 300; k += 1) {
    const m = (a + b) / 2;
    if (f(m) > 0) a = m;
    else b = m;
  }
  return (a + b) / 2;
}

describe('a diode biased by 5 V through 1 kΩ, with a 10 mV signal at 1 kHz', () => {
  // The bias: 5 = I R + Vd(I), Vd = Vt ln(I / Is + 1), solved here.  The incremental resistance is r = Vt / (I + Is).
  const Is = 1e-14;
  const bias = bisect((i) => 5 - i * 1000 - VT * Math.log(i / Is + 1), 1e-12, 5e-3);
  const rd = VT / (bias + Is);
  const elements = [
    VAC('V1', 'a', '0', 0.01, 1000, 0, 5),
    R('R1', 'a', 'b', 1000),
    D('D1', 'b', '0'),
  ];

  it('H: the bias current is about 4.3 mA and the incremental resistance about 6 Ω', () => {
    assert.ok(bias > 4.2e-3 && bias < 4.4e-3, `bias ${bias}`);
    assert.ok(rd > 5.5 && rd < 6.5, `rd ${rd}`);
  });

  it('the signal at the diode is 10 mV × rd / (R + rd), in phase with the source', () => {
    const s = solveAt(elements, 1000);
    const v = s.nodeVoltages['b']!;
    near(Math.hypot(v.re, v.im), (0.01 * rd) / (1000 + rd), 1e-4, '|v|');
    assert.ok(Math.abs(Math.atan2(v.im, v.re)) < 1e-6);
  });

  it('a sweep gives the same flat response at every frequency', () => {
    const r = solveACSweep(circuit(...elements), {
      input: 'V1',
      output: { kind: 'voltage', positive: 'b' },
      startHz: 10,
      stopHz: 1e5,
      points: 11,
      spacing: 'log',
    });
    assert.equal(r.status, 'ok');
    for (const p of (r as ACSweepSolved).points)
      near(p.magnitude, rd / (1000 + rd), 1e-4, `${p.frequencyHz} Hz`);
  });
});

describe('an NPN common-emitter stage: Vcc = 10 V, Rc = 1 kΩ, Vbe bias 0.65 V, 1 mV signal', () => {
  const Is = 1e-14;
  const Va = 100; // The Early voltage of the engine's model, as a published parameter of it.
  // The collector current from the transport equation with the Early factor: Ic = Is (e^(Vbe/Vt) - 1)(1 - Vbc/Va).
  const ic = (vbe: number, vce: number): number =>
    Is * (Math.exp(vbe / VT) - 1) * (1 - (vbe - vce) / Va);
  const vbe0 = 0.65;
  // The collector voltage: Vce = 10 - Ic Rc, solved with the Early factor in it.
  const vce = bisect((x) => 10 - 1000 * ic(vbe0, x) - x, 0.3, 10);
  const h = 1e-6;
  const gm = (ic(vbe0 + h, vce) - ic(vbe0 - h, vce)) / (2 * h);
  const go = (ic(vbe0, vce + h) - ic(vbe0, vce - h)) / (2 * h);
  const gain = -gm / (1 / 1000 + go);

  it('H: Ic is about 0.9 mA, gm is Ic / Vt = 35 mS, and the gain is about -30', () => {
    assert.ok(ic(vbe0, vce) > 0.8e-3 && ic(vbe0, vce) < 1.0e-3, `Ic ${ic(vbe0, vce)}`);
    assert.ok(gain < -25 && gain > -40, `gain ${gain}`);
  });

  it('the signal at the collector is the gain times 1 mV, inverted (180°), as the textbook expressions give', () => {
    const s = solveAt(
      [
        V('VCC', 'vcc', '0', 10),
        R('RC', 'vcc', 'c', 1000),
        VAC('VB', 'b', '0', 0.001, 1000, 0, vbe0),
        BJT('Q1', 'bjt_npn', 'c', 'b', '0', {
          saturationCurrent: Is,
          betaForward: 100,
          betaReverse: 1,
        }),
      ],
      1000,
    );
    const v = s.nodeVoltages['c']!;
    near(Math.hypot(v.re, v.im), Math.abs(gain) * 0.001, 1e-3, '|v(c)|');
    assert.ok(v.re < 0, 'inverted');
  });
});

describe('an N-channel MOSFET common-source stage: Vdd = 10 V, Rd = 1 kΩ, Vgs = 3 V, Vt = 2 V, K = 2 mA/V², λ = 0.02', () => {
  // Saturation: Id = (K/2)(Vgs - Vt)²(1 + λ Vds). With a = (K/2) Vov² = 1 mA, Vds = Vdd - Rd a (1 + λ Vds), so
  // Vds (1 + Rd a λ) = Vdd - Rd a, giving Vds = 9 / 1.02 = 8.8235 V, which is above Vov = 1 V: it is in saturation.
  const K = 2e-3;
  const lambda = 0.02;
  const vov = 1;
  const a = (K / 2) * vov * vov;
  const vds = (10 - 1000 * a) / (1 + 1000 * a * lambda);
  const gm = K * vov * (1 + lambda * vds);
  const gds = a * lambda;
  const gain = -gm / (1 / 1000 + gds);

  it('H: Vds = 8.82 V (saturation), gm = 2.35 mS, gain = -2.3', () => {
    assert.ok(vds > vov);
    near(gm, 2.353e-3, 1e-3, 'gm');
    near(gain, -2.3, 2e-2, 'gain');
  });

  it('the signal at the drain is the gain times 10 mV, inverted', () => {
    const s = solveAt(
      [
        V('VDD', 'vdd', '0', 10),
        R('RD', 'vdd', 'd', 1000),
        VAC('VG', 'g', '0', 0.01, 1000, 0, 3),
        MOS('M1', 'mosfet_n', 'd', 'g', '0', {
          thresholdVoltage: 2,
          transconductanceParameter: K,
          channelLengthModulation: lambda,
        }),
      ],
      1000,
    );
    const v = s.nodeVoltages['d']!;
    near(Math.hypot(v.re, v.im), Math.abs(gain) * 0.01, 1e-4, '|v(d)|');
    assert.ok(v.re < 0, 'inverted');
  });
});

describe('failures are reported, not smoothed over', () => {
  it('a source straight across a forward diode has no operating point, so no small-signal circuit and no phasors', () => {
    const r = solveAC(circuit(VAC('V1', 'a', '0', 0.01, 1000, 0, 5), D('D1', 'a', '0')), {
      frequencyHz: 1000,
    });
    assert.equal(r.status, 'failed');
    assert.ok(r.diagnostics.length > 0);
    assert.ok(!('nodeVoltages' in r));
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { solveAC } from '../analysis/ac.ts';
import type { ACSolved } from '../analysis/acTypes.ts';
import { solveACSweep } from '../analysis/acSweep.ts';
import type { ACSweepSolved } from '../analysis/acSweep.ts';
import { C, IAC, L, R, VAC, circuit } from '../testing/netlist.ts';

/*
 * Independent AC reference tests. The expected values are the textbook formulas of series and parallel resonance, the
 * RC and RL first-order responses, and the relations between peak and RMS and between current and voltage phase. They are
 * computed here with a small complex-number helper of the test's own (`cx`) and never read from the engine. Amplitudes
 * of sources and phasors are peak values; RMS is peak / sqrt(2).
 */

const TWO_PI = 2 * Math.PI;
type Cx = { re: number; im: number };
const cx = {
  of: (re: number, im = 0): Cx => ({ re, im }),
  add: (a: Cx, b: Cx): Cx => ({ re: a.re + b.re, im: a.im + b.im }),
  mul: (a: Cx, b: Cx): Cx => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re }),
  div: (a: Cx, b: Cx): Cx => {
    const d = b.re * b.re + b.im * b.im;
    return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
  },
  abs: (a: Cx): number => Math.hypot(a.re, a.im),
  deg: (a: Cx): number => (Math.atan2(a.im, a.re) * 180) / Math.PI,
};

const near = (actual: number, expected: number, relative: number, what: string): void =>
  assert.ok(
    Math.abs(actual - expected) <= relative * Math.abs(expected) + 1e-12,
    `${what}: ${actual} is not ${expected} within ${relative}`,
  );

function ac(elements: ReturnType<typeof R>[], frequencyHz: number): ACSolved {
  const r = solveAC(circuit(...elements), { frequencyHz });
  assert.equal(
    r.status,
    'ok',
    r.status === 'failed' ? r.diagnostics.map((d) => d.message).join('; ') : '',
  );
  return r as ACSolved;
}

describe('series RLC: R = 10 Ω, L = 10 mH, C = 1 µF, 1 V peak', () => {
  const Rv = 10;
  const Lv = 10e-3;
  const Cv = 1e-6;
  // f0 = 1 / (2π √(LC)) = 1591.5494 Hz.  Q = (1/R) √(L/C) = (1/10) × 100 = 10.
  const f0 = 1 / (TWO_PI * Math.sqrt(Lv * Cv));
  const Q = (1 / Rv) * Math.sqrt(Lv / Cv);
  const atF = (f: number): ACSolved => {
    const els = [
      VAC('V1', 'a', '0', 1, f),
      R('R1', 'a', 'b', Rv),
      L('L1', 'b', 'c', Lv),
      C('C1', 'c', '0', Cv),
    ];
    return ac(els, f);
  };

  it('H: Q is 10 and f0 is 1591.55 Hz', () => {
    near(Q, 10, 1e-12, 'Q');
    near(f0, 1591.5494309, 1e-9, 'f0');
  });

  it('at resonance the current is V / R = 100 mA in phase with the source, and the capacitor has Q times the source, 90° behind', () => {
    const s = atF(f0);
    const i = s.elements['R1']!;
    // The current into R1's first terminal, as a phasor.
    const current = i.current;
    near(cx.abs(current), 0.1, 1e-9, '|I|');
    assert.ok(Math.abs(cx.deg(current)) < 1e-6, `phase ${cx.deg(current)}`);
    const vc = s.nodeVoltages['c']!;
    near(cx.abs(vc), Q * 1, 1e-9, '|Vc|');
    near(cx.deg(vc), -90, 1e-9, 'phase of Vc');
  });

  it('at f0 × (√(1 + 1/(4Q²)) ± 1/(2Q)) the current is I0 / √2, and the phase is ±45°', () => {
    const half = Math.sqrt(1 + 1 / (4 * Q * Q));
    const lower = f0 * (half - 1 / (2 * Q));
    const upper = f0 * (half + 1 / (2 * Q));
    for (const [f, sign] of [
      [lower, 1],
      [upper, -1],
    ] as const) {
      const s = atF(f);
      const current = s.elements['R1']!.current;
      near(cx.abs(current), 0.1 / Math.SQRT2, 1e-9, `|I| at ${f}`);
      near(cx.deg(current), sign * 45, 1e-7, `phase at ${f}`);
    }
    // The bandwidth between them is f0 / Q.
    near(upper - lower, f0 / Q, 1e-9, 'bandwidth');
  });

  it('every frequency from 10 Hz to 1 MHz gives |I| = V / sqrt(R² + (ωL - 1/ωC)²) and its phase', () => {
    for (const f of [10, 100, 1000, 1591.5494, 5000, 1e5, 1e6]) {
      const w = TWO_PI * f;
      const z = cx.of(Rv, w * Lv - 1 / (w * Cv));
      const expected = cx.div(cx.of(1), z);
      const current = atF(f).elements['R1']!.current;
      near(cx.abs(current), cx.abs(expected), 1e-9, `|I| at ${f}`);
      assert.ok(Math.abs(cx.deg(current) - cx.deg(expected)) < 1e-6, `phase at ${f}`);
    }
  });
});

describe('first-order responses', () => {
  it('RC low-pass at its corner: −3.0103 dB and −45°; RL high-pass at its corner: −3.0103 dB and +45°', () => {
    const R1 = 1590;
    const C1 = 100e-9;
    const fc = 1 / (TWO_PI * R1 * C1);
    const rc = ac([VAC('V1', 'a', '0', 1, fc), R('R1', 'a', 'b', R1), C('C1', 'b', '0', C1)], fc);
    near(20 * Math.log10(cx.abs(rc.nodeVoltages['b']!)), -3.0103, 1e-4, 'dB');
    near(cx.deg(rc.nodeVoltages['b']!), -45, 1e-9, 'phase');
    const L1 = 1;
    const R2 = 100;
    const fl = R2 / (TWO_PI * L1);
    const rl = ac([VAC('V1', 'a', '0', 1, fl), L('L1', 'a', 'b', L1), R('R2', 'b', '0', R2)], fl);
    // Output across the inductor: V(a) - V(b) is the source minus the resistor voltage; the high-pass output is the inductor's.
    const vl = { re: 1 - rl.nodeVoltages['b']!.re, im: -rl.nodeVoltages['b']!.im };
    near(20 * Math.log10(cx.abs(vl)), -3.0103, 1e-3, 'dB');
    near(cx.deg(vl), 45, 1e-7, 'phase');
  });

  it('the current in a series R-L lags the voltage by atan(ωL/R), and RMS is peak / √2', () => {
    const w = TWO_PI * 50;
    const s = ac([VAC('V1', 'a', '0', 10, 50), R('R1', 'a', 'b', 20), L('L1', 'b', '0', 0.1)], 50);
    const current = s.elements['R1']!.current;
    const lag = Math.atan((w * 0.1) / 20);
    near(cx.deg(current), (-lag * 180) / Math.PI, 1e-9, 'phase of I');
    // |I| peak = 10 / √(20² + (ωL)²); RMS is that over √2.
    const peak = 10 / Math.hypot(20, w * 0.1);
    near(cx.abs(current), peak, 1e-9, '|I| peak');
    near(cx.abs(current) / Math.SQRT2, peak / Math.SQRT2, 1e-12, 'I rms');
    // Active power in R is I_rms² R = 0.5 |I|² R.
    near(s.totals.activeAbsorbed, 0.5 * peak * peak * 20, 1e-9, 'P');
  });
});

describe('parallel RLC driven by a current source: R = 1 kΩ, L = 1 mH, C = 10 µF, 1 mA peak', () => {
  const Rv = 1000;
  const Lv = 1e-3;
  const Cv = 10e-6;
  const f0 = 1 / (TWO_PI * Math.sqrt(Lv * Cv));
  const at = (f: number): ACSolved =>
    ac(
      [
        IAC('I1', '0', 'a', 1e-3, f),
        R('R1', 'a', '0', Rv),
        L('L1', 'a', '0', Lv),
        C('C1', 'a', '0', Cv),
      ],
      f,
    );

  it('at f0 = 1591.55 Hz the impedance is R, so V = I R = 1 V, in phase', () => {
    const v = at(f0).nodeVoltages['a']!;
    near(cx.abs(v), 1, 1e-6, '|V|');
    assert.ok(Math.abs(cx.deg(v)) < 1e-4);
  });

  it('away from f0 the admittance is G + j(ωC - 1/ωL), for every frequency tried', () => {
    for (const f of [100, 500, 1000, 3000, 10000]) {
      const w = TWO_PI * f;
      const y = cx.of(1 / Rv, w * Cv - 1 / (w * Lv));
      const expected = cx.div(cx.of(1e-3), y);
      const v = at(f).nodeVoltages['a']!;
      near(cx.abs(v), cx.abs(expected), 1e-9, `|V| at ${f}`);
      assert.ok(Math.abs(cx.deg(v) - cx.deg(expected)) < 1e-6, `phase at ${f}`);
    }
  });
});

describe('frequency response and extremes', () => {
  it('a Bode sweep of an RC low-pass over 6 decades is within 1e-9 of 20 log10 |H| at every point, and finds the cutoff at 1 / (2πRC)', () => {
    const R1 = 1000;
    const C1 = 1e-6;
    const r = solveACSweep(
      circuit(VAC('V1', 'a', '0', 1, 1000), R('R1', 'a', 'b', R1), C('C1', 'b', '0', C1)),
      {
        input: 'V1',
        output: { kind: 'voltage', positive: 'b' },
        startHz: 0.1,
        stopHz: 1e5,
        points: 61,
        spacing: 'log',
      },
    );
    assert.equal(r.status, 'ok');
    const s = r as ACSweepSolved;
    for (const p of s.points) {
      const w = TWO_PI * p.frequencyHz;
      const h = cx.div(cx.of(1), cx.of(1, w * R1 * C1));
      near(p.magnitude, cx.abs(h), 1e-9, `|H| at ${p.frequencyHz}`);
    }
    const fc = 1 / (TWO_PI * R1 * C1);
    assert.equal(s.cutoffs.length, 1);
    near(s.cutoffs[0]!.frequencyHz, fc, 1e-4, 'cutoff');
  });

  it('a very low (1 mHz) and a very high (1 GHz) frequency stay finite and follow the formula', () => {
    for (const f of [1e-3, 1e9]) {
      const r = solveAC(
        circuit(VAC('V1', 'a', '0', 1, f), R('R1', 'a', 'b', 1000), C('C1', 'b', '0', 1e-9)),
        {
          frequencyHz: f,
        },
      );
      assert.equal(r.status, 'ok');
      const s = r as ACSolved;
      for (const v of Object.values(s.nodeVoltages))
        assert.ok(Number.isFinite(v.re) && Number.isFinite(v.im));
      // At 1 mHz the capacitor is open (|V(b)| = 1); at 1 GHz it is nearly a short (|V(b)| = 1 / (ωRC)).
      const expected = 1 / Math.hypot(1, TWO_PI * f * 1000 * 1e-9);
      near(cx.abs(s.nodeVoltages['b']!), expected, 1e-6, `|V(b)| at ${f}`);
    }
  });
});

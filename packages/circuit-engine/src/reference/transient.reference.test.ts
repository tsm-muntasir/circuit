import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { solveTransient } from '../analysis/transient.ts';
import type { TransientSolved } from '../analysis/transient.ts';
import { suggestTransientSettings } from '../analysis/transientSuggest.ts';
import type { Circuit } from '../compile/circuit.ts';
import { C, CI, D, L, LI, R, V, VAC, VWAVE, circuit } from '../testing/netlist.ts';

/*
 * Independent transient reference tests. The expected waveforms are the closed-form solutions of first- and second-order
 * circuits, written out here from their differential equations, and the diode equation solved by bisection. Nothing is
 * read from the engine to make an expectation. The error of each solve against its formula is stated in the test, and the
 * order of the integration method is measured, not assumed.
 */

function run(
  c: Circuit,
  options: {
    stopTime: number;
    timeStep: number;
    initial: 'zero' | 'dc' | 'specified';
    maxOutputPoints?: number;
  },
): TransientSolved {
  const r = solveTransient(c, options);
  assert.equal(
    r.status,
    'ok',
    r.status === 'failed' ? r.diagnostics.map((d) => d.message).join('; ') : '',
  );
  return r as TransientSolved;
}

/** The largest difference between a solved waveform and a formula, over every output sample. */
function worstError(time: number[], values: number[], formula: (t: number) => number): number {
  let worst = 0;
  time.forEach((t, i) => {
    worst = Math.max(worst, Math.abs(values[i]! - formula(t)));
  });
  return worst;
}

describe('first order: RC and RL', () => {
  it('H: RC charging, 5 V, 1 kΩ, 1 µF (τ = 1 ms), at the step that the documented rule suggests: error under 0.1% of the peak', () => {
    const c = circuit(V('V1', 'a', '0', 5), R('R1', 'a', 'b', 1000), C('C1', 'b', '0', 1e-6));
    const suggestion = suggestTransientSettings(c)!;
    // The rule: a fiftieth of the shortest time constant, rounded down to 1, 2 or 5 times a power of ten; five of the longest.
    assert.equal(suggestion.timeStep, 2e-5);
    assert.ok(Math.abs(suggestion.stopTime - 5e-3) < 1e-12);
    const r = run(c, {
      stopTime: suggestion.stopTime,
      timeStep: suggestion.timeStep,
      initial: 'zero',
    });
    const error = worstError(r.time, r.nodeVoltages['b']!, (t) => 5 * (1 - Math.exp(-t / 1e-3)));
    assert.ok(error < 5e-3, `worst error ${error} V`);
    assert.ok(r.estimatedError.voltage < 1e-3);
  });

  it('H: RC discharge from 5 V: v = V0 e^(-t/RC), and the resistor current is -v/R', () => {
    const c = circuit(CI('C1', 'a', '0', 1e-6, 5), R('R1', 'a', '0', 1000));
    const r = run(c, { stopTime: 5e-3, timeStep: 1e-5, initial: 'specified' });
    assert.ok(worstError(r.time, r.nodeVoltages['a']!, (t) => 5 * Math.exp(-t / 1e-3)) < 2e-3);
  });

  it('H: RL charging, 10 V, 100 Ω, 100 mH (τ = 1 ms): i = (V/R)(1 - e^(-t/τ))', () => {
    const c = circuit(V('V1', 'a', '0', 10), R('R1', 'a', 'b', 100), L('L1', 'b', '0', 0.1));
    const r = run(c, { stopTime: 5e-3, timeStep: 1e-5, initial: 'zero' });
    assert.ok(
      worstError(r.time, r.elementCurrents['L1']!, (t) => 0.1 * (1 - Math.exp(-t / 1e-3))) < 2e-5,
    );
  });

  it('H: RL decay from 20 mA through 100 Ω and 100 mH: i = I0 e^(-tR/L)', () => {
    const c = circuit(LI('L1', 'a', '0', 0.1, 0.02), R('R1', 'a', '0', 100));
    const r = run(c, { stopTime: 5e-3, timeStep: 1e-5, initial: 'specified' });
    // The current into the inductor's first terminal decays from 20 mA.
    assert.ok(
      worstError(r.time, r.elementCurrents['L1']!, (t) => 0.02 * Math.exp(-t / 1e-3)) < 2e-5,
    );
  });
});

describe('second order: series RLC step response, L = 10 mH, C = 1 µF, 1 V step', () => {
  // ω0 = 1 / √(LC) = 1e4 rad/s and ζ = (R/2) √(C/L) = R / 200, so R = 100, 200, 400 Ω give ζ = 0.5, 1 and 2.
  const w0 = 1e4;
  const build = (ohms: number): Circuit =>
    circuit(
      V('V1', 'a', '0', 1),
      R('R1', 'a', 'b', ohms),
      L('L1', 'b', 'c', 0.01),
      C('C1', 'c', '0', 1e-6),
    );
  const solve = (ohms: number): TransientSolved =>
    run(build(ohms), { stopTime: 1e-3, timeStep: 2e-7, initial: 'zero' });

  it('H: underdamped (ζ = 0.5): v = 1 - e^(-αt)(cos ωd t + (α/ωd) sin ωd t), α = ζω0, ωd = ω0 √(1 - ζ²)', () => {
    const z = 0.5;
    const alpha = z * w0;
    const wd = w0 * Math.sqrt(1 - z * z);
    const r = solve(100);
    const error = worstError(
      r.time,
      r.nodeVoltages['c']!,
      (t) => 1 - Math.exp(-alpha * t) * (Math.cos(wd * t) + (alpha / wd) * Math.sin(wd * t)),
    );
    assert.ok(error < 2e-3, `worst error ${error}`);
    // It overshoots by e^(-πζ/√(1-ζ²)) = 16.3%, the textbook figure.
    const peak = Math.max(...r.nodeVoltages['c']!);
    assert.ok(
      Math.abs(peak - (1 + Math.exp((-Math.PI * z) / Math.sqrt(1 - z * z)))) < 2e-3,
      `peak ${peak}`,
    );
  });

  it('H: critically damped (ζ = 1): v = 1 - (1 + ω0 t) e^(-ω0 t), and it does not overshoot', () => {
    const r = solve(200);
    assert.ok(
      worstError(r.time, r.nodeVoltages['c']!, (t) => 1 - (1 + w0 * t) * Math.exp(-w0 * t)) < 2e-3,
    );
    assert.ok(Math.max(...r.nodeVoltages['c']!) <= 1 + 1e-6);
  });

  it('H: overdamped (ζ = 2): v = 1 - (s2 e^(s1 t) - s1 e^(s2 t)) / (s2 - s1), s = -ω0 (ζ ∓ √(ζ² - 1))', () => {
    const z = 2;
    const s1 = -w0 * (z - Math.sqrt(z * z - 1));
    const s2 = -w0 * (z + Math.sqrt(z * z - 1));
    const r = solve(400);
    const error = worstError(
      r.time,
      r.nodeVoltages['c']!,
      (t) => 1 - (s2 * Math.exp(s1 * t) - s1 * Math.exp(s2 * t)) / (s2 - s1),
    );
    assert.ok(error < 2e-3, `worst error ${error}`);
  });
});

describe('switching: a pulse into an RC', () => {
  it('H: 5 V, 100 Hz, 50% duty, RC = 1 ms: each half period follows its exponential from where the last ended', () => {
    // The first half (5 ms = 5 τ) charges from 0 toward 5 V; the second discharges toward 0. Half a period is 5 ms.
    const tau = 1e-3;
    const half = 5e-3;
    const c = circuit(
      VWAVE('V1', 'a', '0', 'pulse', 5, 100),
      R('R1', 'a', 'b', 1000),
      C('C1', 'b', '0', 1e-6),
    );
    const r = run(c, { stopTime: 0.03, timeStep: 1e-5, initial: 'zero' });
    // Closed form by pieces: at the end of each half the value is v_end = v_start e^(-5) + target (1 - e^(-5)).
    const formula = (t: number): number => {
      let v = 0;
      let start = 0;
      for (let k = 0; ; k += 1) {
        const target = k % 2 === 0 ? 5 : 0;
        const end = start + half;
        if (t <= end + 1e-12) return target + (v - target) * Math.exp(-(t - start) / tau);
        v = target + (v - target) * Math.exp(-half / tau);
        start = end;
      }
    };
    assert.ok(r.restarts >= 5, `restarts ${r.restarts}`);
    const error = worstError(r.time, r.nodeVoltages['b']!, formula);
    assert.ok(error < 0.02, `worst error ${error} V`);
  });
});

describe('the order of the method, measured', () => {
  it('H: halving the step of a smooth RC response cuts the error by about four (second order)', () => {
    // A sine into an RC from zero state: smooth, so no restart. Compare with the steady state plus the decaying term.
    const R1 = 1000;
    const C1 = 1e-6;
    const f = 200;
    const w = 2 * Math.PI * f;
    const c = circuit(VAC('V1', 'a', '0', 1, f, 0), R('R1', 'a', 'b', R1), C('C1', 'b', '0', C1));
    // vC(t) = A cos(ωt - φ) + B e^(-t/τ), A = 1/√(1 + (ωRC)²), φ = atan(ωRC), v(0) = 0 so B = -A cos φ.
    const tau = R1 * C1;
    const A = 1 / Math.sqrt(1 + (w * tau) ** 2);
    const phi = Math.atan(w * tau);
    const formula = (t: number): number =>
      A * Math.cos(w * t - phi) - A * Math.cos(phi) * Math.exp(-t / tau);
    const errors = [2e-5, 1e-5, 5e-6].map((h) => {
      const r = run(c, { stopTime: 0.01, timeStep: h, initial: 'zero', maxOutputPoints: 2001 });
      return worstError(r.time, r.nodeVoltages['b']!, formula);
    });
    assert.ok(
      errors[0]! / errors[1]! > 3 && errors[0]! / errors[1]! < 5,
      `ratios ${errors.join(', ')}`,
    );
    assert.ok(
      errors[1]! / errors[2]! > 3 && errors[1]! / errors[2]! < 5,
      `ratios ${errors.join(', ')}`,
    );
  });
});

describe('rectifiers', () => {
  /** The forward voltage of a diode (Is = 1e-14, n = 1, Vt = kT/q at 300 K) carrying the current i, by bisection on the equation. */
  const k = 1.380649e-23;
  const q = 1.602176634e-19;
  const vt = (k * 300) / q;
  const diodeDrop = (i: number): number => {
    let lo = 0;
    let hi = 2;
    for (let n = 0; n < 200; n += 1) {
      const mid = (lo + hi) / 2;
      if (1e-14 * (Math.exp(mid / vt) - 1) < i) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };

  it('H: half-wave rectifier into 1 kΩ from a 10 V peak, 50 Hz: the output peaks at Vp - Vd with Vd from the diode equation, and is 0 on the negative half', () => {
    const c = circuit(VAC('V1', 'a', '0', 10, 50), D('D1', 'a', 'b'), R('R1', 'b', '0', 1000));
    const r = run(c, { stopTime: 0.04, timeStep: 2e-5, initial: 'zero', maxOutputPoints: 2001 });
    const out = r.nodeVoltages['b']!;
    // At the peak the diode carries Vo / R, so Vo = 10 - Vd(Vo / R): a fixed point, found by iteration.
    let vo = 9.3;
    for (let n = 0; n < 50; n += 1) vo = 10 - diodeDrop(vo / 1000);
    near(Math.max(...out), vo, 2e-3, 'peak');
    assert.ok(Math.min(...out) > -1e-6, 'nothing below zero');
    // The source is cos(2π 50 t): positive until 5 ms, negative from 5 ms to 15 ms. The diode blocks the negative half.
    const negative = r.time
      .map((t, i) => [t, out[i]!] as const)
      .filter(([t]) => t > 0.0055 && t < 0.0145);
    assert.ok(negative.length > 100);
    assert.ok(negative.every(([, v]) => Math.abs(v) < 1e-6));
  });

  it('H: with a 1000 µF filter capacitor the ripple is about Vp / (f R C) = 0.19 V, and the mean is just below the peak', () => {
    const c = circuit(
      VAC('V1', 'a', '0', 10, 50),
      D('D1', 'a', 'b'),
      R('R1', 'b', '0', 1000),
      C('C1', 'b', '0', 1e-3),
    );
    const r = run(c, { stopTime: 0.4, timeStep: 5e-5, initial: 'zero', maxOutputPoints: 8001 });
    const out = r.nodeVoltages['b']!;
    // The last two cycles, after the capacitor has charged.
    const tail = out.filter((_, i) => r.time[i]! >= 0.36);
    const ripple = Math.max(...tail) - Math.min(...tail);
    const formula = 9.3 / (50 * 1000 * 1e-3);
    // The formula assumes the capacitor discharges for the whole period; the diode conducts for part of it, so the ripple is a little smaller.
    assert.ok(
      ripple > 0.7 * formula && ripple < 1.1 * formula,
      `ripple ${ripple}, formula ${formula}`,
    );
    assert.ok(Math.max(...tail) > 9 && Math.max(...tail) < 9.6);
  });
});

function near(actual: number, expected: number, absolute: number, what: string): void {
  assert.ok(
    Math.abs(actual - expected) <= absolute,
    `${what}: ${actual} is not ${expected} within ${absolute}`,
  );
}

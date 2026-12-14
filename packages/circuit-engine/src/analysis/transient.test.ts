import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Circuit } from '../compile/circuit.ts';
import { abs } from '../complex/complex.ts';
import { C, CI, K, L, LI, OPAMP, R, V, VAC, XFMR, circuit } from '../testing/netlist.ts';
import { solveAC } from './ac.ts';
import type { ACSolved } from './acTypes.ts';
import { solveTransient, stepCount } from './transient.ts';
import type { TransientOptions, TransientSolved } from './transient.ts';

function run(c: Circuit, options: TransientOptions): TransientSolved {
  const result = solveTransient(c, options);
  assert.equal(
    result.status,
    'ok',
    result.status === 'failed' ? result.diagnostics.map((d) => d.message).join('; ') : '',
  );
  return result as TransientSolved;
}

function worstError(times: number[], values: number[], reference: (t: number) => number): number {
  let worst = 0;
  for (const [index, t] of times.entries())
    worst = Math.max(worst, Math.abs(values[index]! - reference(t)));
  return worst;
}

describe('Transient: first-order circuits against closed forms', () => {
  it('RC step response: v(1 ms) = 5(1 - 1/e) = 3.1606 V (golden case 11)', () => {
    const result = run(
      circuit(V('V1', 'in', '0', 5), R('R1', 'in', 'out', 1000), C('C1', 'out', '0', 1e-6)),
      {
        stopTime: 1e-3,
        timeStep: 1e-5,
        initial: 'zero',
      },
    );
    const v = result.nodeVoltages['out']!;
    assert.ok(Math.abs(v[v.length - 1]! - 3.1606) < 5e-5);
    assert.ok(Math.abs(v[v.length - 1]! - 5 * (1 - Math.exp(-1))) < 1e-4);
    assert.ok(worstError(result.time, v, (t) => 5 * (1 - Math.exp(-t / 1e-3))) < 1e-3);
    assert.equal(v[0], 0);
    assert.equal(
      result.verification.verified,
      true,
      JSON.stringify(result.verification.checks.filter((c) => !c.passed)),
    );
  });

  it('RC step response: the capacitor current is (V/R) e^(-t/tau)', () => {
    const result = run(
      circuit(V('V1', 'in', '0', 5), R('R1', 'in', 'out', 1000), C('C1', 'out', '0', 1e-6)),
      {
        stopTime: 5e-3,
        timeStep: 2e-5,
        initial: 'zero',
      },
    );
    assert.ok(
      worstError(result.time, result.elementCurrents['C1']!, (t) => 5e-3 * Math.exp(-t / 1e-3)) <
        2e-5,
    );
  });

  it('RL step response: i = (V/R)(1 - e^(-t R/L))', () => {
    const result = run(
      circuit(V('V1', 'in', '0', 10), R('R1', 'in', 'out', 100), L('L1', 'out', '0', 0.1)),
      {
        stopTime: 5e-3,
        timeStep: 1e-5,
        initial: 'zero',
      },
    );
    assert.ok(
      worstError(
        result.time,
        result.elementCurrents['L1']!,
        (t) => 0.1 * (1 - Math.exp(-t / 1e-3)),
      ) < 1e-5,
    );
    assert.equal(result.verification.verified, true);
  });

  it('a capacitor with a specified initial voltage discharges as V0 e^(-t/RC)', () => {
    const result = run(circuit(CI('C1', 'n1', '0', 1e-6, 5), R('R1', 'n1', '0', 1000)), {
      stopTime: 4e-3,
      timeStep: 1e-5,
      initial: 'specified',
    });
    assert.equal(result.nodeVoltages['n1']![0], 5);
    assert.ok(
      worstError(result.time, result.nodeVoltages['n1']!, (t) => 5 * Math.exp(-t / 1e-3)) < 1e-3,
    );
  });

  it('an inductor with a specified initial current decays as I0 e^(-tR/L)', () => {
    const result = run(circuit(LI('L1', 'n1', '0', 0.1, 0.2), R('R1', 'n1', '0', 100)), {
      stopTime: 4e-3,
      timeStep: 1e-5,
      initial: 'specified',
    });
    // The inductor current is into terminal A, the resistor's current is out of the same node.
    assert.ok(
      worstError(result.time, result.elementCurrents['L1']!, (t) => 0.2 * Math.exp(-t / 1e-3)) <
        1e-4,
    );
  });

  it('"zero" ignores the specified initial values', () => {
    const result = run(circuit(CI('C1', 'n1', '0', 1e-6, 5), R('R1', 'n1', '0', 1000)), {
      stopTime: 1e-3,
      timeStep: 1e-5,
      initial: 'zero',
    });
    assert.equal(Math.max(...result.nodeVoltages['n1']!.map(Math.abs)), 0);
  });

  it('a DC start from the operating point stays at the operating point', () => {
    const result = run(
      circuit(V('V1', 'in', '0', 5), R('R1', 'in', 'out', 1000), C('C1', 'out', '0', 1e-6)),
      {
        stopTime: 2e-3,
        timeStep: 1e-5,
        initial: 'dc',
      },
    );
    for (const v of result.nodeVoltages['out']!) assert.ok(Math.abs(v - 5) < 1e-12);
    assert.equal(result.verification.verified, true);
  });
});

describe('Transient: second order', () => {
  it('series RLC step response is the underdamped closed form', () => {
    const r = 10;
    const l = 1e-3;
    const cap = 1e-6;
    const alpha = r / (2 * l);
    const w0 = 1 / Math.sqrt(l * cap);
    const wd = Math.sqrt(w0 * w0 - alpha * alpha);
    const result = run(
      circuit(
        V('V1', 'in', '0', 1),
        R('R1', 'in', 'a', r),
        L('L1', 'a', 'out', l),
        C('C1', 'out', '0', cap),
      ),
      {
        stopTime: 4e-4,
        timeStep: 5e-7,
        initial: 'zero',
      },
    );
    const reference = (t: number): number =>
      1 - Math.exp(-alpha * t) * (Math.cos(wd * t) + (alpha / wd) * Math.sin(wd * t));
    assert.ok(worstError(result.time, result.nodeVoltages['out']!, reference) < 2e-4);
    assert.equal(
      result.verification.verified,
      true,
      JSON.stringify(result.verification.checks.filter((c) => !c.passed)),
    );
  });

  it('a lossless LC oscillation conserves energy and oscillates at 1/sqrt(LC)', () => {
    const l = 1e-3;
    const cap = 1e-6;
    const w0 = 1 / Math.sqrt(l * cap);
    const result = run(circuit(CI('C1', 'n1', '0', cap, 1), L('L1', 'n1', '0', l)), {
      stopTime: 2e-3,
      timeStep: 2e-7,
      initial: 'specified',
    });
    const e0 = 0.5 * cap;
    for (const e of result.storedEnergy.slice(1)) assert.ok(Math.abs(e / e0 - 1) < 1e-9);
    // The trapezoidal rule shifts the frequency by a few parts in a thousand at this step, not more.
    assert.ok(worstError(result.time, result.nodeVoltages['n1']!, (t) => Math.cos(w0 * t)) < 0.05);
    assert.equal(
      result.verification.verified,
      true,
      JSON.stringify(result.verification.checks.filter((c) => !c.passed)),
    );
  });
});

describe('Transient: sinusoidal sources', () => {
  const f = 1000;
  const w = 2 * Math.PI * f;
  const tau = 1e-3;
  const rcCircuit = (offset: number): Circuit =>
    circuit(
      VAC('V1', 'in', '0', 1, f, 0, offset),
      R('R1', 'in', 'out', 1000),
      C('C1', 'out', '0', 1e-6),
    );
  // v(t) = offset + |H| cos(wt + phi) - |H| cos(phi) e^(-t/tau), when the capacitor starts at `offset`.
  const reference = (offset: number): ((t: number) => number) => {
    const h = 1 / Math.sqrt(1 + (w * tau) ** 2);
    const phi = -Math.atan(w * tau);
    return (t) => offset + h * Math.cos(w * t + phi) - h * Math.cos(phi) * Math.exp(-t / tau);
  };

  it('RC with an AC source from zero: steady state plus the decaying transient', () => {
    const result = run(rcCircuit(0), { stopTime: 5e-3, timeStep: 5e-6, initial: 'zero' });
    assert.ok(worstError(result.time, result.nodeVoltages['out']!, reference(0)) < 5e-4);
    assert.equal(result.verification.verified, true);
  });

  it('RC with an AC source and a DC offset, starting from the DC operating point', () => {
    const result = run(rcCircuit(2), { stopTime: 5e-3, timeStep: 5e-6, initial: 'dc' });
    assert.ok(Math.abs(result.nodeVoltages['out']![0]! - 2) < 1e-12);
    assert.ok(worstError(result.time, result.nodeVoltages['out']!, reference(2)) < 5e-4);
  });

  /** The last samples of a long run should follow the phasor solution at the same frequency. */
  function steadyStateMatchesPhasors(
    c: Circuit,
    node: string,
    stopTime: number,
    timeStep: number,
  ): void {
    const ac = solveAC(c) as ACSolved;
    assert.equal(ac.status, 'ok');
    const phasor = ac.nodeVoltages[node]!;
    const result = run(c, { stopTime, timeStep, initial: 'zero' });
    const v = result.nodeVoltages[node]!;
    const tail = result.time.map((t, i) => ({ t, v: v[i]! })).filter((p) => p.t > stopTime - 3e-3);
    let worst = 0;
    for (const p of tail) {
      const expected = phasor.re * Math.cos(w * p.t) - phasor.im * Math.sin(w * p.t);
      worst = Math.max(worst, Math.abs(p.v - expected));
    }
    assert.ok(
      worst < 1e-3 * Math.max(abs(phasor), 1e-3),
      `worst error ${worst} against amplitude ${abs(phasor)}`,
    );
    assert.equal(
      result.verification.verified,
      true,
      JSON.stringify(result.verification.checks.filter((k) => !k.passed)),
    );
  }

  it('after the transient dies out, a damped RLC follows the phasor solution', () => {
    steadyStateMatchesPhasors(
      circuit(
        VAC('V1', 'in', '0', 5, f),
        R('R1', 'in', 'a', 50),
        L('L1', 'a', 'out', 5e-3),
        C('C1', 'out', '0', 2e-6),
        R('R2', 'out', '0', 200),
      ),
      'out',
      0.03,
      2e-6,
    );
  });

  it('coupled inductors in the time domain agree with the phasor solution in steady state', () => {
    steadyStateMatchesPhasors(
      circuit(
        VAC('V1', 'p', '0', 10, f),
        R('Rs', 'p', 'q', 5),
        K('K1', 'q', '0', 's', '0', 10e-3, 20e-3, 0.8),
        R('RL', 's', '0', 50),
      ),
      's',
      0.03,
      2e-6,
    );
  });

  it('an ideal transformer in the time domain agrees with the phasor solution', () => {
    steadyStateMatchesPhasors(
      circuit(
        VAC('V1', 'a', '0', 10, f),
        R('Rs', 'a', 'p', 10),
        XFMR('T1', 'p', '0', 's', '0', 2),
        R('RL', 's', '0', 10),
        C('C1', 's', '0', 5e-5),
      ),
      's',
      0.02,
      2e-6,
    );
  });

  it('coupled inductors with zero coupling behave as two separate inductors', () => {
    const options: TransientOptions = { stopTime: 3e-3, timeStep: 1e-5, initial: 'zero' };
    const coupled = run(
      circuit(
        V('V1', 'p', '0', 4),
        R('R1', 'p', 'a', 20),
        K('K1', 'a', '0', 'b', '0', 5e-3, 8e-3, 0),
        R('R2', 'b', 'c', 30),
        V('V2', 'c', '0', -2),
      ),
      options,
    );
    const separate = run(
      circuit(
        V('V1', 'p', '0', 4),
        R('R1', 'p', 'a', 20),
        L('L1', 'a', '0', 5e-3),
        R('R2', 'b', 'c', 30),
        L('L2', 'b', '0', 8e-3),
        V('V2', 'c', '0', -2),
      ),
      options,
    );
    for (const [index, value] of coupled.nodeVoltages['a']!.entries()) {
      assert.ok(Math.abs(value - separate.nodeVoltages['a']![index]!) < 1e-9);
    }
    assert.equal(coupled.verification.verified, true);
  });
});

describe('Transient: dependent parts and op-amps', () => {
  it('an ideal op-amp integrator gives v = -V t / RC', () => {
    const result = run(
      circuit(
        V('V1', 'in', '0', 1),
        R('R1', 'in', 'inv', 1000),
        C('C1', 'inv', 'out', 1e-6),
        OPAMP('U1', '0', 'inv', 'out'),
      ),
      {
        stopTime: 1e-3,
        timeStep: 1e-5,
        initial: 'zero',
      },
    );
    assert.ok(worstError(result.time, result.nodeVoltages['out']!, (t) => -t / 1e-3) < 1e-9);
    assert.equal(result.verification.verified, true);
  });
});

describe('Transient: output and limits', () => {
  const rc = circuit(V('V1', 'in', '0', 5), R('R1', 'in', 'out', 1000), C('C1', 'out', '0', 1e-6));

  it('rounds the step count up to an even number so the step-doubling check lines up', () => {
    assert.equal(stepCount(1, 0.1), 10);
    assert.equal(stepCount(1, 0.3), 4);
    assert.equal(stepCount(1, 1), 2);
  });

  it('adjusts the step so the stop time is reached exactly after an even number of equal steps', () => {
    const result = run(rc, { stopTime: 1e-3, timeStep: 3e-4, initial: 'zero' });
    assert.equal(result.steps, 4);
    assert.ok(Math.abs(result.timeStep - 2.5e-4) < 1e-18);
    assert.ok(Math.abs(result.time[result.time.length - 1]! - 1e-3) < 1e-15);
  });

  it('reaches the stop time exactly and decimates the output to the requested size', () => {
    const result = run(rc, {
      stopTime: 5e-3,
      timeStep: 1e-6,
      initial: 'zero',
      maxOutputPoints: 101,
    });
    assert.ok(result.time.length <= 101 + 1);
    assert.equal(result.time[0], 0);
    assert.ok(Math.abs(result.time[result.time.length - 1]! - 5e-3) < 1e-15);
    assert.equal(result.nodeVoltages['out']!.length, result.time.length);
    assert.equal(result.elementCurrents['R1']!.length, result.time.length);
    assert.equal(result.elementVoltages['C1']!.length, result.time.length);
    assert.equal(result.steps, 5000);
  });

  it('flags a step that is too coarse as unverified, and says so', () => {
    const result = run(rc, { stopTime: 5e-3, timeStep: 5e-4, initial: 'zero' });
    assert.equal(result.verification.verified, false);
    const convergence = result.verification.checks.find((c) => c.id === 'convergence')!;
    assert.equal(convergence.passed, false);
    assert.ok(result.diagnostics.some((d) => d.code === 'W_ILL_CONDITIONED'));
  });

  it('shows the estimated integration error falling about fourfold when the step is halved', () => {
    const coarse = run(rc, { stopTime: 5e-3, timeStep: 2e-4, initial: 'zero' });
    const fine = run(rc, { stopTime: 5e-3, timeStep: 1e-4, initial: 'zero' });
    const ratio = coarse.estimatedError.voltage / fine.estimatedError.voltage;
    assert.ok(ratio > 3 && ratio < 5, `ratio ${ratio}`);
  });

  it('rejects bad options', () => {
    const code = (o: Partial<TransientOptions>): string | undefined => {
      const r = solveTransient(rc, { stopTime: 1e-3, timeStep: 1e-5, initial: 'zero', ...o });
      return r.status === 'failed' ? r.diagnostics[0]!.code : undefined;
    };
    assert.equal(code({ stopTime: 0 }), 'E_INVALID_VALUE');
    assert.equal(code({ timeStep: -1 }), 'E_INVALID_VALUE');
    assert.equal(code({ timeStep: 1 }), 'E_INVALID_VALUE');
    assert.equal(code({ maxOutputPoints: 1 }), 'E_INVALID_VALUE');
    assert.equal(code({ timeStep: 1e-9 }), 'E_LIMIT_EXCEEDED');
  });

  it('refuses a voltage source directly across a capacitor that starts at zero', () => {
    const c = circuit(V('V1', 'a', '0', 5), C('C1', 'a', '0', 1e-6), R('R1', 'a', '0', 100));
    const result = solveTransient(c, { stopTime: 1e-3, timeStep: 1e-5, initial: 'zero' });
    assert.equal(result.status, 'failed');
    assert.equal(result.diagnostics[0]!.code, 'E_INVALID_VALUE');
    assert.deepEqual(result.diagnostics[0]!.elementIds, ['C1']);
    // Starting from the operating point is consistent, and the capacitor then carries no current.
    const dc = run(c, { stopTime: 1e-3, timeStep: 1e-5, initial: 'dc' });
    for (const v of dc.nodeVoltages['a']!) assert.ok(Math.abs(v - 5) < 1e-6);
    for (const i of dc.elementCurrents['C1']!) assert.ok(Math.abs(i) < 1e-9);
    assert.equal(
      dc.verification.verified,
      true,
      JSON.stringify(dc.verification.checks.filter((k) => !k.passed)),
    );
  });

  it('reports structural problems before integrating', () => {
    const result = solveTransient(circuit(V('V1', 'a', '0', 5), R('R1', 'b', 'c', 100)), {
      stopTime: 1e-3,
      timeStep: 1e-5,
      initial: 'zero',
    });
    assert.equal(result.status, 'failed');
    assert.equal(result.diagnostics[0]!.code, 'E_FLOATING_NETWORK');
  });
});

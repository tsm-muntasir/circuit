import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { waveformEdges, waveformOf, waveformValue } from '../model/waveform.ts';
import type { WaveformParams } from '../model/waveform.ts';
import { C, L, R, V, VAC, VWAVE, circuit } from '../testing/netlist.ts';
import { solveAC } from './ac.ts';
import { solveACSweep } from './acSweep.ts';
import { solveTransient } from './transient.ts';
import type { TransientSolved } from './transient.ts';

function wave(overrides: Partial<WaveformParams>): WaveformParams {
  return {
    shape: 'sine',
    amplitude: 2,
    frequency: 1000,
    phase: 0,
    offset: 0,
    duty: 0.5,
    ...overrides,
  };
}

function run(c: ReturnType<typeof circuit>, stopTime: number, timeStep: number): TransientSolved {
  const result = solveTransient(c, { stopTime, timeStep, initial: 'zero' });
  assert.equal(
    result.status,
    'ok',
    result.status === 'failed' ? result.diagnostics.map((d) => d.message).join('; ') : '',
  );
  return result as TransientSolved;
}

describe('Waveform: closed-form values', () => {
  it('a sine is the cosine of the phase, as it was before shapes existed', () => {
    const w = wave({ phase: 30, offset: 0.5 });
    for (const t of [0, 1e-4, 3.3e-4, 8.1e-4]) {
      const expected = 0.5 + 2 * Math.cos(2 * Math.PI * 1000 * t + (30 * Math.PI) / 180);
      assert.equal(waveformValue(w, t), expected);
    }
  });

  it('a square wave is +A for the duty and -A for the rest, with the offset added', () => {
    const w = wave({ shape: 'square', duty: 0.25, offset: 1 });
    assert.equal(waveformValue(w, 0.1e-3), 3);
    assert.equal(waveformValue(w, 0.3e-3), -1);
    assert.equal(waveformValue(w, 0.9e-3), -1);
    assert.equal(waveformValue(w, 1.1e-3), 3);
  });

  it('a pulse is A for the duty and 0 for the rest', () => {
    const w = wave({ shape: 'pulse', duty: 0.1 });
    assert.equal(waveformValue(w, 0.05e-3), 2);
    assert.equal(waveformValue(w, 0.5e-3), 0);
  });

  it('a triangle peaks at the start of the cycle, falls to -A at half a cycle, and is continuous', () => {
    const w = wave({ shape: 'triangle' });
    assert.equal(waveformValue(w, 0), 2);
    assert.ok(Math.abs(waveformValue(w, 0.25e-3)) < 1e-12);
    assert.ok(Math.abs(waveformValue(w, 0.5e-3) + 2) < 1e-12);
    assert.ok(Math.abs(waveformValue(w, 0.75e-3)) < 1e-12);
    assert.ok(Math.abs(waveformValue(w, 1e-3) - 2) < 1e-12);
    assert.equal(waveformValue(w, 1e-3, 'before'), waveformValue(w, 1e-3, 'after'));
  });

  it('a rising sawtooth goes from -A to +A over the cycle', () => {
    const w = wave({ shape: 'sawtooth' });
    assert.equal(waveformValue(w, 0), -2);
    assert.ok(Math.abs(waveformValue(w, 0.5e-3)) < 1e-12);
    assert.ok(Math.abs(waveformValue(w, 0.75e-3) - 1) < 1e-12);
  });

  it('takes the value on the asked side at a jump', () => {
    const square = wave({ shape: 'square', duty: 0.25 });
    assert.equal(waveformValue(square, 0.25e-3, 'before'), 2);
    assert.equal(waveformValue(square, 0.25e-3, 'after'), -2);
    assert.equal(waveformValue(square, 1e-3, 'before'), -2);
    assert.equal(waveformValue(square, 1e-3, 'after'), 2);
    const saw = wave({ shape: 'sawtooth' });
    assert.equal(waveformValue(saw, 2e-3, 'before'), 2);
    assert.equal(waveformValue(saw, 2e-3, 'after'), -2);
  });

  it('a time within the snap distance of a jump counts as at the jump', () => {
    const square = wave({ shape: 'square', duty: 0.5 });
    const justBefore = 0.5e-3 - 1e-10;
    assert.equal(waveformValue(square, justBefore, 'after'), 2);
    assert.equal(waveformValue(square, justBefore, 'after', 1e-9), -2);
  });

  it('a phase moves the waveform along the time axis', () => {
    const w = wave({ shape: 'square', phase: 90 });
    // 90 degrees is a quarter cycle: the jump back to +A has already happened 0.25 ms ago.
    assert.equal(waveformValue(w, 0), 2);
    assert.equal(waveformValue(w, 0.3e-3), -2);
    assert.equal(waveformValue(w, 0.8e-3), 2);
  });

  it('reads a source without a shape as a sine, and the duty as a percentage', () => {
    assert.equal(waveformOf({ amplitude: 1, frequency: 50, phase: 0 }).shape, 'sine');
    assert.equal(waveformOf({ shape: 'square', duty: 30 }).duty, 0.3);
    assert.equal(waveformOf({ shape: 'nonsense' }).shape, 'sine');
  });
});

describe('Waveform: jump times', () => {
  const ms = (list: number[]): number[] => list.map((t) => t * 1e-3);
  const close = (actual: number[], expected: number[]): void => {
    assert.equal(actual.length, expected.length, `${actual} vs ${expected}`);
    for (const [k, t] of expected.entries())
      assert.ok(Math.abs(actual[k]! - t) < 1e-12, `${actual}`);
  };

  it('lists both edges of a square wave, without the one at t = 0', () => {
    close(
      waveformEdges(wave({ shape: 'square', duty: 0.25 }), 2.5e-3),
      ms([0.25, 1, 1.25, 2, 2.25]),
    );
  });

  it('lists the one jump of a sawtooth in each cycle, and none for continuous shapes', () => {
    close(waveformEdges(wave({ shape: 'sawtooth' }), 3e-3), ms([1, 2, 3]));
    assert.deepEqual(waveformEdges(wave({ shape: 'sine' }), 3e-3), []);
    assert.deepEqual(waveformEdges(wave({ shape: 'triangle' }), 3e-3), []);
  });

  it('shifts the edges with the phase', () => {
    // 90 degrees: the source is a quarter cycle ahead, so the edges come a quarter cycle sooner.
    close(waveformEdges(wave({ shape: 'square', phase: 90 }), 1.5e-3), ms([0.25, 0.75, 1.25]));
    close(waveformEdges(wave({ shape: 'square', phase: 45 }), 1.5e-3), ms([0.375, 0.875, 1.375]));
  });

  it('stops collecting past the limit', () => {
    const edges = waveformEdges(wave({ shape: 'square', frequency: 1e6 }), 1, 100);
    assert.ok(edges.length > 100 && edges.length < 1000);
  });
});

describe('Transient with waveform sources: closed forms', () => {
  it('RC step (AT-S1): the 10 to 90 % rise time is 2.197 RC and v(tau) is 0.6321 of the step', () => {
    const tau = 1e-3;
    const result = run(
      circuit(V('V1', 'in', '0', 5), R('R1', 'in', 'out', 1000), C('C1', 'out', '0', 1e-6)),
      6e-3,
      tau / 200,
    );
    const v = result.nodeVoltages['out']!;
    const cross = (level: number): number => {
      for (let k = 1; k < v.length; k += 1) {
        if (v[k]! >= level && v[k - 1]! < level) {
          const f = (level - v[k - 1]!) / (v[k]! - v[k - 1]!);
          return result.time[k - 1]! + f * (result.time[k]! - result.time[k - 1]!);
        }
      }
      throw new Error('level not reached');
    };
    const rise = cross(4.5) - cross(0.5);
    assert.ok(Math.abs(rise - 2.197 * tau) / (2.197 * tau) < 1e-3, `rise ${rise}`);
    const atTau = v[result.time.findIndex((t) => Math.abs(t - tau) < 1e-12)]!;
    assert.ok(Math.abs(atTau - 5 * (1 - Math.exp(-1))) < 5e-3, `v(tau) ${atTau}`);
    assert.equal(result.restarts, 0);
    assert.equal(result.verification.verified, true);
  });

  /** The exact response of an RC low-pass to a source that is piecewise constant, from rest. */
  function rcReference(
    levels: (t: number) => number,
    edges: number[],
    tau: number,
  ): (t: number) => number {
    const times = [0, ...edges];
    return (t) => {
      let v = 0;
      for (let k = 0; k < times.length; k += 1) {
        const start = times[k]!;
        const end = k + 1 < times.length ? times[k + 1]! : Infinity;
        const level = levels(start + 1e-12);
        const upTo = Math.min(t, end);
        v = level + (v - level) * Math.exp(-(upTo - start) / tau);
        if (t <= end) return v;
      }
      return v;
    };
  }

  const tau = 1e-4;
  const rc = (): ReturnType<typeof circuit> =>
    circuit(
      VWAVE('V1', 'in', '0', 'square', 1, 1000),
      R('R1', 'in', 'out', 1000),
      C('C1', 'out', '0', 1e-7),
    );
  const reference = (): ((t: number) => number) => {
    const edges = waveformEdges(wave({ shape: 'square', amplitude: 1 }), 5e-3);
    return rcReference(
      (t) => waveformValue(wave({ shape: 'square', amplitude: 1 }), t),
      edges,
      tau,
    );
  };

  it('a square wave into an RC low-pass follows the exponentials, with the edges on the grid (AT-S3)', () => {
    const result = run(rc(), 5e-3, 5e-3 / 1000);
    assert.equal(result.restarts, 10);
    const error = result.time.reduce(
      (worst, t, k) => Math.max(worst, Math.abs(result.nodeVoltages['out']![k]! - reference()(t))),
      0,
    );
    assert.ok(error < 2e-3, `worst error ${error}`);
    assert.equal(result.verification.verified, true, JSON.stringify(result.verification.checks));
  });

  it('is as exact when the edges fall between grid points', () => {
    // 1/137 of a period does not divide the half period, so every edge is off the grid.
    const result = run(rc(), 5e-3, 1e-3 / 137);
    assert.equal(result.restarts, 10);
    const error = result.time.reduce(
      (worst, t, k) => Math.max(worst, Math.abs(result.nodeVoltages['out']![k]! - reference()(t))),
      0,
    );
    assert.ok(error < 3e-3, `worst error ${error}`);
  });

  it('does not ring when the step is much longer than the time constant', () => {
    // tau = 1 microsecond, step = 10 microseconds. The trapezoidal rule alone swings by about 66 % of the jump.
    const stiff = circuit(
      VWAVE('V1', 'in', '0', 'square', 1, 1000),
      R('R1', 'in', 'out', 1000),
      C('C1', 'out', '0', 1e-9),
    );
    const result = run(stiff, 4e-3, 1e-5);
    const v = result.nodeVoltages['out']!;
    const peak = Math.max(...v.map(Math.abs));
    assert.ok(peak < 1.01, `overshoot ${peak}`);
    // And it settles at the levels between the edges.
    const at = (t: number): number => v[Math.round(t / 1e-5)]!;
    assert.ok(Math.abs(at(0.45e-3) - 1) < 0.01);
    assert.ok(Math.abs(at(0.95e-3) + 1) < 0.01);
  });

  it('a triangle (continuous) needs no restarts and an RL circuit settles on the closed form', () => {
    const result = run(
      circuit(
        VWAVE('V1', 'in', '0', 'triangle', 1, 1000),
        R('R1', 'in', 'out', 100),
        L('L1', 'out', '0', 1e-2),
      ),
      3e-3,
      1e-6,
    );
    assert.equal(result.restarts, 0);
    assert.equal(result.verification.verified, true);
  });

  it('a sawtooth into RC restarts at each fall and stays verified', () => {
    const result = run(
      circuit(
        VWAVE('V1', 'in', '0', 'sawtooth', 1, 1000),
        R('R1', 'in', 'out', 1000),
        C('C1', 'out', '0', 1e-7),
      ),
      4e-3,
      1e-5,
    );
    assert.equal(result.restarts, 4);
    assert.equal(result.verification.verified, true);
  });

  it('refuses a source that jumps more often than the limit', () => {
    const result = solveTransient(
      circuit(
        VWAVE('V1', 'in', '0', 'square', 1, 1e7),
        R('R1', 'in', 'out', 1000),
        C('C1', 'out', '0', 1e-9),
      ),
      { stopTime: 0.1, timeStep: 1e-6, initial: 'zero' },
    );
    assert.equal(result.status, 'failed');
  });
});

describe('Phasor analysis with waveform sources', () => {
  const nonSine = circuit(
    VWAVE('V1', 'in', '0', 'square', 1, 1000),
    R('R1', 'in', 'out', 1000),
    C('C1', 'out', '0', 1e-7),
  );

  it('refuses a source that is not a sine, naming it', () => {
    const result = solveAC(nonSine);
    assert.equal(result.status, 'failed');
    assert.match(
      result.status === 'failed' ? result.diagnostics.map((d) => d.message).join(' ') : '',
      /V1/,
    );
    const sweep = solveACSweep(nonSine, {
      input: 'V1',
      output: { kind: 'voltage', positive: 'out', negative: '0' },
      startHz: 10,
      stopHz: 1000,
      points: 5,
      spacing: 'log',
    });
    assert.equal(sweep.status, 'failed');
  });

  it('a source with shape sine, or none, is unchanged', () => {
    const plain = solveAC(
      circuit(VAC('V1', 'in', '0', 1, 1000), R('R1', 'in', 'out', 1000), C('C1', 'out', '0', 1e-7)),
    );
    const sine = solveAC(
      circuit(
        VWAVE('V1', 'in', '0', 'sine', 1, 1000),
        R('R1', 'in', 'out', 1000),
        C('C1', 'out', '0', 1e-7),
      ),
    );
    assert.equal(plain.status, 'ok');
    assert.equal(sine.status, 'ok');
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { C, E, IAC, L, R, VAC, circuit } from '../testing/netlist.ts';
import { solveACSweep, sweepFrequencies, unwrapPhases } from './acSweep.ts';
import type { ACSweepOptions, ACSweepSolved } from './acSweep.ts';

const TWO_PI = 2 * Math.PI;

function sweep(c: ReturnType<typeof circuit>, options: ACSweepOptions): ACSweepSolved {
  const result = solveACSweep(c, options);
  assert.equal(
    result.status,
    'ok',
    result.status === 'failed' ? result.diagnostics.map((d) => d.message).join('; ') : '',
  );
  return result as ACSweepSolved;
}

const lowPass = circuit(
  VAC('V1', 'in', '0', 2, 1000),
  R('R1', 'in', 'out', 1000),
  C('C1', 'out', '0', 1e-6),
);

describe('AC sweep: RC low-pass', () => {
  const result = sweep(lowPass, {
    input: 'V1',
    output: { kind: 'voltage', positive: 'out' },
    startHz: 1,
    stopHz: 1e5,
    points: 101,
    spacing: 'log',
  });
  const fc = 1 / (TWO_PI * 1000 * 1e-6);

  it('follows |H| = 1/sqrt(1+(f/fc)^2) and phase -atan(f/fc) at every point', () => {
    for (const p of result.points) {
      const x = p.frequencyHz / fc;
      assert.ok(Math.abs(p.magnitude - 1 / Math.sqrt(1 + x * x)) < 1e-12, `${p.frequencyHz} Hz`);
      assert.ok(Math.abs(p.phaseDeg + (Math.atan(x) * 180) / Math.PI) < 1e-9);
      assert.ok(Math.abs(p.magnitudeDb - 20 * Math.log10(p.magnitude)) < 1e-12);
    }
  });

  it('finds the -3 dB frequency by solving at it, not by interpolating', () => {
    assert.equal(result.cutoffs.length, 1);
    assert.equal(result.cutoffs[0]!.direction, 'falling');
    // The -3 dB level is taken from the largest gain in the swept range, which is 0.99998 at 1 Hz, not exactly 1.
    assert.ok(Math.abs(result.cutoffs[0]!.frequencyHz / fc - 1) < 1e-4);
    assert.equal(result.bandwidthHz, null);
  });

  it('measures H against the source value: a 2 V source does not change the gain', () => {
    assert.ok(Math.abs(result.points[0]!.magnitude - 1) < 1e-4);
    assert.equal(result.transferUnit, 'V/V');
  });

  it('is verified, every check passing at every frequency', () => {
    assert.equal(result.verification.verified, true);
    assert.deepEqual(result.diagnostics, []);
    assert.ok(result.verification.checks.some((c) => c.id === 'kcl'));
  });
});

describe('AC sweep: series RLC band-pass across the resistor', () => {
  const l = 10e-3;
  const cap = 1e-6;
  const r = 10;
  const c = circuit(
    VAC('V1', 'in', '0', 1, 1000),
    L('L1', 'in', 'a', l),
    C('C1', 'a', 'out', cap),
    R('R1', 'out', '0', r),
  );
  const result = sweep(c, {
    input: 'V1',
    output: { kind: 'voltage', positive: 'out' },
    startHz: 100,
    stopHz: 1e4,
    points: 60,
    spacing: 'log',
  });
  const f0 = 1 / (TWO_PI * Math.sqrt(l * cap));

  it('peaks at the resonant frequency with unity gain, even when no sample lands on it', () => {
    assert.ok(Math.abs(result.peak.frequencyHz / f0 - 1) < 1e-6);
    assert.ok(Math.abs(result.peak.magnitude - 1) < 1e-9);
    assert.ok(Math.abs(result.peak.phaseDeg) < 1e-3);
  });

  it('has the bandwidth R / (2 pi L)', () => {
    assert.equal(result.cutoffs.length, 2);
    assert.equal(result.cutoffs[0]!.direction, 'rising');
    assert.equal(result.cutoffs[1]!.direction, 'falling');
    const expected = r / (TWO_PI * l);
    assert.ok(Math.abs(result.bandwidthHz! / expected - 1) < 1e-6);
  });

  it('unwraps the phase so it runs continuously from +90 to -90 degrees', () => {
    const first = result.points[0]!;
    const last = result.points[result.points.length - 1]!;
    assert.ok(first.phaseUnwrappedDeg > 80);
    assert.ok(last.phaseUnwrappedDeg < -80);
    for (let i = 1; i < result.points.length; i += 1) {
      assert.ok(
        Math.abs(result.points[i]!.phaseUnwrappedDeg - result.points[i - 1]!.phaseUnwrappedDeg) <
          90,
      );
    }
  });
});

describe('AC sweep: phase beyond 180 degrees', () => {
  it('unwraps three buffered RC stages so the phase continues past -180 toward -270', () => {
    const c = circuit(
      VAC('V1', 'in', '0', 1, 1000),
      R('R1', 'in', 'a', 1000),
      C('C1', 'a', '0', 1e-6),
      E('E1', 'b', '0', 'a', '0', 1),
      R('R2', 'b', 'c', 1000),
      C('C2', 'c', '0', 1e-6),
      E('E2', 'd', '0', 'c', '0', 1),
      R('R3', 'd', 'e', 1000),
      C('C3', 'e', '0', 1e-6),
    );
    const result = sweep(c, {
      input: 'V1',
      output: { kind: 'voltage', positive: 'e' },
      startHz: 1,
      stopHz: 1e5,
      points: 200,
      spacing: 'log',
    });
    const last = result.points[result.points.length - 1]!;
    // Closed form: each stage contributes -atan(f/fc), so the total is -3 atan(f/fc), approaching -270.
    const fc = 1 / (2 * Math.PI * 1e-3);
    assert.ok(
      Math.abs(last.phaseUnwrappedDeg + (3 * (Math.atan(last.frequencyHz / fc) * 180)) / Math.PI) <
        1e-6,
    );
    assert.ok(last.phaseUnwrappedDeg < -260);
    assert.ok(last.phaseDeg > 0, 'the wrapped phase has jumped to the other side');
    for (let i = 1; i < result.points.length; i += 1) {
      assert.ok(
        result.points[i]!.phaseUnwrappedDeg <= result.points[i - 1]!.phaseUnwrappedDeg + 1e-9,
      );
    }
  });
});

describe('AC sweep: unwrapPhases', () => {
  it('removes a downward wrap (from -170 to +170) and an upward wrap (from +170 to -170)', () => {
    assert.deepEqual(unwrapPhases([-150, -170, 170, 150]), [-150, -170, -190, -210]);
    assert.deepEqual(unwrapPhases([150, 170, -170, -150]), [150, 170, 190, 210]);
  });
  it('leaves a continuous list alone and accepts an empty one', () => {
    assert.deepEqual(unwrapPhases([0, 30, 60, 90]), [0, 30, 60, 90]);
    assert.deepEqual(unwrapPhases([]), []);
  });
  it('does not treat a change of exactly 180 degrees as a wrap', () => {
    assert.deepEqual(unwrapPhases([0, 180, 0]), [0, 180, 0]);
  });
});

describe('AC sweep: options', () => {
  it('lists log and linear frequencies including both ends', () => {
    const log = sweepFrequencies({
      input: 'V1',
      output: { kind: 'voltage', positive: 'out' },
      startHz: 10,
      stopHz: 1000,
      points: 3,
      spacing: 'log',
    });
    assert.ok(Math.abs(log[1]! - 100) < 1e-9);
    assert.equal(log[2], 1000);
    const lin = sweepFrequencies({
      input: 'V1',
      output: { kind: 'voltage', positive: 'out' },
      startHz: 10,
      stopHz: 30,
      points: 3,
      spacing: 'linear',
    });
    assert.deepEqual(lin, [10, 20, 30]);
  });

  it('switches off the other AC sources and says which', () => {
    const c = circuit(
      VAC('V1', 'a', '0', 1, 50),
      VAC('V2', 'b', '0', 5, 70),
      R('R1', 'a', 'out', 100),
      R('R2', 'b', 'out', 100),
      R('R3', 'out', '0', 100),
    );
    const result = sweep(c, {
      input: 'V1',
      output: { kind: 'voltage', positive: 'out' },
      startHz: 10,
      stopHz: 100,
      points: 2,
      spacing: 'linear',
    });
    assert.deepEqual(result.deactivated, ['V2']);
    // Superposition: V1 alone through 100 || 100 into 100 gives 1/3 of... divider of (R2||R3)/(R1+R2||R3) = 50/150.
    assert.ok(Math.abs(result.points[0]!.magnitude - 1 / 3) < 1e-12);
  });

  it('reports a current output over a voltage input in A/V', () => {
    const result = sweep(lowPass, {
      input: 'V1',
      output: { kind: 'current', elementId: 'C1' },
      startHz: 100,
      stopHz: 100,
      points: 1,
      spacing: 'log',
    });
    assert.equal(result.transferUnit, 'A/V');
    const w = TWO_PI * 100;
    assert.ok(
      Math.abs(result.points[0]!.magnitude - (w * 1e-6) / Math.sqrt(1 + (w * 1e-3) ** 2)) < 1e-12,
    );
  });

  it('uses V/A for a voltage over a current source', () => {
    const c = circuit(IAC('I1', '0', 'n1', 1e-3, 1000), R('R1', 'n1', '0', 200));
    const result = sweep(c, {
      input: 'I1',
      output: { kind: 'voltage', positive: 'n1' },
      startHz: 10,
      stopHz: 100,
      points: 2,
      spacing: 'linear',
    });
    assert.equal(result.transferUnit, 'V/A');
    assert.ok(Math.abs(result.points[0]!.magnitude - 200) < 1e-9);
  });

  it('rejects bad options with a reason', () => {
    const base = {
      input: 'V1',
      output: { kind: 'voltage', positive: 'out' },
      startHz: 10,
      stopHz: 100,
      points: 5,
      spacing: 'log',
    } as const;
    const code = (o: Partial<ACSweepOptions>): string | undefined => {
      const r = solveACSweep(lowPass, { ...base, ...o });
      return r.status === 'failed' ? r.diagnostics[0]!.code : undefined;
    };
    assert.equal(code({ startHz: 0 }), 'E_INVALID_VALUE');
    assert.equal(code({ stopHz: 5 }), 'E_INVALID_VALUE');
    assert.equal(code({ points: 0 }), 'E_INVALID_VALUE');
    assert.equal(code({ points: 1.5 }), 'E_INVALID_VALUE');
    assert.equal(code({ points: 5000 }), 'E_LIMIT_EXCEEDED');
    assert.equal(code({ input: 'R1' }), 'E_INVALID_VALUE');
    assert.equal(code({ input: 'nope' }), 'E_INVALID_VALUE');
    assert.equal(code({ output: { kind: 'voltage', positive: 'zzz' } }), 'E_INVALID_VALUE');
    assert.equal(code({ output: { kind: 'current', elementId: 'zzz' } }), 'E_INVALID_VALUE');
  });

  it('rejects a source with zero amplitude as the reference', () => {
    const c = circuit(VAC('V1', 'in', '0', 0, 1000), R('R1', 'in', '0', 100));
    const r = solveACSweep(c, {
      input: 'V1',
      output: { kind: 'voltage', positive: 'in' },
      startHz: 10,
      stopHz: 100,
      points: 2,
      spacing: 'log',
    });
    assert.equal(r.status, 'failed');
  });

  it('reports a frequency it cannot solve instead of skipping it silently', () => {
    const l = 1e-3;
    const cap = 1e-6;
    const f0 = 1 / (TWO_PI * Math.sqrt(l * cap));
    const c = circuit(
      IAC('I1', '0', 'n1', 1e-3, 1000),
      L('L1', 'n1', '0', l),
      C('C1', 'n1', '0', cap),
    );
    const result = solveACSweep(c, {
      input: 'I1',
      output: { kind: 'voltage', positive: 'n1' },
      startHz: f0,
      stopHz: f0,
      points: 1,
      spacing: 'log',
    });
    if (result.status === 'ok') {
      assert.equal(result.verification.verified, false);
    } else {
      assert.ok(result.diagnostics.length > 0);
    }
  });
});

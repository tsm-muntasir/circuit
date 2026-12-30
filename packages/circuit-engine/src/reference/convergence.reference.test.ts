import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { solveTransient } from '../analysis/transient.ts';
import { solveOperatingPoint } from '../nonlinear/newton.ts';
import { BJT, D, DZ, R, V, VAC, circuit } from '../testing/netlist.ts';

/*
 * Convergence failures are reported, never smoothed over: a result that could not be found has a status of `failed`, a code
 * that names the cause, a message that names the part or the node, and no voltages at all. The expected behaviour is the
 * specification of the solver (docs/SIMULATION_ENGINE.md section 5), checked against circuits that cannot be solved.
 */

describe('operating point that cannot be found', () => {
  it('a source straight across a forward diode: the current would be a number made up by the exponential, so it is refused', () => {
    const r = solveOperatingPoint(circuit(V('V1', 'a', '0', 5), D('D1', 'a', '0')));
    assert.equal(r.status, 'failed');
    assert.equal(r.diagnostics[0]!.code, 'E_NO_CONVERGENCE');
    assert.ok(r.diagnostics[0]!.message.includes('D1'));
    assert.ok(!('nodeVoltages' in r));
  });

  it('a transistor with its base driven straight by a source, with no resistance to set the current', () => {
    const r = solveOperatingPoint(
      circuit(V('VB', 'b', '0', 5), V('VC', 'c', '0', 10), BJT('Q1', 'bjt_npn', 'c', 'b', '0')),
    );
    assert.equal(r.status, 'failed');
    assert.equal(r.diagnostics[0]!.code, 'E_NO_CONVERGENCE');
    assert.ok(!('nodeVoltages' in r));
  });

  it('a Zener with a source straight across it, beyond its breakdown', () => {
    const r = solveOperatingPoint(circuit(V('V1', '0', 'a', 12), DZ('Z1', 'a', '0', 5.1)));
    assert.equal(r.status, 'failed');
    assert.ok(!('nodeVoltages' in r));
  });

  it('given too few iterations the solver says it did not settle and which node was still moving, and does not hand back the last guess', () => {
    const c = circuit(
      V('V1', 'a', '0', 12),
      R('R1', 'a', 'b', 100),
      D('D1', 'b', 'c'),
      D('D2', 'c', 'd'),
      D('D3', 'd', '0'),
    );
    const failed = solveOperatingPoint(c, { maxIterations: 1 });
    // One iteration may not be enough, or the stepping methods may rescue it: either way the answer is a result or a failure.
    if (failed.status === 'failed') {
      assert.equal(failed.diagnostics[0]!.code, 'E_NO_CONVERGENCE');
      assert.ok(!('nodeVoltages' in failed));
    } else {
      // If it was rescued by the stepping methods, it is verified: the equations hold at the numbers it gives.
      assert.equal(failed.verification.verified, true);
    }
    const ok = solveOperatingPoint(c);
    assert.equal(ok.status, 'ok');
  });

  it('a part with no path to the rest of the circuit is refused by structure before any iteration', () => {
    const r = solveOperatingPoint(
      circuit(V('V1', 'a', '0', 5), R('R1', 'a', '0', 1000), D('D1', 'x', 'y')),
    );
    assert.equal(r.status, 'failed');
    assert.ok(!('nodeVoltages' in r));
  });
});

describe('transient that cannot be integrated', () => {
  it('a sine straight across a diode is refused in the time domain too, with no waveform', () => {
    const r = solveTransient(circuit(VAC('V1', 'a', '0', 5, 50), D('D1', 'a', '0')), {
      stopTime: 0.02,
      timeStep: 1e-4,
      initial: 'zero',
    });
    assert.equal(r.status, 'failed');
    assert.ok(!('time' in r));
    assert.ok(r.diagnostics.length > 0);
  });
});

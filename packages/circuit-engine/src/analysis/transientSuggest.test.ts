import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { C, L, R, V, VAC, circuit } from '../testing/netlist.ts';
import { solveTransient } from './transient.ts';
import { suggestTransientSettings } from './transientSuggest.ts';

describe('suggestTransientSettings', () => {
  it('rounds down to 1, 2 or 5 times a power of ten, even when a division comes out one unit short', () => {
    const rc = (ohms: number, farads: number): number =>
      suggestTransientSettings(
        circuit(V('V1', 'in', '0', 5), R('R1', 'in', 'out', ohms), C('C1', 'out', '0', farads)),
      )!.timeStep;
    assert.equal(rc(1000, 1e-6), 2e-5);
    assert.equal(rc(1000, 1e-6 * (1 - Number.EPSILON)), 2e-5);
    assert.equal(rc(1000, 1.2e-6), 2e-5);
    assert.equal(rc(1000, 2.6e-6), 5e-5);
    assert.equal(rc(1000, 4.9e-6), 5e-5);
    assert.equal(rc(1000, 9.9e-6), 1e-4);
    assert.equal(rc(10, 1e-9), 2e-10);
  });

  it('finds R·C for an RC circuit, whatever else is connected', () => {
    // C sees R1 in series with (R2 parallel to nothing) = 1 kOhm, and the source is off.
    const s = suggestTransientSettings(
      circuit(V('V1', 'in', '0', 5), R('R1', 'in', 'out', 1000), C('C1', 'out', '0', 1e-6)),
    )!;
    assert.equal(s.timeConstants.length, 1);
    assert.ok(Math.abs(s.timeConstants[0]!.seconds - 1e-3) < 1e-15);
    assert.equal(s.timeStep, 2e-5);
    assert.ok(Math.abs(s.stopTime - 5e-3) < 1e-15);
    assert.equal(s.frequencyHz, null);
  });

  it('uses the resistance a part really sees: a divider in front of the capacitor', () => {
    // Thevenin resistance seen by C is 1k || 1k = 500 ohms.
    const s = suggestTransientSettings(
      circuit(
        V('V1', 'in', '0', 5),
        R('R1', 'in', 'out', 1000),
        R('R2', 'out', '0', 1000),
        C('C1', 'out', '0', 2e-6),
      ),
    )!;
    assert.ok(Math.abs(s.timeConstants[0]!.seconds - 1e-3) < 1e-15);
  });

  it('finds L/R for an RL circuit', () => {
    const s = suggestTransientSettings(
      circuit(V('V1', 'in', '0', 10), R('R1', 'in', 'out', 100), L('L1', 'out', '0', 0.1)),
    )!;
    assert.ok(Math.abs(s.timeConstants[0]!.seconds - 1e-3) < 1e-15);
  });

  it('is limited by the period of an AC source when that is shorter', () => {
    const s = suggestTransientSettings(
      circuit(VAC('V1', 'in', '0', 1, 1000), R('R1', 'in', 'out', 1000), C('C1', 'out', '0', 1e-9)),
    )!;
    assert.equal(s.frequencyHz, 1000);
    assert.ok(s.timeStep <= 1e-5);
    assert.ok(s.stopTime >= 5e-3);
  });

  it('has nothing to suggest without reactive parts or AC sources', () => {
    assert.equal(
      suggestTransientSettings(circuit(V('V1', 'a', '0', 1), R('R1', 'a', '0', 10))),
      null,
    );
  });

  it('gives a first run that the engine verifies', () => {
    const c = circuit(
      V('V1', 'in', '0', 5),
      R('R1', 'in', 'a', 100),
      L('L1', 'a', 'out', 10e-3),
      C('C1', 'out', '0', 4e-6),
    );
    const s = suggestTransientSettings(c)!;
    const result = solveTransient(c, {
      stopTime: s.stopTime,
      timeStep: s.timeStep,
      initial: 'zero',
    });
    assert.equal(result.status, 'ok');
    if (result.status === 'ok')
      assert.equal(
        result.verification.verified,
        true,
        JSON.stringify(result.verification.checks.filter((k) => !k.passed)),
      );
  });
});

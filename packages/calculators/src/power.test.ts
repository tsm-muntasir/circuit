import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { efficiency, powerFactor, threePhase, transformer } from './power.ts';
import { near, refused, solved, valueOf } from './testHelpers.ts';

describe('three-phase power', () => {
  it('star, 400 V, 10 A, pf 0.85 lagging: S = 6.928 kVA, P = 5.889 kW, Q = 3.650 kvar', () => {
    const r = solved(threePhase, {
      connection: 'star',
      voltage: '400',
      pf: '0.85',
      pfType: 'lagging',
      known: 'current',
      current: '10',
    });
    near(valueOf(r, 's'), Math.sqrt(3) * 400 * 10);
    near(valueOf(r, 'p'), Math.sqrt(3) * 400 * 10 * 0.85);
    near(valueOf(r, 'q'), Math.sqrt(3) * 400 * 10 * Math.sqrt(1 - 0.85 ** 2));
    near(valueOf(r, 'vph'), 400 / Math.sqrt(3));
    near(valueOf(r, 'iph'), 10);
    near(valueOf(r, 'zph'), 400 / Math.sqrt(3) / 10);
    near(valueOf(r, 'pPhase'), valueOf(r, 'p') / 3);
  });
  it('from the power: 10 kW at 400 V and pf 0.8 needs 18.04 A', () => {
    const r = solved(threePhase, {
      connection: 'star',
      voltage: '400',
      pf: '0.8',
      pfType: 'lagging',
      known: 'power',
      power: '10k',
    });
    near(valueOf(r, 'current'), 10000 / (Math.sqrt(3) * 400 * 0.8));
    near(valueOf(r, 'p'), 10000);
  });
  it('delta: each phase has the line voltage and I_L/√3', () => {
    const r = solved(threePhase, {
      connection: 'delta',
      voltage: '400',
      pf: '0.9',
      pfType: 'lagging',
      known: 'current',
      current: '17.32',
    });
    near(valueOf(r, 'vph'), 400);
    near(valueOf(r, 'iph'), 17.32 / Math.sqrt(3));
  });
  it('a leading load has negative reactive power, and unity power factor has none', () => {
    const leading = solved(threePhase, {
      connection: 'star',
      voltage: '400',
      pf: '0.9',
      pfType: 'leading',
      known: 'current',
      current: '10',
    });
    assert.ok(valueOf(leading, 'q') < 0);
    assert.ok(valueOf(leading, 'angle') < 0);
    const unity = solved(threePhase, {
      connection: 'star',
      voltage: '400',
      pf: '1',
      pfType: 'lagging',
      known: 'current',
      current: '10',
    });
    near(valueOf(unity, 'q'), 0, 1);
    assert.ok(Math.abs(valueOf(unity, 'q')) < 1e-9);
  });
  it('refuses a power factor above 1 or zero, and a missing current', () => {
    assert.match(
      refused(threePhase, {
        connection: 'star',
        voltage: '400',
        pf: '1.1',
        pfType: 'lagging',
        known: 'current',
        current: '10',
      })[0]!,
      /at most 1/,
    );
    assert.match(
      refused(threePhase, {
        connection: 'star',
        voltage: '400',
        pf: '0',
        pfType: 'lagging',
        known: 'current',
        current: '10',
      })[0]!,
      /above zero/,
    );
    assert.match(
      refused(threePhase, {
        connection: 'star',
        voltage: '400',
        pf: '0.9',
        pfType: 'lagging',
        known: 'current',
        current: '',
      })[0]!,
      /Enter/,
    );
  });
});

describe('transformer', () => {
  it('230 V, 1000:100 turns, 10 Ω: 23 V, 2.3 A, 0.23 A, 52.9 W, and a 1 kΩ load seen from the primary', () => {
    const r = solved(transformer, { v1: '230', n1: '1000', n2: '100', load: '10' });
    near(valueOf(r, 'v2'), 23);
    near(valueOf(r, 'i2'), 2.3);
    near(valueOf(r, 'i1'), 0.23);
    near(valueOf(r, 'p'), 52.9);
    near(valueOf(r, 'zin'), 1000);
    assert.equal(r.notes[0]!.text, 'Step-down');
  });
  it('a step-up transformer', () => {
    const r = solved(transformer, { v1: '12', n1: '50', n2: '500', load: '1k' });
    near(valueOf(r, 'v2'), 120);
    assert.equal(r.notes[0]!.text, 'Step-up');
  });
  it('the circuit engine agrees (checks are part of the result)', () => {
    const r = solved(transformer, { v1: '230', n1: '1000', n2: '100', load: '10' });
    assert.ok(r.verification.checks.some((c) => c.id === 'engine-v2' && c.passed));
    assert.ok(r.verification.checks.some((c) => c.id === 'engine-i1' && c.passed));
  });
  it('refuses zero turns', () => {
    assert.match(
      refused(transformer, { v1: '230', n1: '0', n2: '100', load: '10' })[0]!,
      /above zero/,
    );
  });
});

describe('power factor', () => {
  const base = { p: '10k', pf: '0.7', type: 'lagging', voltage: '230', frequency: '50' };

  it('without a target: S = 14.29 kVA, Q = 10.20 kvar, I = 62.1 A', () => {
    const r = solved(powerFactor, base);
    near(valueOf(r, 's'), 10000 / 0.7);
    near(valueOf(r, 'q'), 10000 * Math.tan(Math.acos(0.7)));
    near(valueOf(r, 'i'), 10000 / 0.7 / 230);
    assert.equal(
      r.outputs.some((o) => o.key === 'c'),
      false,
    );
  });
  it('correcting 0.7 to 0.95 takes a 416 µF capacitor, and the engine confirms the new power factor', () => {
    const r = solved(powerFactor, { ...base, target: '0.95' });
    const qc = 10000 * (Math.tan(Math.acos(0.7)) - Math.tan(Math.acos(0.95)));
    near(valueOf(r, 'qc'), qc);
    near(valueOf(r, 'c'), qc / (2 * Math.PI * 50 * 230 ** 2));
    near(valueOf(r, 'iAfter'), 10000 / 0.95 / 230);
    assert.ok(valueOf(r, 'saving') > 25);
    for (const id of ['engine-corrected-p', 'engine-corrected-q', 'engine-corrected-pf']) {
      assert.ok(
        r.verification.checks.some((c) => c.id === id && c.passed),
        id,
      );
    }
  });
  it('a leading load is corrected with an inductor', () => {
    const r = solved(powerFactor, { ...base, type: 'leading', target: '0.98' });
    assert.ok(valueOf(r, 'l') > 0);
    assert.equal(
      r.outputs.some((o) => o.key === 'c'),
      false,
    );
    assert.ok(valueOf(r, 'q') < 0);
  });
  it('correcting to unity cancels the reactive power', () => {
    const r = solved(powerFactor, { ...base, target: '1' });
    near(valueOf(r, 'sAfter'), 10000);
  });
  it('asks for a target that is higher, and a power factor in (0, 1]', () => {
    assert.match(refused(powerFactor, { ...base, target: '0.6' })[0]!, /higher than/);
    assert.match(refused(powerFactor, { ...base, pf: '1.2' })[0]!, /at most 1/);
    assert.match(refused(powerFactor, { ...base, p: '0' })[0]!, /above zero/);
  });
});

describe('efficiency', () => {
  it('900 W out of 1000 W in is 90%, with 100 W lost', () => {
    const r = solved(efficiency, { mode: 'powers', pin: '1000', pout: '900' });
    near(valueOf(r, 'eta'), 90);
    near(valueOf(r, 'loss'), 100);
  });
  it('from the output and efficiency, and from the input and efficiency', () => {
    near(valueOf(solved(efficiency, { mode: 'output', pout: '850', eta: '85' }), 'pin'), 1000);
    near(valueOf(solved(efficiency, { mode: 'input', pin: '2k', eta: '92' }), 'pout'), 1840);
  });
  it('a chain of stages multiplies: 95%, 90% and 98% make 83.79%', () => {
    const r = solved(efficiency, { mode: 'cascade', stages: '95, 90, 98' });
    near(valueOf(r, 'eta'), 83.79);
    near(valueOf(r, 'after2'), 85.5);
  });
  it('refuses an output above the input, or an efficiency above 100%', () => {
    assert.match(
      refused(efficiency, { mode: 'powers', pin: '100', pout: '120' })[0]!,
      /cannot be higher/,
    );
    assert.match(
      refused(efficiency, { mode: 'output', pout: '100', eta: '120' })[0]!,
      /at most 100/,
    );
    assert.match(refused(efficiency, { mode: 'cascade', stages: '95, 105' })[0]!, /above 100/);
    assert.match(refused(efficiency, { mode: 'cascade', stages: '95' })[0]!, /at least 2/);
  });
});

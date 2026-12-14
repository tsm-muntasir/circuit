import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { capacitorCalculator, decibel, inductorCalculator, timeConstant } from './storage.ts';
import { near, refused, solved, textOf, valueOf } from './testHelpers.ts';

describe('time constant', () => {
  it('RC with 1 kΩ and 1 µF: τ = 1 ms, rise time 2.197 ms, corner 159.2 Hz', () => {
    const r = solved(timeConstant, { kind: 'rc', resistance: '1k', capacitance: '1u' });
    near(valueOf(r, 'tau'), 1e-3);
    near(valueOf(r, 'rise'), 1e-3 * Math.log(9));
    near(valueOf(r, 'delay'), 1e-3 * Math.LN2);
    near(valueOf(r, 'fc'), 159.15494309189535);
    near(valueOf(r, 'settle'), 5e-3);
    assert.equal(textOf(r, 'tau'), '1 ms');
  });
  it('golden case 11: a 5 V step on that circuit gives 3.1606 V after 1 ms', () => {
    const r = solved(timeConstant, {
      kind: 'rc',
      resistance: '1k',
      capacitance: '1u',
      source: '5',
      time: '1m',
    });
    near(valueOf(r, 'vc'), 5 * (1 - Math.exp(-1)));
    near(valueOf(r, 'vc'), 3.1606, 1e-4);
    near(valueOf(r, 'fraction'), (1 - Math.exp(-1)) * 100);
    assert.ok(r.verification.checks.some((c) => c.id === 'engine' && c.passed));
  });
  it('RL with 10 Ω and 10 mH: τ = 1 ms, and the current after 2 ms with a 10 V source', () => {
    const r = solved(timeConstant, {
      kind: 'rl',
      resistance: '10',
      inductance: '10m',
      source: '10',
      time: '2m',
    });
    near(valueOf(r, 'tau'), 1e-3);
    near(valueOf(r, 'il'), 1 * (1 - Math.exp(-2)));
    near(valueOf(r, 'vl'), 10 * Math.exp(-2));
  });
  it('the engine check holds for a long time too (it simulates up to 10 τ)', () => {
    const r = solved(timeConstant, {
      kind: 'rc',
      resistance: '2.2k',
      capacitance: '47u',
      source: '12',
      time: '5',
    });
    near(valueOf(r, 'vc'), 12 * (1 - Math.exp(-5 / (2200 * 47e-6))), 1e-12);
  });
  it('a time without a source still gives the fraction', () => {
    const r = solved(timeConstant, { kind: 'rc', resistance: '1k', capacitance: '1u', time: '3m' });
    near(valueOf(r, 'fraction'), (1 - Math.exp(-3)) * 100);
    assert.equal(
      r.outputs.some((o) => o.key === 'vc'),
      false,
    );
  });
  it('refuses a negative time and a zero resistance', () => {
    assert.match(
      refused(timeConstant, { kind: 'rc', resistance: '1k', capacitance: '1u', time: '-1' })[0]!,
      /negative/,
    );
    assert.match(
      refused(timeConstant, { kind: 'rc', resistance: '0', capacitance: '1u' })[0]!,
      /above zero/,
    );
  });
});

describe('capacitor', () => {
  it('parallel: 10 + 22 + 47 µF = 79 µF', () => {
    near(
      valueOf(
        solved(capacitorCalculator, {
          mode: 'combine',
          connection: 'parallel',
          values: '10u, 22u, 47u',
        }),
        'equivalent',
      ),
      79e-6,
    );
  });
  it('series: two 10 µF capacitors make 5 µF, and the engine agrees', () => {
    const r = solved(capacitorCalculator, {
      mode: 'combine',
      connection: 'series',
      values: '10u 10u',
    });
    near(valueOf(r, 'equivalent'), 5e-6);
    assert.ok(r.verification.checks.some((c) => c.id === 'engine' && c.passed));
  });
  it('energy and charge: 100 µF at 12 V stores 7.2 mJ and 1.2 mC', () => {
    const r = solved(capacitorCalculator, { mode: 'energy', capacitance: '100u', voltage: '12' });
    near(valueOf(r, 'energy'), 7.2e-3);
    near(valueOf(r, 'charge'), 1.2e-3);
    assert.equal(textOf(r, 'energy'), '7.2 mJ');
  });
  it('parallel plates: 1 cm² and 1 mm apart in air is 0.8854 pF, and 4× with εr = 4', () => {
    const air = solved(capacitorCalculator, {
      mode: 'physical',
      area: '1e-4',
      gap: '1e-3',
      epsilonR: '1',
    });
    near(valueOf(air, 'c'), 8.8541878128e-13);
    near(
      valueOf(
        solved(capacitorCalculator, { mode: 'physical', area: '1e-4', gap: '1e-3', epsilonR: '4' }),
        'c',
      ),
      4 * 8.8541878128e-13,
    );
  });
  it('warns about fringing when the gap is large', () => {
    const r = solved(capacitorCalculator, {
      mode: 'physical',
      area: '1e-4',
      gap: '5e-3',
      epsilonR: '1',
    });
    assert.equal(r.warnings.length, 1);
  });
  it('refuses fewer than two capacitors and a relative permittivity below 1', () => {
    assert.match(
      refused(capacitorCalculator, { mode: 'combine', connection: 'series', values: '10u' })[0]!,
      /at least 2/,
    );
    assert.match(
      refused(capacitorCalculator, {
        mode: 'physical',
        area: '1e-4',
        gap: '1e-3',
        epsilonR: '0.5',
      })[0]!,
      /at least 1/,
    );
  });
});

describe('inductor', () => {
  it('series: 10 mH + 22 mH = 32 mH', () => {
    near(
      valueOf(
        solved(inductorCalculator, { mode: 'combine', connection: 'series', values: '10m, 22m' }),
        'equivalent',
      ),
      32e-3,
    );
  });
  it('parallel: two 10 mH inductors make 5 mH, and the engine agrees', () => {
    const r = solved(inductorCalculator, {
      mode: 'combine',
      connection: 'parallel',
      values: '10m 10m',
    });
    near(valueOf(r, 'equivalent'), 5e-3);
    assert.ok(r.verification.checks.some((c) => c.id === 'engine' && c.passed));
  });
  it('energy: 10 mH at 2 A stores 20 mJ with a flux linkage of 20 mWb', () => {
    const r = solved(inductorCalculator, { mode: 'energy', inductance: '10m', current: '2' });
    near(valueOf(r, 'energy'), 0.02);
    near(valueOf(r, 'flux'), 0.02);
  });
  it('a solenoid of 500 turns, 1 cm², 5 cm long: 0.628 mH, with a warning that it is short', () => {
    const r = solved(inductorCalculator, {
      mode: 'physical',
      turns: '500',
      area: '1e-4',
      length: '0.05',
      muR: '1',
    });
    near(valueOf(r, 'l'), (1.25663706212e-6 * 500 * 500 * 1e-4) / 0.05);
    assert.equal(r.warnings.length, 1);
    const long = solved(inductorCalculator, {
      mode: 'physical',
      turns: '500',
      area: '1e-4',
      length: '0.5',
      muR: '100',
    });
    assert.equal(long.warnings.length, 0);
  });
});

describe('decibels', () => {
  const convert = (mode: string, value: string) => solved(decibel, { mode, value });
  it('voltage ratios: 10 is 20 dB, 2 is 6.021 dB, 0.5 is −6.021 dB, and the power ratio is shown', () => {
    near(valueOf(convert('voltage-to-db', '10'), 'result'), 20);
    near(valueOf(convert('voltage-to-db', '2'), 'result'), 6.020599913279624);
    near(valueOf(convert('voltage-to-db', '0.5'), 'result'), -6.020599913279624);
    near(valueOf(convert('voltage-to-db', '10'), 'power'), 100);
  });
  it('power ratios: 100 is 20 dB, and 3 dB is a factor of 1.995', () => {
    near(valueOf(convert('power-to-db', '100'), 'result'), 20);
    near(valueOf(convert('db-to-power', '3'), 'result'), 1.9952623149688795);
    near(valueOf(convert('db-to-voltage', '-3'), 'result'), 0.7079457843841379);
  });
  it('dBm and dBV', () => {
    near(valueOf(convert('watts-to-dbm', '1'), 'result'), 30);
    near(valueOf(convert('dbm-to-watts', '0'), 'result'), 1e-3);
    near(valueOf(convert('dbm-to-watts', '-30'), 'result'), 1e-6);
    near(valueOf(convert('volts-to-dbv', '0.5'), 'result'), -6.020599913279624);
    near(valueOf(convert('dbv-to-volts', '20'), 'result'), 10);
    assert.equal(textOf(convert('watts-to-dbm', '1'), 'result'), '30 dBm');
  });
  it('0 dB and a ratio of 1 are each other', () => {
    assert.equal(valueOf(convert('voltage-to-db', '1'), 'result'), 0);
    near(valueOf(convert('db-to-voltage', '0'), 'result'), 1);
  });
  it('refuses a ratio of zero or less, where a logarithm does not exist', () => {
    assert.match(refused(decibel, { mode: 'voltage-to-db', value: '0' })[0]!, /above zero/);
    assert.match(refused(decibel, { mode: 'watts-to-dbm', value: '-1' })[0]!, /above zero/);
  });
});

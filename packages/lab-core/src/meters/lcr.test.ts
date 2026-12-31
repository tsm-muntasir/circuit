import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Bench } from '../testBench.ts';
import type { Panel } from '../testBench.ts';
import type { BenchSolution } from '../simulate.ts';
import type { LcrDisplay } from './lcr.ts';
import { engineering, withUnit } from './format.ts';

const lcrOf = (s: BenchSolution, id: string): LcrDisplay => {
  const d = s.displays[id];
  assert.equal(d?.kind, 'lcr');
  return d as LcrDisplay;
};
const codes = (s: BenchSolution): string[] => s.findings.map((f) => f.code);
const near = (actual: number | undefined, expected: number, relative: number, what = ''): void => {
  assert.ok(actual !== undefined, `${what}: no value`);
  assert.ok(
    Math.abs(actual - expected) <= relative * Math.abs(expected) + 1e-15,
    `${what}: ${actual} is not ${expected} within ${relative}`,
  );
};

/** One part from column 1 (resistor, inductor: 4 columns) with the meter across it. */
function across(type: 'resistor' | 'inductor', params: Panel, meter: Panel = {}) {
  const b = new Bench();
  b.part(type, 'e1', params);
  const lcr = b.lcr(meter);
  b.lead(lcr, 'HI', 'a1');
  b.lead(lcr, 'LO', 'a5');
  return { b, lcr };
}

describe('the LCR meter', () => {
  it('reads a resistor as its resistance, with no phase', () => {
    const { b, lcr } = across('resistor', { resistance: 1000, tolerance: 0 });
    const d = lcrOf(b.run(), lcr);
    assert.equal(d.state, 'ok');
    assert.equal(d.function, 'R');
    near(d.value, 1000, 1e-9);
    assert.equal(d.text, '1.000 kΩ');
    assert.ok(Math.abs(d.phase!) < 1e-9);
  });

  it('reads an inductor as L = X / (2 pi f): 10 mH at 1 kHz is j62.83 ohm', () => {
    const { b, lcr } = across('inductor', { inductance: 0.01 });
    const d = lcrOf(b.run(), lcr);
    assert.equal(d.function, 'L');
    near(d.impedance, 2 * Math.PI * 1000 * 0.01, 1e-9);
    near(d.phase, 90, 1e-9);
    near(d.value, 0.01, 1e-9);
    assert.equal(d.text, '10.00 mH');
    assert.equal(d.unit, 'H');
  });

  it('reads a capacitor as C = 1 / (2 pi f X): 100 nF is -j1591.5 ohm at 1 kHz, and the same at 10 kHz', () => {
    for (const frequency of ['1000', '10000']) {
      const b = new Bench();
      b.part('capacitor', 'd10', { capacitance: 1e-7 });
      const lcr = b.lcr({ frequency });
      b.lead(lcr, 'HI', 'a10');
      b.lead(lcr, 'LO', 'a11');
      const d = lcrOf(b.run(), lcr);
      assert.equal(d.function, 'C');
      near(d.phase, -90, 1e-9);
      near(d.value, 1e-7, 1e-9);
      near(d.impedance, 1 / (2 * Math.PI * Number(frequency) * 1e-7), 1e-9);
      assert.equal(d.text, '100.0 nF');
    }
  });

  it('the frequency of the test is the one the panel says', () => {
    const { b, lcr } = across('inductor', { inductance: 0.01 }, { frequency: '10000' });
    near(lcrOf(b.run(), lcr).impedance, 2 * Math.PI * 10000 * 0.01, 1e-9);
  });

  it('a resistor with an inductor in series: L from the series equivalent, and from the parallel one', () => {
    const b = new Bench();
    b.part('resistor', 'e1', { resistance: 100, tolerance: 0 });
    b.part('inductor', 'd5', { inductance: 0.01 });
    const lcr = b.lcr();
    b.lead(lcr, 'HI', 'a1');
    b.lead(lcr, 'LO', 'a9');
    const series = lcrOf(b.run(), lcr);
    // Z = 100 + j62.83. Ls = 62.83 / 6283.2 = 10 mH, Q = X / R = 0.6283 and D = R / X = 1.5915.
    assert.equal(series.function, 'L');
    near(series.value, 0.01, 1e-9);
    near(series.resistance, 100, 1e-9);
    near(series.quality, 0.6283185, 1e-6);
    near(series.dissipation, 1.591549, 1e-6);
    near(series.phase, 32.14191, 1e-6);
    b.set('instrument', lcr, 'circuit', 'parallel');
    const parallel = lcrOf(b.run(), lcr);
    // Lp = Ls (1 + 1 / Q^2) = 10 mH * 3.5330 = 35.33 mH.
    near(parallel.value, 0.01 * (1 + 1 / 0.6283185 ** 2), 1e-6);
  });

  it('the function can be forced: a capacitor read as a resistor shows its series resistance, which is zero', () => {
    const b = new Bench();
    b.part('capacitor', 'd10', { capacitance: 1e-7 });
    const lcr = b.lcr({ function: 'L' });
    b.lead(lcr, 'HI', 'a10');
    b.lead(lcr, 'LO', 'a11');
    const d = lcrOf(b.run(), lcr);
    assert.equal(d.function, 'L');
    // Forced to L, a capacitor shows the negative inductance of its reactance: -1 / (w^2 C).
    near(d.value, -1 / ((2 * Math.PI * 1000) ** 2 * 1e-7), 1e-9);
  });

  it('does not disturb the circuit: the supply across the same part reads the same with it', () => {
    const make = (withMeter: boolean) => {
      const b = new Bench();
      const psu = b.psu({ voltage: 5 });
      b.part('resistor', 'e1', { resistance: 1000, tolerance: 0 });
      b.lead(psu, 'POS', 'a1');
      b.lead(psu, 'NEG', 'a5');
      if (withMeter) b.lcr();
      return { s: b.run(), psu };
    };
    const without = make(false);
    const withIt = make(true);
    assert.deepEqual(withIt.s.displays[withIt.psu], without.s.displays[without.psu]);
  });

  it('on a part in a circuit that has a supply on it, it measures nothing and says so', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5 });
    b.part('resistor', 'e1', { resistance: 1000, tolerance: 0 });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a5');
    const lcr = b.lcr();
    b.lead(lcr, 'HI', 'b1');
    b.lead(lcr, 'LO', 'b5');
    const s = b.run();
    assert.equal(lcrOf(s, lcr).state, 'energised');
    assert.ok(codes(s).includes('LCR_ENERGISED'));
  });

  it('with nothing between its leads it is open, and with its leads on one point it is short', () => {
    const b = new Bench();
    const lcr = b.lcr();
    b.lead(lcr, 'HI', 'a1');
    b.lead(lcr, 'LO', 'a5');
    assert.equal(lcrOf(b.run(), lcr).state, 'open');
    b.jumper('b1', 'b5');
    const d = lcrOf(b.run(), lcr);
    assert.equal(d.state, 'short');
    assert.equal(d.value, 0);
  });

  it('is idle with a lead missing', () => {
    const b = new Bench();
    const lcr = b.lcr();
    b.lead(lcr, 'HI', 'a1');
    assert.equal(lcrOf(b.run(), lcr).state, 'idle');
  });

  it('outside 1 ohm to 1 megohm it is less accurate, and says so', () => {
    const inside = across('resistor', { resistance: 100, tolerance: 0 });
    const a = lcrOf(inside.b.run(), inside.lcr);
    assert.equal(a.inBand, true);
    assert.equal(a.accuracyPercent, 0.5);
    const low = across('resistor', { resistance: 0.5, tolerance: 0 });
    const s = low.b.run();
    const d = lcrOf(s, low.lcr);
    assert.equal(d.inBand, false);
    assert.equal(d.accuracyPercent, 2);
    near(d.value, 0.5, 1e-6);
    assert.ok(codes(s).includes('LCR_OUT_OF_RANGE'));
  });

  it('shows 1 megohm and 10 ohm both to four digits, from different range resistors', () => {
    const big = across('resistor', { resistance: 1e6, tolerance: 0 });
    const d = lcrOf(big.b.run(), big.lcr);
    near(d.value, 1e6, 1e-9);
    assert.equal(d.rangeOhms, 1e5);
    assert.equal(d.text, '1.000 MΩ');
    const small = across('resistor', { resistance: 10, tolerance: 0 });
    const e = lcrOf(small.b.run(), small.lcr);
    near(e.value, 10, 1e-9);
    assert.equal(e.rangeOhms, 10);
  });

  it('adds the stated accuracy to the reading when the bench applies it', () => {
    const { b, lcr } = across('resistor', { resistance: 1000, tolerance: 0 });
    b.doc = { ...b.doc, settings: { ...b.doc.settings, instrumentAccuracy: true } };
    assert.equal(lcrOf(b.run(), lcr).text, '1.005 kΩ');
  });
});

describe('the number format', () => {
  it('gives four significant digits with the prefix that suits', () => {
    assert.equal(withUnit(1000, 'Ω', 4), '1.000 kΩ');
    assert.equal(withUnit(0.01, 'H', 4), '10.00 mH');
    assert.equal(withUnit(1e-7, 'F', 4), '100.0 nF');
    assert.equal(withUnit(4.7e-6, 'F', 4), '4.700 µF');
    assert.equal(withUnit(999.96, 'Ω', 4), '1.000 kΩ');
    assert.equal(withUnit(0, 'Ω', 4), '0.000 Ω');
    assert.equal(withUnit(-0.002, 'H', 4), '-2.000 mH');
    assert.equal(engineering(123456, 4).prefix, 'k');
  });
});

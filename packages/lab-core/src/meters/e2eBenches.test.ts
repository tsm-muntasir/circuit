import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { Bench } from '../testBench.ts';
import type { BenchSolution } from '../simulate.ts';
import type { AnalogDisplay } from './analog.ts';
import type { AnalyzerDisplay } from './analyzer.ts';
import type { LcrDisplay } from './lcr.ts';
import type { DmmDisplay, PsuDisplay } from '../simulate.ts';
import type { ScopeDisplay } from '../scope.ts';

/**
 * The benches the browser spec `e2e/tests/virtual-lab-instruments.spec.ts` opens, one for each demonstration of an instrument
 * in a real circuit. They are built here, with the same helper the other tests use, and written to
 * `e2e/tests/support/instrumentBenches.json`, which the spec reads. This test builds them again and fails if the file is not what
 * they make (run it with UPDATE_E2E_BENCHES=1 to write the file), and it checks that each one gives the reading the spec expects, so that
 * the file cannot go out of step with the model. The expected values were worked out by hand, as in docs/INSTRUMENTS.md.
 */

const FILE = new URL('../../../../e2e/tests/support/instrumentBenches.json', import.meta.url);

type Place = (b: Bench) => void;
const benches: Record<string, Place> = {
  // 10 V across two 10 kohm resistors: an analog voltmeter at 20 kohm/V on 10 V across the lower one.
  analogVoltmeter(b) {
    const psu = b.psu({ voltage: 10 });
    b.part('resistor', 'e1', { resistance: 10_000, tolerance: 0 });
    b.part('resistor', 'd5', { resistance: 10_000, tolerance: 0 });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a9');
    const avm = b.avm({ range: '10', sensitivity: '20k' });
    b.lead(avm, '+', 'b5');
    b.lead(avm, '-', 'b9');
  },
  // 10 V through 1 kohm: an analog ammeter on 10 mA in the loop.
  analogAmmeter(b) {
    const psu = b.psu({ voltage: 10 });
    b.part('resistor', 'e1', { resistance: 1000, tolerance: 0 });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a9');
    const aam = b.aam({ range: '0.01' });
    b.lead(aam, '+', 'b5');
    b.lead(aam, '-', 'b9');
  },
  // A 10 mH inductor and a 100 nF capacitor, each with an LCR meter on it, at 1 kHz.
  lcrMeters(b) {
    b.part('inductor', 'e1', { inductance: 0.01 });
    b.part('capacitor', 'd10', { capacitance: 1e-7 });
    const first = b.instrument('lcr', -120);
    b.lead(first, 'HI', 'a1');
    b.lead(first, 'LO', 'a5');
    const second = b.instrument('lcr', 120);
    b.lead(second, 'HI', 'a10');
    b.lead(second, 'LO', 'a11');
  },
  // A 0 to 5 V square wave at 1 kHz: the analyzer on it, triggered on the rising edge, and the scope on the same wire.
  logicAnalyzer(b) {
    const fg = b.instrument('fgen', 400, {
      output: true,
      shape: 'square',
      frequency: 1000,
      amplitude: 2.5,
      offset: 2.5,
    });
    const la = b.instrument('la', -300, { timeDiv: 1e-3, trigChannel: '0' });
    const scope = b.instrument('scope', 60, { timeDiv: 1e-3, trigLevel: 2.5 });
    b.lead(fg, 'OUT', 'a1');
    b.lead(la, 'CH0', 'b1');
    b.lead(la, 'GND', 'a9');
    b.lead(scope, 'CH1', 'c1');
    // Both clips on one column: two clips at different places of a circuit are a ground loop.
    b.lead(scope, 'CH1G', 'b9');
  },
  // The generator at 600 ohm into 1 kohm, read by the scope and by the multimeter on AC volts.
  generatorImpedance(b) {
    const fg = b.instrument('fgen', 400, {
      output: true,
      shape: 'sine',
      frequency: 1000,
      amplitude: 1,
      outputImpedance: '600',
    });
    b.part('resistor', 'e1', { resistance: 1000, tolerance: 0 });
    const scope = b.instrument('scope', 100, { timeDiv: 5e-4 });
    const dmm = b.instrument('dmm', -200, { mode: 'vac' });
    b.lead(fg, 'OUT', 'a1');
    b.lead(scope, 'CH1', 'b1');
    b.lead(scope, 'CH1G', 'a5');
    b.lead(dmm, 'VOHM', 'c1');
    b.lead(dmm, 'COM', 'c5');
  },
  // 5 V with a 50 mA limit across 50 ohm: the supply limits, and the multimeter reads 2.5 V.
  supplyLimit(b) {
    const psu = b.psu({ voltage: 5, currentLimit: 0.05 });
    b.part('resistor', 'e1', { resistance: 50, tolerance: 0 });
    const dmm = b.instrument('dmm', -100);
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a5');
    b.lead(dmm, 'VOHM', 'b1');
    b.lead(dmm, 'COM', 'b5');
  },
};

function build(name: string): Bench {
  const b = new Bench();
  benches[name]!(b);
  // A name the bench is saved under, and a fixed id: the page loads it as it is.
  b.doc = { ...b.doc, id: `e2e-${name}`, meta: { ...b.doc.meta, name } };
  return b;
}

const within = (actual: number | undefined, expected: number, relative: number): void => {
  assert.ok(actual !== undefined);
  assert.ok(
    Math.abs(actual - expected) <= relative * Math.abs(expected),
    `${actual} is not ${expected} within ${relative}`,
  );
};
const display = <T>(s: BenchSolution, kind: string, ref: string, doc: Bench['doc']): T => {
  const id = doc.instruments.find((i) => i.ref === ref)!.id;
  const d = s.displays[id];
  assert.equal(d?.kind, kind);
  return d as T;
};

describe('the benches of the browser spec', () => {
  it('are the file the spec reads', () => {
    const made = Object.fromEntries(
      Object.keys(benches).map((name) => [name, JSON.parse(JSON.stringify(build(name).doc))]),
    );
    if (process.env['UPDATE_E2E_BENCHES'] === '1') {
      writeFileSync(FILE, `${JSON.stringify(made, null, 1)}\n`);
    }
    assert.deepEqual(JSON.parse(readFileSync(FILE, 'utf8')), made);
  });

  it('analog voltmeter: 4.878 V, 2.44 % below the 5 V the divider has without it', () => {
    const b = build('analogVoltmeter');
    const d = display<AnalogDisplay>(b.run(), 'analog', 'AV1', b.doc);
    within(d.value, 4.878049, 1e-5);
    assert.equal(d.text, '4.88 V');
  });

  it('analog ammeter: 9.950 mA', () => {
    const b = build('analogAmmeter');
    const d = display<AnalogDisplay>(b.run(), 'analog', 'AA1', b.doc);
    within(d.value, 10 / 1005.01, 1e-5);
    assert.equal(d.text, '9.96 mA');
  });

  it('LCR meters: 10.00 mH and 100.0 nF', () => {
    const b = build('lcrMeters');
    const s = b.run();
    assert.equal(display<LcrDisplay>(s, 'lcr', 'LCR1', b.doc).text, '10.00 mH');
    assert.equal(display<LcrDisplay>(s, 'lcr', 'LCR2', b.doc).text, '100.0 nF');
  });

  it('logic analyzer: 1 kHz, 1 ms, 50 percent, triggered; the scope reads 5 V peak to peak', () => {
    const b = build('logicAnalyzer');
    const s = b.run();
    assert.deepEqual(
      s.findings.map((f) => f.code),
      [],
    );
    const la = display<AnalyzerDisplay>(s, 'analyzer', 'LA1', b.doc);
    assert.equal(la.triggered, true);
    within(la.channels[0]!.frequency, 1000, 1e-6);
    // The scope's 15 pF smears each edge over a step of the grid, which moves the two thresholds a little: about 0.2 % of the period.
    within(la.channels[0]!.duty, 50, 1e-2);
    const scope = display<ScopeDisplay>(s, 'scope', 'OSC1', b.doc);
    within(scope.channels[0].measurements!.vpp, 5, 3e-3);
  });

  it('generator at 600 ohm: 1.2495 V peak to peak, 0.4418 V on the multimeter', () => {
    const b = build('generatorImpedance');
    const s = b.run();
    const scope = display<ScopeDisplay>(s, 'scope', 'OSC1', b.doc);
    within(scope.channels[0].measurements!.vpp, 1.2495, 3e-3);
    const dmm = display<DmmDisplay>(s, 'dmm', 'DMM1', b.doc);
    within(dmm.value, 1.2495 / (2 * Math.SQRT2), 3e-3);
    assert.equal(dmm.text, '0.442');
  });

  it('supply limit: constant current at 50 mA, 2.50 V across 50 ohm', () => {
    const b = build('supplyLimit');
    const s = b.run();
    const psu = display<PsuDisplay>(s, 'psu', 'PSU1', b.doc);
    assert.equal(psu.mode, 'CC');
    within(psu.amps, 0.05, 1e-3);
    within(psu.volts, 2.5, 1e-3);
    assert.equal(display<DmmDisplay>(s, 'dmm', 'DMM1', b.doc).text, '2.500');
  });
});

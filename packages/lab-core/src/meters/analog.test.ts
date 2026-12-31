import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Bench } from '../testBench.ts';
import type { Panel } from '../testBench.ts';
import type { BenchSolution } from '../simulate.ts';
import type { AnalogDisplay } from './analog.ts';
import {
  ANALOG_MODEL,
  ammeterOhms,
  avmPanel,
  pointerOf,
  readStep,
  voltmeterOhms,
} from './model.ts';

const analogOf = (s: BenchSolution, id: string): AnalogDisplay => {
  const d = s.displays[id];
  assert.equal(d?.kind, 'analog');
  return d as AnalogDisplay;
};
const codes = (s: BenchSolution): string[] => s.findings.map((f) => f.code);
const near = (actual: number | undefined, expected: number, relative: number, what = ''): void => {
  assert.ok(actual !== undefined, `${what}: no value`);
  assert.ok(
    Math.abs(actual - expected) <= relative * Math.abs(expected) + 1e-15,
    `${what}: ${actual} is not ${expected} within ${relative}`,
  );
};

/** 10 V across two 10 kOhm resistors (columns 1-5 and 5-9). The meter is across the second one. */
function divider(meter: Panel) {
  const b = new Bench();
  const psu = b.psu({ voltage: 10 });
  b.part('resistor', 'e1', { resistance: 10_000, tolerance: 0 });
  b.part('resistor', 'd5', { resistance: 10_000, tolerance: 0 });
  b.lead(psu, 'POS', 'a1');
  b.lead(psu, 'NEG', 'a9');
  const avm = b.avm(meter);
  b.lead(avm, '+', 'b5');
  b.lead(avm, '-', 'b9');
  return { b, avm };
}

/** 10 V through 1 kOhm (columns 1-5), the ammeter between columns 5 and 9, the supply back to column 9. */
function loop(meter: Panel, swap = false) {
  const b = new Bench();
  const psu = b.psu({ voltage: 10 });
  b.part('resistor', 'e1', { resistance: 1000, tolerance: 0 });
  b.lead(psu, 'POS', 'a1');
  b.lead(psu, 'NEG', 'a9');
  const aam = b.aam(meter);
  b.lead(aam, swap ? '-' : '+', 'b5');
  b.lead(aam, swap ? '+' : '-', 'b9');
  return { b, aam };
}

describe('the analog voltmeter', () => {
  it('has the input resistance of its range times its sensitivity', () => {
    assert.equal(voltmeterOhms({ range: 10, sensitivity: 20000 }), 200_000);
    assert.equal(voltmeterOhms({ range: 10, sensitivity: 1000 }), 10_000);
    assert.equal(voltmeterOhms(avmPanel({ panel: {} } as never)), 200_000);
  });

  it('reads 4.878 V across 10 kOhm when it is 200 kOhm on its 10 V range, from R2 || Rm', () => {
    const { b, avm } = divider({ range: '10', sensitivity: '20k' });
    const d = analogOf(b.run(), avm);
    // R2 || 200k = 9523.8 ohms. V = 10 * 9523.8 / (10000 + 9523.8) = 4.8780 V, worked by hand.
    near(d.value, 10 * (9523.80952 / (10000 + 9523.80952)), 1e-5, 'volts');
    assert.equal(d.unit, 'V');
    // To a fifth of a division of the 10 V scale, 0.04 V: 4.88.
    near(d.shown, 4.88, 1e-9);
    assert.equal(d.text, '4.88 V');
    near(d.pointer, 0.4878, 1e-3);
    // Without the meter the divider has 5.000 V across R2, and the meter pulled it down 2.44 %.
    near(d.unloaded, 5, 1e-6);
    near(d.loadingPercent, -2.439, 1e-3);
  });

  it('a 1 kOhm per volt movement pulls it down to 3.333 V: its 10 kOhm is across the 10 kOhm', () => {
    const { b, avm } = divider({ range: '10', sensitivity: '1k' });
    const d = analogOf(b.run(), avm);
    near(d.value, 10 / 3, 1e-5);
    near(d.loadingPercent, -33.333, 1e-4);
  });

  it('a range that reads the same voltage nearer full scale loads the circuit less', () => {
    const { b, avm } = divider({ range: '30', sensitivity: '20k' });
    const d = analogOf(b.run(), avm);
    // 600 kOhm in parallel with 10 kOhm: 9836.07 ohms.
    near(d.value, (10 * 9836.0656) / (10000 + 9836.0656), 1e-5);
  });

  it('with its leads the wrong way round the pointer is against the pin, and says so', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5 });
    b.part('resistor', 'e1', { resistance: 1000, tolerance: 0 });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a5');
    const avm = b.avm({ range: '10' });
    b.lead(avm, '+', 'b5');
    b.lead(avm, '-', 'b1');
    const s = b.run();
    const d = analogOf(s, avm);
    assert.ok(d.value < -4.9);
    assert.equal(d.reversed, true);
    assert.equal(d.pointer, ANALOG_MODEL.lowStop);
    assert.ok(codes(s).includes('ANALOG_REVERSED'));
  });

  it('over its range the pointer stops at 1.2 of full scale, and the finding says the range was exceeded', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 13 });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a5');
    const avm = b.avm({ range: '10' });
    b.lead(avm, '+', 'b1');
    b.lead(avm, '-', 'b5');
    const s = b.run();
    const d = analogOf(s, avm);
    near(d.value, 13, 1e-4);
    assert.equal(d.overRange, true);
    assert.equal(d.pointer, 1.2);
    assert.ok(codes(s).includes('RANGE_EXCEEDED'));
  });

  it('is in series when it is the only thing on each side of its leads, and the finding names it', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5 });
    b.part('resistor', 'e1', { resistance: 1000, tolerance: 0 });
    const avm = b.avm({ range: '10', sensitivity: '20k' });
    b.lead(psu, 'POS', 'a1');
    b.lead(avm, '+', 'a5');
    b.lead(avm, '-', 'a9');
    b.lead(psu, 'NEG', 'b9');
    const s = b.run();
    const d = analogOf(s, avm);
    // 200 kOhm in series with 1 kOhm: nearly all of the 5 V is across the meter.
    near(d.value, 5 * (200_000 / 201_000), 1e-4);
    assert.ok(codes(s).includes('VOLTMETER_IN_SERIES'));
  });

  it('is not in series across a part or across the supply', () => {
    const { b } = divider({ range: '10' });
    assert.ok(!codes(b.run()).includes('VOLTMETER_IN_SERIES'));
  });

  it('shows the class error added to the reading when the bench applies the stated accuracy', () => {
    const { b, avm } = divider({ range: '10', sensitivity: '20k' });
    b.doc = { ...b.doc, settings: { ...b.doc.settings, instrumentAccuracy: true } };
    const d = analogOf(b.run(), avm);
    // Class 2.5 on 10 V is 0.25 V: 4.878 + 0.25 = 5.128, to 0.04 V: 5.12.
    near(d.shown, 5.12, 1e-9);
    assert.equal(d.accuracyApplied, true);
  });

  it('has a pointer and a step that follow its scale', () => {
    assert.equal(readStep(10), 0.04);
    assert.equal(pointerOf(5, 10), 0.5);
    assert.equal(pointerOf(100, 10), 1.2);
    assert.equal(pointerOf(-5, 10), -0.04);
  });

  it('is idle with nothing in its jacks, and does not load the circuit', () => {
    const { b } = divider({});
    const loose = new Bench();
    const avm = loose.avm();
    assert.equal(analogOf(loose.run(), avm).state, 'idle');
    assert.equal(analogOf(b.run(), b.doc.instruments.at(-1)!.id).state, 'ok');
  });
});

describe('the analog ammeter', () => {
  it('reads 9.950 mA in 1 kOhm on its 10 mA range, where it is 5 ohms and the supply is 10 milliohm', () => {
    const { b, aam } = loop({ range: '0.01' });
    const d = analogOf(b.run(), aam);
    // I = 10 / (1000 + 5 + 0.01) = 9.9502 mA, worked by hand.
    near(d.value, 10 / 1005.01, 1e-5, 'amperes');
    assert.equal(d.unit, 'A');
    // To a fifth of a division of 10 mA, 0.02 mA: 9.94 or 9.96, whichever is nearer. 9.9502 is nearer 9.96.
    near(d.shown, 0.00996, 1e-9);
    assert.equal(d.text, '9.96 mA');
    near(d.pointer, 0.995, 1e-3);
    // The meter dropped I times its 5 ohms.
    near(d.burden, (10 / 1005.01) * 5, 1e-5);
    near(d.ohms, 5, 1e-12);
  });

  it('is a shunt of 0.05 V over its range: 0.5 ohm on 100 mA, 500 ohm on 100 microamperes', () => {
    assert.equal(ammeterOhms({ range: 0.1, sensitivity: 0 }), 0.5);
    assert.equal(ammeterOhms({ range: 1e-4, sensitivity: 0 }), 500);
    assert.equal(ammeterOhms({ range: 1, sensitivity: 0 }), 0.05);
  });

  it('on a range that is too small the pointer stops, and the range is reported as exceeded', () => {
    const { b, aam } = loop({ range: '0.001' });
    const s = b.run();
    const d = analogOf(s, aam);
    // The 1 mA range is 50 ohms: 10 / 1050.01 = 9.5237 mA, nearly ten times what the scale ends at.
    near(d.value, 10 / 1050.01, 1e-5);
    assert.equal(d.overRange, true);
    assert.equal(d.pointer, 1.2);
    assert.ok(codes(s).includes('RANGE_EXCEEDED'));
  });

  it('with its leads the wrong way round reads backwards', () => {
    const { b, aam } = loop({ range: '0.01' }, true);
    const s = b.run();
    const d = analogOf(s, aam);
    assert.ok(d.value < 0);
    assert.equal(d.reversed, true);
    assert.ok(codes(s).includes('ANALOG_REVERSED'));
  });

  it('across the supply it is a short circuit through its shunt, and the finding says so', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5, currentLimit: 0.5 });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a5');
    const aam = b.aam({ range: '0.1' });
    b.lead(aam, '+', 'b1');
    b.lead(aam, '-', 'b5');
    const s = b.run();
    assert.ok(codes(s).includes('AMMETER_IN_PARALLEL'));
  });

  it('is not in parallel when it is in the loop', () => {
    const { b } = loop({ range: '0.01' });
    assert.ok(!codes(b.run()).includes('AMMETER_IN_PARALLEL'));
  });
});

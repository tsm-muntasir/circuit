import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { colorCode, currentDivider, ohm, resistorCombination, voltageDivider } from './basic.ts';
import { near, refused, solved, textOf, valueOf } from './testHelpers.ts';

describe('ohm', () => {
  it('12 V across 470 Ω: 25.53 mA and 306.4 mW', () => {
    const r = solved(ohm, { voltage: '12', resistance: '470' });
    near(valueOf(r, 'current'), 12 / 470);
    assert.equal(textOf(r, 'current'), '25.53 mA');
    assert.equal(textOf(r, 'power'), '306.4 mW');
  });
  it('reads engineering notation and any two inputs', () => {
    const r = solved(ohm, { power: '2m', resistance: '4.7k' });
    near(valueOf(r, 'voltage'), Math.sqrt(0.002 * 4700));
  });
  it('asks for exactly two values', () => {
    assert.match(refused(ohm, { voltage: '12' })[0]!, /exactly two/);
    assert.match(refused(ohm, { voltage: '12', current: '1', resistance: '5' })[0]!, /exactly two/);
  });
  it('reports a bad value by its field', () => {
    const result = ohm.calculate({ voltage: 'lots', resistance: '10' });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.errors[0]!.field, 'voltage');
  });
  it('refuses a zero resistance', () => {
    assert.match(refused(ohm, { voltage: '5', resistance: '0' })[0]!, /greater than zero/);
  });
});

describe('resistor combination', () => {
  it('series: 100 + 220 + 4.7k = 5.02 kΩ, and the shares of the voltage', () => {
    const r = solved(resistorCombination, { mode: 'series', values: '100, 220, 4.7k' });
    near(valueOf(r, 'equivalent'), 5020);
    near(valueOf(r, 'share3'), (4700 / 5020) * 100);
  });
  it('parallel: three 1 kΩ resistors make 333.3 Ω', () => {
    const r = solved(resistorCombination, { mode: 'parallel', values: '1k 1k 1k' });
    near(valueOf(r, 'equivalent'), 1000 / 3);
    assert.equal(textOf(r, 'equivalent'), '333.3 Ω');
    near(valueOf(r, 'share1'), 100 / 3);
  });
  it('parallel: two equal resistors halve', () => {
    near(
      valueOf(solved(resistorCombination, { mode: 'parallel', values: '470, 470' }), 'equivalent'),
      235,
    );
  });
  it('the circuit engine agrees (that is one of the checks)', () => {
    const r = solved(resistorCombination, { mode: 'parallel', values: '10, 20, 30, 40' });
    assert.ok(r.verification.checks.some((c) => c.id === 'engine' && c.passed));
  });
  it('wants at least two positive values', () => {
    assert.match(refused(resistorCombination, { mode: 'series', values: '100' })[0]!, /at least 2/);
    assert.match(
      refused(resistorCombination, { mode: 'series', values: '100, 0' })[0]!,
      /above zero/,
    );
    assert.match(
      refused(resistorCombination, { mode: 'series', values: '100, abc' })[0]!,
      /value 2/,
    );
  });
});

describe('colour code', () => {
  const decode = (values: Record<string, string>) =>
    solved(colorCode, { mode: 'decode', ...values });

  it('brown black red gold is 1 kΩ ±5%', () => {
    const r = decode({ bands: '4', d1: 'brown', d2: 'black', mult: 'red', tol: 'gold' });
    near(valueOf(r, 'resistance'), 1000);
    near(valueOf(r, 'tolerance'), 5);
    near(valueOf(r, 'lower'), 950);
    near(valueOf(r, 'upper'), 1050);
    assert.equal(r.notes[0]!.text, 'Brown – Black – Red – Gold');
  });
  it('yellow violet orange silver is 47 kΩ ±10%', () => {
    const r = decode({ bands: '4', d1: 'yellow', d2: 'violet', mult: 'orange', tol: 'silver' });
    near(valueOf(r, 'resistance'), 47000);
    near(valueOf(r, 'tolerance'), 10);
  });
  it('five bands: brown black black red brown is 10 kΩ ±1%', () => {
    const r = decode({
      bands: '5',
      d1: 'brown',
      d2: 'black',
      d3: 'black',
      mult: 'red',
      tol: 'brown',
    });
    near(valueOf(r, 'resistance'), 10000);
    near(valueOf(r, 'tolerance'), 1);
  });
  it('six bands add the temperature coefficient', () => {
    const r = decode({
      bands: '6',
      d1: 'red',
      d2: 'red',
      d3: 'orange',
      mult: 'brown',
      tol: 'red',
      tempco: 'orange',
    });
    near(valueOf(r, 'resistance'), 2230);
    near(valueOf(r, 'tempco'), 15);
  });
  it('gold and silver multipliers give fractions of an ohm', () => {
    near(
      valueOf(
        decode({ bands: '4', d1: 'green', d2: 'blue', mult: 'gold', tol: 'gold' }),
        'resistance',
      ),
      5.6,
    );
    near(
      valueOf(
        decode({ bands: '4', d1: 'brown', d2: 'red', mult: 'silver', tol: 'gold' }),
        'resistance',
      ),
      0.12,
    );
  });

  const encode = (values: Record<string, string>) =>
    solved(colorCode, { mode: 'encode', ...values });

  it('encodes 4.7 kΩ as yellow violet red', () => {
    const r = encode({ bands: '4', value: '4.7k', tol: 'gold' });
    assert.equal(r.notes[0]!.text, 'Yellow – Violet – Red – Gold');
    near(valueOf(r, 'resistance'), 4700);
    assert.deepEqual(r.warnings, []);
  });
  it('encodes 0.5 Ω with a silver multiplier and 1 MΩ with a green one', () => {
    assert.equal(
      encode({ bands: '4', value: '0.5', tol: 'gold' }).notes[0]!.text,
      'Green – Black – Silver – Gold',
    );
    assert.equal(
      encode({ bands: '4', value: '1M', tol: 'gold' }).notes[0]!.text,
      'Brown – Black – Green – Gold',
    );
  });
  it('says when a value cannot be shown exactly, and gives the nearest', () => {
    const r = encode({ bands: '4', value: '4.75k', tol: 'gold' });
    assert.equal(r.warnings.length, 1);
    assert.match(r.warnings[0]!, /nearest value is/);
    const five = encode({ bands: '5', value: '4.75k', tol: 'brown' });
    assert.deepEqual(five.warnings, []);
    assert.equal(five.notes[0]!.text, 'Yellow – Violet – Green – Brown – Brown');
  });
  it('rounds up into the next decade (9.96 → 10)', () => {
    const r = encode({ bands: '4', value: '996', tol: 'gold' });
    near(valueOf(r, 'resistance'), 1000);
  });
  it('refuses values the bands cannot show', () => {
    assert.match(
      refused(colorCode, { mode: 'encode', bands: '4', value: '1e12', tol: 'gold' })[0]!,
      /outside/,
    );
    assert.match(
      refused(colorCode, { mode: 'encode', bands: '4', value: '0.001', tol: 'gold' })[0]!,
      /outside/,
    );
    assert.match(
      refused(colorCode, { mode: 'encode', bands: '4', value: '-5', tol: 'gold' })[0]!,
      /above zero/,
    );
  });
  it('decode then encode returns the same value for every two-digit E12 value', () => {
    for (const value of [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82]) {
      for (const scale of [0.1, 1, 100, 1e4, 1e6]) {
        const nominal = value * scale;
        const bands = encode({
          bands: '4',
          value: String(nominal),
          tol: 'gold',
        }).notes[0]!.text.split(' – ');
        const colors = bands.map((b) => b.toLowerCase());
        const back = decode({
          bands: '4',
          d1: colors[0]!,
          d2: colors[1]!,
          mult: colors[2]!,
          tol: 'gold',
        });
        near(valueOf(back, 'resistance'), nominal, 1e-12, `${nominal}`);
      }
    }
  });
});

describe('dividers', () => {
  it('10 V across 1k, 2k and 3k: the second resistor takes 3.333 V', () => {
    const r = solved(voltageDivider, { source: '10', resistors: '1k, 2k, 3k', target: '2' });
    near(valueOf(r, 'voltage'), 10 / 3);
    near(valueOf(r, 'all3'), 5);
    near(valueOf(r, 'totalResistance'), 6000);
  });
  it('1 A into 1k parallel 2k: the 1k resistor carries 2/3 A', () => {
    const r = solved(currentDivider, { source: '1', resistors: '1k, 2k', target: '1' });
    near(valueOf(r, 'current'), 2 / 3);
    near(valueOf(r, 'all2'), 1 / 3);
  });
  it('refuses a resistor number that does not exist, and a single resistor', () => {
    assert.match(
      refused(voltageDivider, { source: '10', resistors: '1k, 2k', target: '3' })[0]!,
      /only 2/,
    );
    assert.match(
      refused(voltageDivider, { source: '10', resistors: '1k', target: '1' })[0]!,
      /at least 2/,
    );
    assert.match(
      refused(voltageDivider, { source: '10', resistors: '1k, 2k', target: '0' })[0]!,
      /at least 1/,
    );
  });
});

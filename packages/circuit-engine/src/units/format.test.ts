import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatValue } from './format.ts';
import { parseValue } from './parse.ts';

describe('formatValue', () => {
  it('chooses an engineering prefix', () => {
    assert.equal(formatValue(4700, '\u03A9'), '4.7 k\u03A9');
    assert.equal(formatValue(0.0000022, 'F'), '2.2 \u00B5F');
    assert.equal(formatValue(1_500_000, 'Hz'), '1.5 MHz');
    assert.equal(formatValue(0.001, 'A'), '1 mA');
    assert.equal(formatValue(3.3, 'V'), '3.3 V');
    assert.equal(formatValue(47e-12, 'F'), '47 pF');
  });

  it('works without a unit', () => {
    assert.equal(formatValue(4700), '4.7 k');
    assert.equal(formatValue(5), '5');
    assert.equal(formatValue(0), '0');
  });

  it('keeps the sign', () => {
    assert.equal(formatValue(-0.025, 'V'), '-25 mV');
  });

  it('rounds to four significant digits by default and trims trailing zeros', () => {
    assert.equal(formatValue(6.666666666, 'V'), '6.667 V');
    assert.equal(formatValue(100, '\u03A9'), '100 \u03A9');
    assert.equal(formatValue(12345.678, '\u03A9'), '12.35 k\u03A9');
  });

  it('moves to the next prefix when rounding reaches 1000', () => {
    assert.equal(formatValue(999.96, '\u03A9'), '1 k\u03A9');
    assert.equal(formatValue(999_960, 'Hz'), '1 MHz');
  });

  it('honours the digits option', () => {
    assert.equal(formatValue(1 / 3, 'V', { digits: 2 }), '330 mV');
    assert.equal(formatValue(1 / 3, 'V', { digits: 8 }), '333.33333 mV');
  });

  it('handles zero, negative zero, infinity and NaN', () => {
    assert.equal(formatValue(0, 'V'), '0 V');
    assert.equal(formatValue(-0, 'V'), '0 V');
    assert.equal(formatValue(Infinity, '\u03A9'), '\u221E \u03A9');
    assert.equal(formatValue(-Infinity), '-\u221E');
    assert.equal(formatValue(NaN, 'V'), 'NaN');
  });

  it('clamps to the smallest and largest prefixes', () => {
    assert.equal(formatValue(1e-18, 'F'), '0.001 fF');
    assert.equal(formatValue(5e15, 'Hz'), '5000 THz');
  });

  it('rejects invalid digit counts', () => {
    assert.throws(() => formatValue(1, 'V', { digits: 0 }), RangeError);
    assert.throws(() => formatValue(1, 'V', { digits: 16 }), RangeError);
    assert.throws(() => formatValue(1, 'V', { digits: 2.5 }), RangeError);
  });

  it('round-trips through parseValue at full precision', () => {
    for (const value of [4700, 2.2e-6, 0.047, 1e9, 123.456e-9, -0.5]) {
      const text = formatValue(value, 'F', { digits: 15 });
      const parsed = parseValue(text, { unit: 'F' });
      assert.equal(parsed.ok, true, text);
      if (parsed.ok) assert.ok(Math.abs(parsed.value - value) <= Math.abs(value) * 1e-14, text);
    }
  });
});

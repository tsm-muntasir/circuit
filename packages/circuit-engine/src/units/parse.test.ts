import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseValue } from './parse.ts';

function ok(text: string, expected: number, unit?: string): void {
  const result = parseValue(text, unit === undefined ? {} : { unit });
  assert.deepEqual(result, { ok: true, value: expected }, `parsing "${text}"`);
}

function fails(text: string, unit?: string): string {
  const result = parseValue(text, unit === undefined ? {} : { unit });
  assert.equal(result.ok, false, `"${text}" should not parse`);
  return result.ok ? '' : result.error;
}

describe('parseValue', () => {
  it('parses plain numbers', () => {
    ok('100', 100);
    ok('  4.7  ', 4.7);
    ok('.5', 0.5);
    ok('-12', -12);
    ok('+3', 3);
    ok('1e3', 1000);
    ok('2.5E-3', 0.0025);
  });

  it('parses SI prefixes', () => {
    ok('4.7k', 4700);
    ok('4.7K', 4700);
    ok('1M', 1e6);
    ok('1meg', 1e6);
    ok('1MEG', 1e6);
    ok('2.2m', 2.2e-3);
    ok('10u', 10e-6);
    ok('10\u00B5', 10e-6);
    ok('10\u03BC', 10e-6);
    ok('33n', 33e-9);
    ok('100p', 100e-12);
    ok('5f', 5e-15);
    ok('3G', 3e9);
    ok('1T', 1e12);
  });

  it('distinguishes milli from mega by case', () => {
    ok('1m', 0.001);
    ok('1M', 1_000_000);
  });

  it('returns the correctly rounded double, not a product of two doubles', () => {
    // 2.2 * 1e-6 is 2.2000000000000003e-6 in floating point. Number("2.2e-6") is exact.
    ok('2.2u', 2.2e-6);
    ok('4.7u', 4.7e-6);
  });

  it('combines a prefix with its own exponent', () => {
    ok('1.5e3k', 1.5e6);
  });

  it('strips an expected unit before reading the prefix', () => {
    ok('10F', 10, 'F'); // ten farads, not ten femto
    ok('10 uF', 10e-6, 'F');
    ok('1 mF', 1e-3, 'F');
    ok('5 V', 5, 'V');
    ok('250 mV', 0.25, 'V');
    ok('1.5 kHz', 1500, 'Hz');
    ok('2 MHz', 2e6, 'Hz');
    ok('100 mH', 0.1, 'H');
    ok('3 ms', 0.003, 's');
  });

  it('accepts ohm spellings when the unit is ohms', () => {
    ok('2.2 k\u03A9', 2200, '\u03A9');
    ok('2.2 k\u2126', 2200, '\u03A9'); // ohm sign
    ok('47 ohm', 47, '\u03A9');
    ok('1 Mohms', 1e6, '\u03A9');
    ok('1meg\u03A9', 1e6, '\u03A9');
  });

  it('rejects text that is not a number', () => {
    assert.match(fails(''), /not a number/);
    assert.match(fails('abc'), /not a number/);
    assert.match(fails('k4'), /not a number/);
  });

  it('rejects unknown suffixes and names the expected unit', () => {
    assert.match(fails('5 x'), /Unrecognised suffix "x"/);
    assert.match(fails('5 A', 'V'), /expected unit V/);
  });

  it('rejects values outside the double range', () => {
    assert.match(fails('1e999'), /out of range/);
  });
});

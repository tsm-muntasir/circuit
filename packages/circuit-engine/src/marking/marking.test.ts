import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { answerText, markAnswer } from './marking.ts';

const volts = { value: 6.6667, unit: 'V' };
const mark = (text: string, expected = volts, extra: { relTol?: number; absTol?: number } = {}) =>
  markAnswer({ text, expected, ...extra });

describe('marking an answer', () => {
  it('accepts the value with or without its unit, in any prefix', () => {
    for (const text of ['6.6667', '6.6667 V', '6.67V', '6667m', '6667 mV', '6.67']) {
      assert.equal(mark(text).status, 'correct', text);
    }
  });

  it('uses a tolerance of 1% unless told otherwise', () => {
    assert.equal(mark('6.7').status, 'correct');
    assert.equal(mark('6.75').status, 'incorrect');
    assert.equal(mark('6.75', volts, { relTol: 0.02 }).status, 'correct');
    assert.equal(mark('6.6667', volts, { relTol: 0 }).status, 'correct');
  });

  it('says when it cannot read the answer, and does not count that as wrong', () => {
    for (const text of ['', '   ', 'about seven', '6.6.6', '5 A']) {
      assert.equal(mark(text).status, 'unreadable', text);
    }
    const unit = mark('5 A');
    assert.ok(unit.status === 'unreadable' && /expected unit V/.test(unit.message));
  });

  it('recognises the wrong sign', () => {
    const r = mark('-6.67');
    assert.ok(r.status === 'incorrect' && r.kind === 'sign');
  });

  it('recognises a slipped prefix and a slipped decimal point', () => {
    const milli = mark('0.0066667');
    assert.ok(
      milli.status === 'incorrect' &&
        milli.kind === 'prefix' &&
        /1000 times too small/.test(milli.message),
    );
    const kilo = mark('6666.7');
    assert.ok(
      kilo.status === 'incorrect' &&
        kilo.kind === 'prefix' &&
        /1000 times too large/.test(kilo.message),
    );
    const tenfold = mark('66.667');
    assert.ok(
      tenfold.status === 'incorrect' &&
        tenfold.kind === 'power-of-ten' &&
        /10 times too large/.test(tenfold.message),
    );
  });

  it('calls an answer within 10% close, and anything else wrong', () => {
    const close = mark('7.1');
    assert.ok(close.status === 'incorrect' && close.kind === 'close');
    const wrong = mark('12');
    assert.ok(wrong.status === 'incorrect' && wrong.kind === 'wrong');
  });

  it('never gives away the expected value in a hint', () => {
    for (const text of ['-6.67', '0.0066667', '66.667', '7.1', '12']) {
      const r = mark(text);
      assert.ok(r.status === 'incorrect');
      assert.equal(/6\.66|6667/.test(r.message), false, `${text}: ${r.message}`);
    }
  });

  it('handles an expected value of zero with an absolute tolerance', () => {
    const zero = { value: 0, unit: 'A' };
    assert.equal(mark('0', zero).status, 'correct');
    assert.equal(mark('1e-12', zero).status, 'correct');
    assert.equal(mark('1m', zero).status, 'incorrect');
  });

  it('handles a dimensionless answer and a negative expected value', () => {
    assert.equal(mark('0.5', { value: 0.5, unit: '' }).status, 'correct');
    assert.equal(mark('-4.7k', { value: -4700, unit: 'Ω' }).status, 'correct');
    const flipped = mark('4.7k', { value: -4700, unit: 'Ω' });
    assert.ok(flipped.status === 'incorrect' && flipped.kind === 'sign');
  });

  it('shows an answer the way a student would type it', () => {
    assert.equal(answerText({ value: 0.0253, unit: 'A' }), '25.3 mA');
  });
});

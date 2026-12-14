import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { approxEqual, approxEqualComplex } from '../verify/tolerances.ts';
import {
  J,
  ONE,
  abs,
  add,
  arg,
  complex,
  conj,
  div,
  fromPolar,
  mul,
  neg,
  scale,
  sub,
  toPolar,
} from './complex.ts';

describe('complex arithmetic', () => {
  it('adds, subtracts, negates and scales', () => {
    assert.deepEqual(add(complex(1, 2), complex(3, -5)), complex(4, -3));
    assert.deepEqual(sub(complex(1, 2), complex(3, -5)), complex(-2, 7));
    assert.deepEqual(neg(complex(1, -2)), complex(-1, 2));
    assert.deepEqual(scale(complex(1, -2), 3), complex(3, -6));
  });

  it('multiplies: (1+2j)(3+4j) = -5+10j', () => {
    assert.deepEqual(mul(complex(1, 2), complex(3, 4)), complex(-5, 10));
  });

  it('j squared is -1', () => {
    assert.deepEqual(mul(J, J), complex(-1, 0));
  });

  it('divides: (1+2j)/(3+4j) = 0.44 + 0.08j', () => {
    const q = div(complex(1, 2), complex(3, 4));
    assert.ok(approxEqual(q.re, 0.44) && approxEqual(q.im, 0.08), JSON.stringify(q));
  });

  it('divides when the imaginary part of the divisor is larger (other Smith branch)', () => {
    // (3+4j)/(1+2j) = (3+4j)(1-2j)/5 = (11 - 2j)/5
    const q = div(complex(3, 4), complex(1, 2));
    assert.ok(approxEqual(q.re, 2.2) && approxEqual(q.im, -0.4), JSON.stringify(q));
  });

  it('a / a = 1 and (a * b) / b = a', () => {
    const a = complex(2.5, -1.5);
    const b = complex(-0.3, 4);
    assert.ok(approxEqualComplex(div(a, a), ONE));
    assert.ok(approxEqualComplex(div(mul(a, b), b), a));
  });

  it('divides without overflow for very large components', () => {
    const q = div(complex(1e300, 1e300), complex(1e300, 1e300));
    assert.ok(approxEqualComplex(q, ONE));
  });

  it('throws on division by zero instead of returning NaN', () => {
    assert.throws(() => div(ONE, complex(0, 0)), RangeError);
  });

  it('conjugate, magnitude and phase', () => {
    assert.deepEqual(conj(complex(3, 4)), complex(3, -4));
    assert.equal(abs(complex(3, 4)), 5);
    assert.ok(approxEqual(arg(J), Math.PI / 2));
    assert.ok(approxEqual(arg(complex(-1, 0)), Math.PI));
  });

  it('converts to and from polar form', () => {
    const z = fromPolar(10, Math.PI / 2);
    assert.ok(approxEqual(z.re, 0, { atol: 1e-12 }) && approxEqual(z.im, 10));
    const back = toPolar(complex(1, 1));
    assert.ok(approxEqual(back.magnitude, Math.SQRT2) && approxEqual(back.phaseRad, Math.PI / 4));
  });

  it('series RLC impedance at resonance is purely resistive (golden case 9)', () => {
    // R = 100 ohm, L = 100 mH, C = 10 uF, w = 1000 rad/s: XL = 100, XC = 100.
    const w = 1000;
    const zL = complex(0, w * 0.1);
    const zC = div(ONE, complex(0, w * 10e-6));
    const z = add(add(complex(100, 0), zL), zC);
    assert.ok(approxEqual(z.re, 100));
    assert.ok(approxEqual(z.im, 0, { atol: 1e-9 }));
  });
});

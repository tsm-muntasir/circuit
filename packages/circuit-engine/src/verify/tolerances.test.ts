import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { complex } from '../complex/complex.ts';
import { approxEqual, approxEqualComplex } from './tolerances.ts';

describe('approxEqual', () => {
  it('accepts values within the relative tolerance', () => {
    assert.equal(approxEqual(1, 1 + 1e-10), true);
    assert.equal(approxEqual(0.1 + 0.2, 0.3), true);
  });

  it('rejects values outside the relative tolerance', () => {
    assert.equal(approxEqual(1, 1 + 1e-8), false);
    assert.equal(approxEqual(1, 1.001, { rtol: 1e-6 }), false);
    assert.equal(approxEqual(1, 1.001, { rtol: 1e-2 }), true);
  });

  it('scales with magnitude', () => {
    assert.equal(approxEqual(1e9, 1e9 + 0.5), true);
    assert.equal(approxEqual(1e-9, 1e-9 + 0.5e-18), true);
    assert.equal(approxEqual(1e-9, 2e-9), false);
  });

  it('needs an explicit absolute tolerance to compare with zero', () => {
    assert.equal(approxEqual(0, 1e-15), false);
    assert.equal(approxEqual(0, 1e-15, { atol: 1e-12 }), true);
  });

  it('treats NaN as never equal and infinities as equal only to themselves', () => {
    assert.equal(approxEqual(NaN, NaN), false);
    assert.equal(approxEqual(Infinity, Infinity), true);
    assert.equal(approxEqual(Infinity, -Infinity), false);
    assert.equal(approxEqual(Infinity, 1e308), false);
  });
});

describe('approxEqualComplex', () => {
  it('compares both parts together', () => {
    assert.equal(approxEqualComplex(complex(1, 2), complex(1 + 1e-12, 2 - 1e-12)), true);
    assert.equal(approxEqualComplex(complex(1, 2), complex(1, 2.001)), false);
  });

  it('rejects NaN', () => {
    assert.equal(approxEqualComplex(complex(NaN, 0), complex(NaN, 0)), false);
  });
});

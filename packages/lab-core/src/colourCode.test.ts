import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resistorBands } from './colourCode.ts';

describe('resistor colour code', () => {
  it('writes the common values with four bands', () => {
    assert.deepEqual(resistorBands(1000, 5), ['brown', 'black', 'red', 'gold']);
    assert.deepEqual(resistorBands(4700, 5), ['yellow', 'violet', 'red', 'gold']);
    assert.deepEqual(resistorBands(220, 5), ['red', 'red', 'brown', 'gold']);
    assert.deepEqual(resistorBands(10, 5), ['brown', 'black', 'black', 'gold']);
    assert.deepEqual(resistorBands(100000, 10), ['brown', 'black', 'yellow', 'silver']);
    assert.deepEqual(resistorBands(330, 5), ['orange', 'orange', 'brown', 'gold']);
  });

  it('uses gold and silver multipliers for values below 10 ohm', () => {
    assert.deepEqual(resistorBands(4.7, 5), ['yellow', 'violet', 'gold', 'gold']);
    assert.deepEqual(resistorBands(0.5, 5), ['green', 'black', 'silver', 'gold']);
  });

  it('leaves out the tolerance band at 20 per cent', () => {
    assert.deepEqual(resistorBands(1000, 20), ['brown', 'black', 'red']);
  });

  it('uses five bands for tolerances of 2 per cent and better', () => {
    assert.deepEqual(resistorBands(1e6, 1), ['brown', 'black', 'black', 'yellow', 'brown']);
    assert.deepEqual(resistorBands(4990, 1), ['yellow', 'white', 'white', 'brown', 'brown']);
    assert.deepEqual(resistorBands(220, 2), ['red', 'red', 'black', 'black', 'red']);
  });

  it('rounds a value that has more digits than the code, and carries into the multiplier', () => {
    assert.deepEqual(resistorBands(996, 5), ['brown', 'black', 'red', 'gold']);
    assert.deepEqual(resistorBands(1234, 5), ['brown', 'red', 'red', 'gold']);
  });

  it('gives nothing for a value or tolerance it cannot write', () => {
    for (const [value, tol] of [
      [0, 5],
      [-3, 5],
      [Number.NaN, 5],
      [Infinity, 5],
      [1e-4, 5],
      [1e12, 5],
      [1000, 7],
    ] as const) {
      assert.deepEqual(resistorBands(value, tol), [], `${value} ${tol}`);
    }
  });
});

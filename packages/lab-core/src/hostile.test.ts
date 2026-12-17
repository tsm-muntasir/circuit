import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BenchDocument } from './document.ts';
import { simulate } from './simulate.ts';
import { Bench } from './testBench.ts';

/*
 * A saved bench is data that arrives from outside: the schema checks its shape and that its numbers are finite, and
 * nothing else. Whatever numbers a part or an instrument holds, the bench must be solved or refused, never thrown on.
 */

const EXTREMES = [0, -1, 1e-30, 1e30, 1e308, -1e308, Number.MIN_VALUE];

function bench(): Bench {
  const b = new Bench();
  const psu = b.psu({ voltage: 9 });
  const fg = b.fgen({ shape: 'square', frequency: 1000, amplitude: 3 });
  const scope = b.scope({ timeDiv: 5e-4 });
  b.dmm({ mode: 'vdc' });
  b.part('resistor', 'e1', { resistance: 330, tolerance: 0 });
  b.part('diode', 'd5', { model: '1N4148' });
  b.part('capacitor', 'c8', { capacitance: 1e-6 });
  b.lead(psu, 'POS', 'a1');
  b.lead(psu, 'NEG', 'a6');
  b.lead(fg, 'OUT', 'b1');
  b.lead(fg, 'GND', 'b6');
  b.lead(scope, 'CH1', 'c5');
  b.lead(scope, 'CH1G', 'c6');
  return b;
}

/** The document with one number replaced, wherever it is held: a part's parameter or an instrument's panel. */
function withNumber(
  doc: BenchDocument,
  where: 'parts' | 'instruments',
  index: number,
  key: string,
  value: number,
) {
  const copy = structuredClone(doc);
  const target = where === 'parts' ? copy.parts[index]!.params : copy.instruments[index]!.panel;
  target[key] = value;
  return copy;
}

describe('a bench with hostile numbers', () => {
  it('is solved or refused for every number of every part and instrument, and never throws', () => {
    const base = bench().doc;
    let tried = 0;
    for (const where of ['parts', 'instruments'] as const) {
      base[where].forEach((item, index) => {
        const held = 'params' in item ? item.params : item.panel;
        for (const [key, current] of Object.entries(held)) {
          if (typeof current !== 'number') continue;
          for (const value of EXTREMES) {
            const doc = withNumber(base, where, index, key, value);
            assert.doesNotThrow(() => simulate(doc), `${item.type}.${key} = ${value}`);
            tried += 1;
          }
        }
      });
    }
    assert.ok(tried > 50, `only ${tried} cases`);
  });

  it('gives no reading that is not a finite number when it says it is verified', () => {
    const base = bench().doc;
    for (const value of EXTREMES) {
      const doc = withNumber(base, 'parts', 0, 'resistance', value);
      const s = simulate(doc);
      if (!s.verified) continue;
      for (const v of Object.values(s.netVoltage)) assert.ok(Number.isFinite(v), `${value}: ${v}`);
    }
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BCD_IN,
  BCD_TENS,
  BCD_UNITS,
  CELL_7447,
  CELL_7474,
  CELL_7476,
  CELL_7483,
  CELL_7485,
  CELL_7490,
  CELL_7493,
  CELL_74161,
  CELL_74163,
  CELL_74175,
  CELL_74193,
  CELL_74194,
  CELL_74266,
  CELL_BIN2BCD,
  SEGMENT_PINS,
  gateOf,
  packFields,
  startFields,
  unpackFields,
  violated,
} from './cells.ts';
import type { CellSpec, GateKind } from './cells.ts';
import { bitsOf } from './levels.ts';
import type { Level } from './levels.ts';

/**
 * The cells against what the data sheets give, as tables and arithmetic written in this file: the truth tables are literal,
 * the adder is addition, the comparator is the comparison of two numbers, the converter is division by ten, and the counters
 * count in their own words. No function of the cells is used to make an expectation.
 */

type Pins = Record<string, Level>;
const levels =
  (pins: Pins) =>
  (pin: string): Level =>
    pins[pin] ?? 1;
const out = (spec: CellSpec, pins: Pins, fields = startFields(spec)) =>
  spec.settle(fields, levels(pins)).out;
/** What a clock edge does to the fields, for the levels given. */
const step = (spec: CellSpec, fields: number[], pins: Pins, clock = 0): number[] => {
  const settled = spec.settle(fields, levels(pins)).fields;
  return spec.edge!(settled, levels(pins), clock);
};

describe('gates against their truth tables', () => {
  const tables: Record<string, [Level, Level, Level][]> = {
    AND: [
      [0, 0, 0],
      [0, 1, 0],
      [1, 0, 0],
      [1, 1, 1],
    ],
    OR: [
      [0, 0, 0],
      [0, 1, 1],
      [1, 0, 1],
      [1, 1, 1],
    ],
    NAND: [
      [0, 0, 1],
      [0, 1, 1],
      [1, 0, 1],
      [1, 1, 0],
    ],
    NOR: [
      [0, 0, 1],
      [0, 1, 0],
      [1, 0, 0],
      [1, 1, 0],
    ],
    XOR: [
      [0, 0, 0],
      [0, 1, 1],
      [1, 0, 1],
      [1, 1, 0],
    ],
    XNOR: [
      [0, 0, 1],
      [0, 1, 0],
      [1, 0, 0],
      [1, 1, 1],
    ],
  };
  for (const [op, rows] of Object.entries(tables)) {
    it(`${op}`, () => {
      for (const [a, b, y] of rows)
        assert.equal(gateOf(op as GateKind, [a, b]), y, `${op} ${a} ${b}`);
    });
  }
  it('NOT, and an unknown that does not matter does not spread', () => {
    assert.equal(gateOf('NOT', [0]), 1);
    assert.equal(gateOf('NOT', [1]), 0);
    assert.equal(gateOf('NOT', ['X']), 'X');
    assert.equal(gateOf('AND', [0, 'X']), 0);
    assert.equal(gateOf('NAND', [0, 'X']), 1);
    assert.equal(gateOf('OR', [1, 'X']), 1);
    assert.equal(gateOf('NOR', [1, 'X']), 0);
    assert.equal(gateOf('XOR', [1, 'X']), 'X');
    assert.equal(gateOf('AND', [1, 'X']), 'X');
  });
  it('the 74266 gives the XNOR of each pair', () => {
    const pins: Pins = { '1': 1, '2': 1, '4': 0, '5': 1, '9': 0, '10': 0, '12': 1, '13': 0 };
    const y = out(CELL_74266, pins);
    assert.deepEqual([y['3'], y['6'], y['8'], y['11']], [1, 0, 1, 0]);
  });
  it('a gate of three inputs is the gate of the three: parity for XOR', () => {
    assert.equal(gateOf('XOR', [1, 1, 1]), 1);
    assert.equal(gateOf('XOR', [1, 1, 0]), 0);
    assert.equal(gateOf('NAND', [1, 1, 1]), 0);
    assert.equal(gateOf('NOR', [0, 0, 0]), 1);
  });
});

describe('the memory of a cell is saved as one number and comes back', () => {
  it('packs and unpacks every state of the 7474, 7476 and the 74194', () => {
    for (const spec of [CELL_7474, CELL_7476, CELL_74194, CELL_74175]) {
      const total = spec.radix.reduce((a, r) => a * r, 1);
      for (let n = 0; n < total; n += 1) {
        assert.equal(packFields(unpackFields(n, spec.radix), spec.radix), n, `${spec.name} ${n}`);
      }
    }
  });
  it('keeps the encoding of the parts that were saved before: the 7474 is q0 + 3 q1, the 7493 the count', () => {
    assert.equal(packFields([1, 2], CELL_7474.radix), 1 + 3 * 2);
    assert.equal(packFields([11], CELL_7493.radix), 11);
  });
});

describe('the 7474 D flip-flop', () => {
  const pins = (d: Level, clr: Level = 1, pre: Level = 1): Pins => ({
    '1': clr,
    '2': d,
    '4': pre,
    '3': 0,
  });
  it('takes D on a rise of the clock and holds it, whatever D does after', () => {
    let f = [0, 0];
    f = step(CELL_7474, f, pins(1));
    assert.deepEqual(f, [1, 0]);
    // D falls: nothing happens until the next edge.
    assert.deepEqual(CELL_7474.settle(f, levels(pins(0))).fields, [1, 0]);
    f = step(CELL_7474, f, pins(0));
    assert.deepEqual(f, [0, 0]);
  });
  it('clear and preset act at once, and together give a one on both outputs', () => {
    const clear = out(CELL_7474, pins(1, 0, 1), [1, 0]);
    assert.deepEqual([clear['5'], clear['6']], [0, 1]);
    const preset = out(CELL_7474, pins(0, 1, 0), [0, 0]);
    assert.deepEqual([preset['5'], preset['6']], [1, 0]);
    const both = out(CELL_7474, pins(0, 0, 0), [0, 0]);
    assert.deepEqual([both['5'], both['6']], [1, 1]);
  });
  it('does not clock while clear or preset is asserted', () => {
    assert.deepEqual(step(CELL_7474, [0, 0], pins(1, 0, 1)), [0, 0]);
  });
  it('an unknown D gives an unknown Q', () => {
    assert.deepEqual(step(CELL_7474, [0, 0], pins('X')), [2, 0]);
  });
});

describe('the 7476 JK flip-flop, on the falling edge', () => {
  // The function table of the data sheet: J, K, then Q before and Q after.
  const table: [Level, Level, Level, Level][] = [
    [0, 0, 0, 0],
    [0, 0, 1, 1],
    [0, 1, 0, 0],
    [0, 1, 1, 0],
    [1, 0, 0, 1],
    [1, 0, 1, 1],
    [1, 1, 0, 1],
    [1, 1, 1, 0],
  ];
  for (const [j, k, q, next] of table) {
    it(`J ${j} K ${k} with Q ${q} gives Q ${next}`, () => {
      const f = step(CELL_7476, [Number(q), 0], { '2': 1, '3': 1, '4': j, '16': k, '1': 1 });
      assert.equal(f[0], next);
    });
  }
  it('is the toggle flip-flop with J and K high: Q alternates, and the outputs are complements', () => {
    let f = [0, 0];
    const seen: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      f = step(CELL_7476, f, { '2': 1, '3': 1, '4': 1, '16': 1 });
      seen.push(f[0]!);
      const o = out(CELL_7476, { '2': 1, '3': 1 }, f);
      assert.equal(o['15'], f[0] as 0 | 1);
      assert.equal(o['14'], f[0] === 1 ? 0 : 1);
    }
    assert.deepEqual(seen, [1, 0, 1, 0, 1, 0]);
  });
  it('is the SR flip-flop with J as set and K as reset', () => {
    let f = [0, 0];
    f = step(CELL_7476, f, { '2': 1, '3': 1, '4': 1, '16': 0 });
    assert.equal(f[0], 1);
    f = step(CELL_7476, f, { '2': 1, '3': 1, '4': 0, '16': 1 });
    assert.equal(f[0], 0);
    f = step(CELL_7476, f, { '2': 1, '3': 1, '4': 0, '16': 0 });
    assert.equal(f[0], 0);
  });
  it('preset and clear act at once, in the order the data sheet gives', () => {
    assert.equal(out(CELL_7476, { '2': 0, '3': 1 })['15'], 1);
    assert.equal(out(CELL_7476, { '2': 1, '3': 0 }, [1, 0])['15'], 0);
  });
  it('an unknown J with K low and Q high still gives one', () => {
    const f = step(CELL_7476, [1, 0], { '2': 1, '3': 1, '4': 'X', '16': 0 });
    assert.equal(f[0], 1);
    const g = step(CELL_7476, [0, 0], { '2': 1, '3': 1, '4': 'X', '16': 0 });
    assert.equal(g[0], 2);
  });
});

describe('the 74175 register', () => {
  it('loads the four D inputs on a rise and clears at once', () => {
    const pins: Pins = { '1': 1, '4': 1, '5': 0, '12': 1, '13': 1 };
    const f = step(CELL_74175, [0, 0, 0, 0], pins);
    assert.deepEqual(f, [1, 0, 1, 1]);
    const o = out(CELL_74175, { '1': 1 }, f);
    assert.deepEqual([o['2'], o['7'], o['10'], o['15']], [1, 0, 1, 1]);
    assert.deepEqual([o['3'], o['6'], o['11'], o['14']], [0, 1, 0, 0]);
    const cleared = CELL_74175.settle(f, levels({ '1': 0 })).fields;
    assert.deepEqual(cleared, [0, 0, 0, 0]);
  });
});

describe('the 74194 universal shift register', () => {
  const run = (f: number[], pins: Pins): number[] => step(CELL_74194, f, { '1': 1, ...pins });
  it('loads in parallel with S1 S0 = 11', () => {
    assert.deepEqual(
      run([0, 0, 0, 0], { '9': 1, '10': 1, '3': 1, '4': 0, '5': 1, '6': 1 }),
      [1, 0, 1, 1],
    );
  });
  it('shifts right with 01: SR comes into QA and every bit moves toward QD', () => {
    let f = [0, 0, 0, 0];
    const seen: string[] = [];
    for (const sr of [1, 0, 1, 1, 0, 0, 0, 0]) {
      f = run(f, { '9': 1, '10': 0, '2': sr as Level });
      seen.push(f.join(''));
    }
    // The bits QA QB QC QD after each clock.
    assert.deepEqual(seen, ['1000', '0100', '1010', '1101', '0110', '0011', '0001', '0000']);
  });
  it('shifts left with 10: SL comes into QD and every bit moves toward QA', () => {
    let f = [0, 0, 0, 0];
    for (const sl of [1, 1, 0, 1]) f = run(f, { '9': 0, '10': 1, '7': sl as Level });
    assert.deepEqual(f, [1, 1, 0, 1]);
  });
  it('holds with 00, and clears at once', () => {
    assert.deepEqual(run([1, 0, 1, 0], { '9': 0, '10': 0 }), [1, 0, 1, 0]);
    assert.deepEqual(CELL_74194.settle([1, 1, 1, 1], levels({ '1': 0 })).fields, [0, 0, 0, 0]);
  });
  it('as a ring counter: one bit goes round, QD back to SR', () => {
    let f = [1, 0, 0, 0];
    const seen: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      f = run(f, { '9': 1, '10': 0, '2': f[3] === 1 ? 1 : 0 });
      seen.push(f.join(''));
    }
    assert.deepEqual(seen, ['0100', '0010', '0001', '1000', '0100']);
  });
  it('as a Johnson counter: the inverse of QD back to SR gives a sequence of eight', () => {
    let f = [0, 0, 0, 0];
    const seen: string[] = [];
    for (let i = 0; i < 8; i += 1) {
      f = run(f, { '9': 1, '10': 0, '2': f[3] === 1 ? 0 : 1 });
      seen.push(f.join(''));
    }
    assert.deepEqual(seen, ['1000', '1100', '1110', '1111', '0111', '0011', '0001', '0000']);
  });
});

describe('the counters count', () => {
  const readCount = (
    spec: CellSpec,
    fields: number[],
    pins: Pins,
    pinsQ: readonly string[],
  ): number => {
    const o = out(spec, pins, fields);
    return pinsQ.reduce((n, p, i) => n + (o[p] === 1 ? 2 ** i : 0), 0);
  };
  it('the 74161 counts 0 to 15 and back to 0, with RCO high at fifteen', () => {
    let f = startFields(CELL_74161);
    const pins: Pins = { '1': 1, '7': 1, '10': 1, '9': 1 };
    for (let n = 0; n < 40; n += 1) {
      assert.equal(readCount(CELL_74161, f, pins, ['14', '13', '12', '11']), n % 16);
      assert.equal(out(CELL_74161, pins, f)['15'], n % 16 === 15 ? 1 : 0);
      f = step(CELL_74161, f, pins);
    }
  });
  it('the 74161 holds without the enables, loads when LOAD is low, and clears at once; the 74163 clears on the clock', () => {
    const base: Pins = { '1': 1, '7': 1, '10': 1, '9': 1 };
    let f = step(CELL_74161, startFields(CELL_74161), base);
    f = step(CELL_74161, f, base);
    assert.equal(f[0], 2);
    assert.equal(step(CELL_74161, f, { ...base, '7': 0 })[0], 2);
    assert.equal(step(CELL_74161, f, { ...base, '10': 0 })[0], 2);
    // Load 1011 (A=1, B=1, C=0, D=1) = 11.
    assert.equal(step(CELL_74161, f, { ...base, '9': 0, '3': 1, '4': 1, '5': 0, '6': 1 })[0], 11);
    assert.equal(CELL_74161.settle(f, levels({ ...base, '1': 0 })).fields[0], 0);
    // The 74163 does not clear until the clock.
    assert.equal(CELL_74163.settle(f, levels({ ...base, '1': 0 })).fields[0], 2);
    assert.equal(step(CELL_74163, f, { ...base, '1': 0 })[0], 0);
  });
  it('the 74193 counts up from UP and down from DOWN, with borrow low at zero and carry low at fifteen', () => {
    const up: Pins = { '14': 0, '11': 1, '4': 1, '5': 1 };
    let f = startFields(CELL_74193);
    for (let n = 0; n < 17; n += 1) {
      assert.equal(readCount(CELL_74193, f, up, ['3', '2', '6', '7']), n % 16);
      f = step(CELL_74193, f, up, 0);
    }
    // One down from 1 is 0, and down from 0 is 15.
    f = [1];
    f = step(CELL_74193, f, up, 1);
    assert.equal(f[0], 0);
    assert.equal(out(CELL_74193, { ...up, '4': 0 }, f)['13'], 0);
    assert.equal(out(CELL_74193, { ...up, '4': 1 }, f)['13'], 1);
    f = step(CELL_74193, f, up, 1);
    assert.equal(f[0], 15);
    assert.equal(out(CELL_74193, { ...up, '5': 0 }, f)['12'], 0);
    // Counting needs the other clock input high.
    assert.equal(step(CELL_74193, [3], { ...up, '4': 0 }, 0)[0], 3);
    // The load is asynchronous and the clear overrides it.
    assert.equal(
      CELL_74193.settle([3], levels({ ...up, '11': 0, '15': 1, '1': 0, '10': 1, '9': 0 }))
        .fields[0],
      5,
    );
    assert.equal(CELL_74193.settle([3], levels({ ...up, '14': 1 })).fields[0], 0);
  });
  it('the 7490 counts 0 to 9 and then 0, and its reset and set-to-nine act at once', () => {
    let f = startFields(CELL_7490);
    const base: Pins = { '2': 0, '3': 0, '6': 0, '7': 0 };
    const seen: number[] = [];
    const value = (g: number[]): number => {
      const o = out(CELL_7490, base, g);
      return (
        (o['12'] as number) +
        2 * (o['9'] as number) +
        4 * (o['8'] as number) +
        8 * (o['11'] as number)
      );
    };
    // CKB is joined to QA, as the data sheet does for a BCD count: it is counting the falls of QA.
    for (let n = 0; n < 12; n += 1) {
      seen.push(value(f));
      const before = out(CELL_7490, base, f)['12'];
      f = step(CELL_7490, f, base, 0);
      const after = out(CELL_7490, base, f)['12'];
      if (before === 1 && after === 0) f = step(CELL_7490, f, base, 1);
    }
    assert.deepEqual(seen, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1]);
    assert.equal(CELL_7490.settle([6], levels({ ...base, '2': 1, '3': 1 })).fields[0], 0);
    assert.equal(CELL_7490.settle([6], levels({ ...base, '6': 1, '7': 1 })).fields[0], 9);
  });
  it('the 7493 counts the falls of QA through four bits and wraps', () => {
    let f = [0];
    const pins: Pins = { '2': 0, '3': 0 };
    for (let n = 0; n < 20; n += 1) {
      assert.equal(f[0], n % 16);
      const before = f[0]! & 1;
      f = step(CELL_7493, f, pins, 0);
      if (before === 1) f = step(CELL_7493, f, pins, 1);
    }
  });
});

describe('arithmetic: the 7483 adds, the 7485 compares, the converter divides by ten', () => {
  it('the 7483 adds every pair of four-bit numbers with every carry in', () => {
    for (let a = 0; a < 16; a += 1)
      for (let b = 0; b < 16; b += 1)
        for (const c of [0, 1]) {
          const pins: Pins = { '13': c as Level };
          bitsOf(a, 4).forEach((v, i) => (pins[['10', '8', '3', '1'][i]!] = v));
          bitsOf(b, 4).forEach((v, i) => (pins[['11', '7', '4', '16'][i]!] = v));
          const y = out(CELL_7483, pins);
          const sum = ['9', '6', '2', '15'].reduce((s, p, i) => s + (y[p] === 1 ? 2 ** i : 0), 0);
          const total = a + b + c;
          assert.equal(sum, total % 16, `${a} + ${b} + ${c}`);
          assert.equal(y['14'], total >= 16 ? 1 : 0, `carry of ${a} + ${b} + ${c}`);
        }
  });
  it('the 7483 gives an unknown sum only for the bits that depend on an unknown', () => {
    const pins: Pins = {
      '13': 0,
      '10': 1,
      '8': 0,
      '3': 0,
      '1': 0,
      '11': 1,
      '7': 'X',
      '4': 0,
      '16': 0,
    };
    const y = out(CELL_7483, pins);
    assert.equal(y['9'], 0);
    assert.equal(y['6'], 'X');
  });
  it('the 7485 compares every pair of four-bit numbers', () => {
    for (let a = 0; a < 16; a += 1)
      for (let b = 0; b < 16; b += 1) {
        const pins: Pins = { '4': 0, '3': 1, '2': 0 };
        bitsOf(a, 4).forEach((v, i) => (pins[['10', '12', '13', '15'][i]!] = v));
        bitsOf(b, 4).forEach((v, i) => (pins[['9', '11', '14', '1'][i]!] = v));
        const y = out(CELL_7485, pins);
        assert.deepEqual(
          [y['5'], y['6'], y['7']],
          [a > b ? 1 : 0, a === b ? 1 : 0, a < b ? 1 : 0],
          `${a} ? ${b}`,
        );
      }
  });
  it('the 7485 equal case follows the cascade inputs as the function table gives', () => {
    const equal = (gt: Level, eq: Level, lt: Level): Level[] => {
      const o = out(CELL_7485, {
        '10': 1,
        '9': 1,
        '12': 0,
        '11': 0,
        '13': 1,
        '14': 1,
        '15': 0,
        '1': 0,
        '4': gt,
        '3': eq,
        '2': lt,
      });
      return [o['5']!, o['6']!, o['7']!];
    };
    assert.deepEqual(equal(1, 0, 0), [1, 0, 0]);
    assert.deepEqual(equal(0, 1, 0), [0, 1, 0]);
    assert.deepEqual(equal(0, 0, 1), [0, 0, 1]);
    assert.deepEqual(equal(1, 0, 1), [0, 0, 0]);
    assert.deepEqual(equal(0, 0, 0), [1, 0, 1]);
  });
  it('the converter gives the tens and the units of every six-bit number', () => {
    for (let n = 0; n < 64; n += 1) {
      const pins: Pins = {};
      bitsOf(n, 6).forEach((v, i) => (pins[BCD_IN[i]!] = v));
      const y = out(CELL_BIN2BCD, pins);
      const digit = (ps: readonly string[]): number =>
        ps.reduce((s, p, i) => s + (y[p] === 1 ? 2 ** i : 0), 0);
      assert.equal(digit(BCD_TENS), Math.floor(n / 10), `tens of ${n}`);
      assert.equal(digit(BCD_UNITS), n % 10, `units of ${n}`);
    }
  });
});

describe('the 7447 seven-segment decoder', () => {
  // The segments that are lit for each digit, as every seven-segment table gives them.
  const lit = [
    'abcdef',
    'bc',
    'abdeg',
    'abcdg',
    'bcfg',
    'acdfg',
    'acdefg',
    'abc',
    'abcdefg',
    'abcdfg',
  ];
  const pinsOf = (n: number, extra: Pins = {}): Pins => {
    const p: Pins = { '3': 1, '5': 1, '4': 1, ...extra };
    bitsOf(n, 4).forEach((v, i) => (p[['7', '1', '2', '6'][i]!] = v));
    return p;
  };
  const shown = (y: Record<string, Level>): string =>
    Object.entries(SEGMENT_PINS)
      .filter(([, pin]) => y[pin] === 0)
      .map(([seg]) => seg)
      .join('');
  it('lights the segments of each digit 0 to 9, a segment being on when its output is low', () => {
    for (let n = 0; n < 10; n += 1)
      assert.equal(shown(out(CELL_7447, pinsOf(n))), lit[n], `digit ${n}`);
  });
  it('the lamp test lights all seven, the blanking input blanks all, and ripple blanking blanks a zero only', () => {
    assert.equal(shown(out(CELL_7447, pinsOf(8, { '3': 0 }))), 'abcdefg');
    assert.equal(shown(out(CELL_7447, pinsOf(5, { '4': 0, '3': 0 }))), '');
    assert.equal(shown(out(CELL_7447, pinsOf(0, { '5': 0 }))), '');
    assert.equal(shown(out(CELL_7447, pinsOf(3, { '5': 0 }))), 'abcdg');
  });
});

describe('a timing violation makes what is stored unknown', () => {
  it('the cells tell which fields are unknown and a violation sets them', () => {
    assert.deepEqual(violated(CELL_7474, [1, 0]), [2, 2]);
    assert.deepEqual(violated(CELL_74161, [7]), [16]);
    assert.deepEqual(violated(CELL_7493, [7]), [7]);
  });
});

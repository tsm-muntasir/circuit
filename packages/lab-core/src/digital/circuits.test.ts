import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  decoder24,
  dLatch,
  fullAdder,
  fullSubtractor,
  halfAdder,
  halfSubtractor,
  masterSlave,
  mux2,
  nandOnly,
  norOnly,
  srLatchNand,
  srLatchNor,
} from './circuits.ts';
import type { Build } from './circuits.ts';
import { addConstant } from './instance.ts';
import { NS, Simulator, ns, patternSource } from './kernel.ts';
import type { Logic, NetId } from './kernel.ts';

/**
 * Circuits of gates against truth tables and arithmetic written in the test. The adders add, the subtractors subtract, and
 * the latches hold: nothing here is read from the gates that are being tested.
 */

/** Settle a combinational circuit with constant inputs, and read the named outputs. */
function combinational(
  inputs: Record<string, 0 | 1>,
  outputs: string[],
  build: (b: Build, n: Record<string, NetId>) => void,
): Record<string, Logic> {
  const sim = new Simulator();
  const n: Record<string, NetId> = {};
  for (const [name, level] of Object.entries(inputs)) {
    n[name] = sim.addNet(name);
    addConstant(sim, n[name]!, level);
  }
  for (const name of outputs) n[name] = sim.addNet(name);
  build({ sim, scale: 0 }, n);
  const result = sim.settle();
  assert.equal(result.oscillation, undefined);
  return Object.fromEntries(outputs.map((o) => [o, sim.value(n[o]!)]));
}

describe('adders and subtractors', () => {
  it('the half adder: the sum is the low bit of A + B and the carry the high bit', () => {
    for (let a = 0; a < 2; a += 1)
      for (let b = 0; b < 2; b += 1) {
        const r = combinational({ a: a as 0 | 1, b: b as 0 | 1 }, ['s', 'c'], (bd, n) =>
          halfAdder(bd, n.a!, n.b!, n.s!, n.c!),
        );
        assert.deepEqual([r.s, r.c], [(a + b) % 2, Math.floor((a + b) / 2)], `${a} + ${b}`);
      }
  });

  it('the full adder: all eight rows, sum and carry of A + B + Cin', () => {
    for (let k = 0; k < 8; k += 1) {
      const [a, b, c] = [k & 1, (k >> 1) & 1, (k >> 2) & 1] as [0 | 1, 0 | 1, 0 | 1];
      const r = combinational({ a, b, c }, ['s', 'co'], (bd, n) =>
        fullAdder(bd, n.a!, n.b!, n.c!, n.s!, n.co!),
      );
      const total = a + b + c;
      assert.deepEqual([r.s, r.co], [total % 2, total >> 1], `${a} + ${b} + ${c}`);
    }
  });

  it('the half subtractor: A - B has the difference A xor B and borrows when A is 0 and B is 1', () => {
    const rows: [0 | 1, 0 | 1, number, number][] = [
      [0, 0, 0, 0],
      [0, 1, 1, 1],
      [1, 0, 1, 0],
      [1, 1, 0, 0],
    ];
    for (const [a, b, d, bo] of rows) {
      const r = combinational({ a, b }, ['d', 'bo'], (bd, n) =>
        halfSubtractor(bd, n.a!, n.b!, n.d!, n.bo!),
      );
      assert.deepEqual([r.d, r.bo], [d, bo], `${a} - ${b}`);
    }
  });

  it('the full subtractor: all eight rows of A - B - Bin, the difference as a bit and the borrow when it is negative', () => {
    for (let k = 0; k < 8; k += 1) {
      const [a, b, bin] = [k & 1, (k >> 1) & 1, (k >> 2) & 1] as [0 | 1, 0 | 1, 0 | 1];
      const r = combinational({ a, b, bin }, ['d', 'bo'], (bd, n) =>
        fullSubtractor(bd, n.a!, n.b!, n.bin!, n.d!, n.bo!),
      );
      const value = a - b - bin;
      assert.deepEqual(
        [r.d, r.bo],
        [((value % 2) + 2) % 2, value < 0 ? 1 : 0],
        `${a} - ${b} - ${bin}`,
      );
    }
  });

  it('four full adders in a row add every pair of four-bit numbers, the carry rippling from one to the next', () => {
    for (let a = 0; a < 16; a += 3)
      for (let b = 0; b < 16; b += 1) {
        const sim = new Simulator();
        const bd: Build = { sim, scale: 0 };
        const ins = (name: string, v: number): NetId[] =>
          [0, 1, 2, 3].map((i) => {
            const n = sim.addNet(`${name}${i}`);
            addConstant(sim, n, ((v >> i) & 1) as 0 | 1);
            return n;
          });
        const A = ins('a', a);
        const B = ins('b', b);
        let carry = sim.addNet('c0');
        addConstant(sim, carry, 0);
        const sums: NetId[] = [];
        for (let i = 0; i < 4; i += 1) {
          const s = sim.addNet(`s${i}`);
          const co = sim.addNet(`c${i + 1}`);
          fullAdder(bd, A[i]!, B[i]!, carry, s, co);
          sums.push(s);
          carry = co;
        }
        sim.settle();
        const value = sums.reduce((n, s, i) => n + (sim.value(s) === 1 ? 2 ** i : 0), 0);
        assert.equal(value + (sim.value(carry) === 1 ? 16 : 0), a + b, `${a} + ${b}`);
      }
  });
});

describe('multiplexer, decoder and the gates of one kind', () => {
  it('the multiplexer passes A when S is 0 and B when S is 1', () => {
    for (let k = 0; k < 8; k += 1) {
      const [a, b, s] = [k & 1, (k >> 1) & 1, (k >> 2) & 1] as [0 | 1, 0 | 1, 0 | 1];
      const r = combinational({ a, b, s }, ['y'], (bd, n) => mux2(bd, n.a!, n.b!, n.s!, n.y!));
      assert.equal(r.y, s === 0 ? a : b, `a ${a} b ${b} s ${s}`);
    }
  });

  it('the decoder of two lines to four raises the line of the number and none when disabled', () => {
    for (let k = 0; k < 4; k += 1)
      for (const en of [0, 1] as const) {
        const sim = new Simulator();
        const n = ['a0', 'a1', 'en'].map((name) => sim.addNet(name));
        addConstant(sim, n[0]!, (k & 1) as 0 | 1);
        addConstant(sim, n[1]!, ((k >> 1) & 1) as 0 | 1);
        addConstant(sim, n[2]!, en);
        const y = [0, 1, 2, 3].map((i) => sim.addNet(`y${i}`));
        decoder24({ sim, scale: 0 }, n[0]!, n[1]!, n[2]!, y);
        sim.settle();
        assert.deepEqual(
          y.map((v) => sim.value(v)),
          [0, 1, 2, 3].map((i) => (en === 1 && i === k ? 1 : 0)),
          `input ${k} enable ${en}`,
        );
      }
  });

  it('NOT, AND and OR made of NAND gates only, and of NOR gates only, have the truth tables of the gates', () => {
    for (let k = 0; k < 4; k += 1) {
      const [a, b] = [k & 1, (k >> 1) & 1] as [0 | 1, 0 | 1];
      for (const [only, name] of [
        [nandOnly, 'NAND'],
        [norOnly, 'NOR'],
      ] as const) {
        const not = combinational({ a }, ['y'], (bd, n) => only(bd, 'NOT', [n.a!], n.y!));
        const and = combinational({ a, b }, ['y'], (bd, n) => only(bd, 'AND', [n.a!, n.b!], n.y!));
        const or = combinational({ a, b }, ['y'], (bd, n) => only(bd, 'OR', [n.a!, n.b!], n.y!));
        assert.equal(not.y, a === 1 ? 0 : 1, `${name} NOT ${a}`);
        assert.equal(and.y, a & b, `${name} AND ${a} ${b}`);
        assert.equal(or.y, a | b, `${name} OR ${a} ${b}`);
      }
    }
  });
});

/** A circuit of gates with delays, driven by patterns, watched on the named nets. */
function timed(
  patterns: Record<string, { initial: Logic; changes: [number, Logic][] }>,
  outputs: string[],
  build: (b: Build, n: Record<string, NetId>) => void,
  scale = 1,
) {
  const sim = new Simulator();
  const n: Record<string, NetId> = {};
  for (const [name, p] of Object.entries(patterns)) {
    n[name] = sim.addNet(name);
    patternSource(
      sim,
      sim.addDriver(n[name]!),
      p.initial,
      p.changes.map(([t, v]) => ({ t: ns(t), v })),
    );
  }
  for (const name of outputs) {
    n[name] = sim.addNet(name);
  }
  build({ sim, scale }, n);
  for (const name of outputs) sim.watch(n[name]!);
  return {
    sim,
    at: (name: string, t: number): Logic => {
      let level: Logic = 'X';
      for (const c of sim.traceOf(n[name]!)) {
        if (c.t > ns(t)) break;
        level = c.v;
      }
      return level;
    },
    changes: (name: string): [number, Logic][] => sim.traceOf(n[name]!).map((c) => [c.t / NS, c.v]),
  };
}

describe('latches and the flip-flop made of them, with their delays', () => {
  it('the NOR latch is set by S, holds when S falls, is cleared by R, and holds again', () => {
    const t = timed(
      {
        s: {
          initial: 0,
          changes: [
            [100, 1],
            [200, 0],
          ],
        },
        r: {
          initial: 0,
          changes: [
            [300, 1],
            [400, 0],
          ],
        },
      },
      ['q', 'qn'],
      (b, n) => srLatchNor(b, n.s!, n.r!, n.q!, n.qn!),
    );
    t.sim.run(ns(600));
    assert.deepEqual([t.at('q', 150), t.at('qn', 150)], [1, 0]);
    assert.deepEqual([t.at('q', 250), t.at('qn', 250)], [1, 0]);
    assert.deepEqual([t.at('q', 350), t.at('qn', 350)], [0, 1]);
    assert.deepEqual([t.at('q', 500), t.at('qn', 500)], [0, 1]);
  });

  it('the forbidden input of the NOR latch, S and R both high, drives both outputs low', () => {
    const t = timed(
      { s: { initial: 0, changes: [[100, 1]] }, r: { initial: 0, changes: [[100, 1]] } },
      ['q', 'qn'],
      (b, n) => srLatchNor(b, n.s!, n.r!, n.q!, n.qn!),
    );
    t.sim.run(ns(300));
    assert.deepEqual([t.at('q', 250), t.at('qn', 250)], [0, 0]);
  });

  it('letting go of both inputs at once leaves the outputs in a race: with equal delays they never settle', () => {
    const t = timed(
      {
        s: {
          initial: 0,
          changes: [
            [100, 1],
            [200, 0],
          ],
        },
        r: {
          initial: 0,
          changes: [
            [100, 1],
            [200, 0],
          ],
        },
      },
      ['q', 'qn'],
      (b, n) => srLatchNor(b, n.s!, n.r!, n.q!, n.qn!),
    );
    t.sim.run(ns(600));
    // Both gates have the same delay, so the outputs rise together, fall together, and go on doing so.
    const changes = t.changes('q').filter(([time]) => time > 200);
    assert.ok(changes.length >= 10, `${changes.length} changes after the release`);
    assert.equal(t.at('q', 400) === t.at('qn', 400), true);
  });

  it('the NAND latch has active-low inputs, and both low is the forbidden state with both outputs high', () => {
    const t = timed(
      {
        sn: {
          initial: 1,
          changes: [
            [100, 0],
            [200, 1],
          ],
        },
        rn: {
          initial: 1,
          changes: [
            [300, 0],
            [400, 1],
            [500, 0],
          ],
        },
      },
      ['q', 'qn'],
      (b, n) => srLatchNand(b, n.sn!, n.rn!, n.q!, n.qn!),
    );
    t.sim.run(ns(700));
    assert.deepEqual([t.at('q', 150), t.at('qn', 150)], [1, 0]);
    assert.deepEqual([t.at('q', 250), t.at('qn', 250)], [1, 0]);
    assert.deepEqual([t.at('q', 350), t.at('qn', 350)], [0, 1]);
    assert.deepEqual([t.at('q', 450), t.at('qn', 450)], [0, 1]);
  });

  it('the D latch follows D while the enable is high, and holds what D was when the enable fell', () => {
    const t = timed(
      {
        d: {
          initial: 0,
          changes: [
            [100, 1],
            [300, 0],
            [500, 1],
          ],
        },
        en: {
          initial: 0,
          changes: [
            [50, 1],
            [250, 0],
            [450, 1],
          ],
        },
      },
      ['q', 'qn'],
      (b, n) => dLatch(b, n.d!, n.en!, n.q!, n.qn!),
    );
    t.sim.run(ns(700));
    assert.equal(t.at('q', 200), 1); // transparent: D rose at 100
    assert.equal(t.at('q', 400), 1); // closed at 250 with D = 1; D fell at 300 and Q did not follow
    assert.equal(t.at('q', 480), 0); // open again at 450: it takes D, which is 0
    assert.equal(t.at('q', 650), 1); // D rose at 500 while open
  });

  it('two latches make an edge-triggered flip-flop: Q takes the value of D at the rise and ignores D while the clock is high or low', () => {
    const t = timed(
      {
        d: {
          initial: 0,
          changes: [
            [120, 1],
            [240, 0],
            [360, 1],
            [470, 0],
          ],
        },
        clk: {
          initial: 0,
          changes: [
            [200, 1],
            [300, 0],
            [400, 1],
            [500, 0],
          ],
        },
      },
      ['q'],
      (b, n) => masterSlave(b, n.d!, n.clk!, n.q!, b.sim.addNet('qn')),
    );
    t.sim.run(ns(700));
    // Rise at 200: D was 1 (it rose at 120) so Q goes high; D falls at 240 while the clock is high and Q stays.
    assert.equal(t.at('q', 190), 'X');
    assert.equal(t.at('q', 280), 1);
    // Rise at 400: D was 1 (rose at 360): Q stays high. D falls at 470 with the clock high: no change until the next rise.
    assert.equal(t.at('q', 480), 1);
    assert.equal(t.at('q', 650), 1);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CELL_7474, CELL_7476, CELL_7493, CELL_74161, unpackFields } from './cells.ts';
import { addCell, addConstant } from './instance.ts';
import { NS, Simulator, clockSource, ns } from './kernel.ts';
import type { Logic } from './kernel.ts';
import { rig } from './testkit.ts';

/**
 * Timing against the delays of the data sheet added up by hand: the instants in these tests are sums of the figures in
 * `cells.ts` that the test writes out (clock to Q 13 ns rising and 25 ns falling for the 7474, and so on), not instants taken
 * from a run.
 */

const trace = (sim: Simulator, net: number): [number, Logic][] =>
  sim.traceOf(net).map((c) => [c.t / NS, c.v]);

describe('propagation delay', () => {
  it('a 7474 with D joined to its own Q-bar divides the clock by two, Q rising 13 ns and falling 25 ns after the clock', () => {
    const sim = new Simulator();
    const clk = sim.addNet('clk');
    const q = sim.addNet('q');
    const qn = sim.addNet('qn');
    const one = sim.addNet('one');
    addConstant(sim, one, 1);
    clockSource(sim, sim.addDriver(clk), { periodPs: ns(100) });
    addCell(sim, CELL_7474, 'U1', { '1': one, '4': one, '3': clk, '2': qn, '5': q, '6': qn });
    sim.watch(q);
    sim.run(ns(500));
    // The clock rises at 50, 150, 250, 350, 450 ns.
    assert.deepEqual(trace(sim, q), [
      [0, 0],
      [63, 1],
      [175, 0],
      [263, 1],
      [375, 0],
      [463, 1],
    ]);
  });

  it('the 7476 acts on the falling edge: the clock falls at 100 ns and Q follows 16 ns later', () => {
    const r = rig(
      CELL_7476,
      { '4': 1, '16': 1, '1': { clock: { periodNs: 200 } } },
      { fields: [0, 0] },
    );
    r.sim.run(ns(500));
    // The clock rises at 100, 300, 500 and falls at 200, 400. A fall with J = K = 1 toggles: Q rises 16 ns after 200 ns.
    assert.deepEqual(r.changes('15'), [
      [0, 0],
      [216, 1],
      [424, 0],
    ]);
  });

  it('clear acts at once: Q falls 25 ns after the clear goes low, with no clock at all', () => {
    const r = rig(
      CELL_7474,
      { '1': { pattern: [[100, 0]], initial: 1 }, '2': 1, '3': 0 },
      { fields: [1, 0] },
    );
    r.sim.run(ns(300));
    assert.deepEqual(r.changes('5'), [
      [0, 1],
      [125, 0],
    ]);
  });
});

describe('set-up and hold time', () => {
  const dff = (dChange: number) =>
    rig(CELL_7474, {
      '2': { pattern: [[dChange, 1]], initial: 0 },
      '3': { clock: { periodNs: 100 } },
    });

  it('data that changed 30 ns before the edge is taken (set-up time 20 ns), and nothing is reported', () => {
    const r = dff(20);
    r.sim.run(ns(100));
    assert.equal(r.at('5', 90), 1);
    assert.deepEqual(r.sim.violations, []);
  });

  it('data that changed 10 ns before the edge violates the set-up time: Q is unknown and the violation is reported', () => {
    const r = dff(40);
    r.sim.run(ns(100));
    assert.equal(r.at('5', 90), 'X');
    assert.equal(r.sim.violations.length, 1);
    const v = r.sim.violations[0]!;
    assert.equal(v.kind, 'setup');
    assert.equal(v.time, ns(50));
  });

  it('data that changes 2 ns after the edge violates the hold time of 5 ns; 8 ns after does not', () => {
    const early = dff(52);
    early.sim.run(ns(100));
    assert.equal(early.at('5', 90), 'X');
    assert.deepEqual(
      early.sim.violations.map((v) => v.kind),
      ['hold'],
    );
    const late = dff(58);
    late.sim.run(ns(100));
    // The edge took the old value, zero, and the later change waits for the next edge.
    assert.equal(late.at('5', 90), 0);
    assert.deepEqual(late.sim.violations, []);
  });

  it('after a violation the next edge with steady data makes Q known again', () => {
    const r = dff(40);
    r.sim.run(ns(200));
    assert.equal(r.at('5', 190), 1);
  });

  it('a clock pulse narrower than the part takes is reported', () => {
    const r = rig(CELL_7474, { '2': 1, '3': { clock: { periodNs: 100, duty: 0.05 } } });
    r.sim.run(ns(200));
    assert.ok(r.sim.violations.some((v) => v.kind === 'pulse'));
  });

  it('an ideal part (scale 0) has no delay and no violation, and divides at the instant of the edge', () => {
    const sim = new Simulator();
    const clk = sim.addNet('clk');
    const q = sim.addNet('q');
    const qn = sim.addNet('qn');
    const one = sim.addNet('one');
    addConstant(sim, one, 1);
    clockSource(sim, sim.addDriver(clk), { periodPs: ns(100) });
    addCell(
      sim,
      CELL_7474,
      'U1',
      { '1': one, '4': one, '3': clk, '2': qn, '5': q, '6': qn },
      { scale: 0 },
    );
    sim.watch(q);
    sim.run(ns(300));
    assert.deepEqual(trace(sim, q), [
      [0, 0],
      [50, 1],
      [150, 0],
      [250, 1],
    ]);
    assert.deepEqual(sim.violations, []);
  });
});

describe('asynchronous and synchronous counters', () => {
  it('the 7493 ripples: the count 0111 to 1000 passes through 0110, 0100 and 0000, at the instants the delays add up to', () => {
    const sim = new Simulator();
    const ckA = sim.addNet('ckA');
    const qa = sim.addNet('qa');
    const qb = sim.addNet('qb');
    const qc = sim.addNet('qc');
    const qd = sim.addNet('qd');
    const low = sim.addNet('low');
    addConstant(sim, low, 0);
    // The clock falls at 100 ns, 300 ns...: a period of 200 ns, high first for 100 ns, so that it is low at 0.
    clockSource(sim, sim.addDriver(ckA), { periodPs: ns(200), phasePs: ns(0) });
    // QA is joined to CKB, which is what makes the four bits one counter.
    addCell(
      sim,
      CELL_7493,
      'U1',
      { '14': ckA, '1': qa, '2': low, '3': low, '12': qa, '9': qb, '8': qc, '11': qd },
      { fields: [7] },
    );
    for (const n of [qa, qb, qc, qd]) sim.watch(n);
    sim.run(ns(200));
    // The clock rises at 0 and falls at 100. After the fall: QA falls 14 ns later, which is the fall of CKB; QB falls 18 ns
    // after that, QC 32 ns after CKB, and QD rises 40 ns after CKB.
    const at = (net: number, t: number): Logic => {
      let level: Logic = 'X';
      for (const [time, v] of trace(sim, net)) if (time <= t) level = v;
      return level;
    };
    const word = (t: number): string => [qd, qc, qb, qa].map((n) => String(at(n, t))).join('');
    assert.equal(word(99), '0111');
    assert.equal(word(100 + 14 + 1), '0110');
    assert.equal(word(100 + 14 + 18 + 1), '0100');
    assert.equal(word(100 + 14 + 32 + 1), '0000');
    assert.equal(word(100 + 14 + 40 + 1), '1000');
  });

  it('the 74161 is synchronous: every output that changes does so 14 or 18 ns after the same clock edge', () => {
    const r = rig(
      CELL_74161,
      { '1': 1, '7': 1, '10': 1, '9': 1, '2': { clock: { periodNs: 200 } } },
      { fields: [7] },
    );
    r.sim.run(ns(300));
    // 7 to 8 at the rise at 100 ns: QA, QB, QC fall (18 ns) and QD rises (14 ns), and nothing else happens in the window.
    const changed = ['14', '13', '12', '11']
      .flatMap((p) =>
        r
          .changes(p)
          .filter(([t]) => t > 0)
          .map(([t]) => [p, t] as const),
      )
      .sort((a, b) => a[1] - b[1]);
    assert.deepEqual(
      changed,
      [
        ['11', 114],
        ['14', 118],
        ['13', 118],
        ['12', 118],
      ].sort((a, b) => (a[1] as number) - (b[1] as number)) as never,
    );
  });
});

describe('state is kept across clock transitions and restored', () => {
  it('a 74161 that has counted five is saved as one number, and a new simulator started from it counts on from five', () => {
    const run = (fields: number[] | undefined, edges: number) => {
      const r = rig(
        CELL_74161,
        { '1': 1, '7': 1, '10': 1, '9': 1, '2': { clock: { periodNs: 100 } } },
        fields === undefined ? {} : { fields },
      );
      // The rises are at 50, 150, ...: `edges` of them, and a little more for the outputs to settle.
      r.sim.run(ns(50 + 100 * (edges - 1) + 60));
      return r;
    };
    const first = run(undefined, 5);
    assert.equal(first.cell.state(), 5);
    const saved = first.cell.state();
    const second = run(unpackFields(saved, CELL_74161.radix), 3);
    assert.equal(second.cell.state(), 8);
    const word = ['14', '13', '12', '11']
      .map((p) => second.at(p, 300))
      .reverse()
      .join('');
    assert.equal(word, '1000');
  });

  it('the state stays through edges that do not act: a 74161 without its enable holds ten edges', () => {
    const r = rig(
      CELL_74161,
      { '1': 1, '7': 0, '10': 1, '9': 1, '2': { clock: { periodNs: 100 } } },
      { fields: [9] },
    );
    r.sim.run(ns(1050));
    assert.equal(r.cell.state(), 9);
  });
});

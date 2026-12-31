import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addGate } from './instance.ts';
import { NS, Simulator, clockSource, levelAt, ns, patternSource } from './kernel.ts';
import type { Logic } from './kernel.ts';

/**
 * The event-driven kernel against what a gate, a delay and a clock are, written down in the test with nothing from the
 * kernel but its interface: the instants of the changes are those of the delays added up by hand.
 */

const changes = (sim: Simulator, net: number): [number, Logic][] =>
  sim.traceOf(net).map((c) => [c.t / NS, c.v]);

describe('delay', () => {
  it('an inverter follows its input after its delay: 9 ns going high and 10 ns going low', () => {
    const sim = new Simulator();
    const a = sim.addNet('a');
    const y = sim.addNet('y');
    const drive = sim.addDriver(a);
    patternSource(sim, drive, 0, [
      { t: ns(100), v: 1 },
      { t: ns(200), v: 0 },
    ]);
    addGate(sim, 'NOT', [a], y, { delay: { lh: 9, hl: 10 } });
    sim.watch(y);
    sim.run(ns(400));
    // The inverter starts high (input low), goes low 10 ns after the input rises, and high 9 ns after it falls.
    assert.deepEqual(changes(sim, y), [
      [0, 1],
      [110, 0],
      [209, 1],
    ]);
  });

  it('is inertial: a pulse shorter than the delay does not get through, a longer one does', () => {
    const run = (width: number): [number, Logic][] => {
      const sim = new Simulator();
      const a = sim.addNet('a');
      const y = sim.addNet('y');
      patternSource(sim, sim.addDriver(a), 0, [
        { t: ns(100), v: 1 },
        { t: ns(100 + width), v: 0 },
      ]);
      addGate(sim, 'BUF', [a], y, { delay: { lh: 14, hl: 14 } });
      sim.watch(y);
      sim.run(ns(300));
      return changes(sim, y);
    };
    assert.deepEqual(run(10), [[0, 0]]);
    assert.deepEqual(run(20), [
      [0, 0],
      [114, 1],
      [134, 0],
    ]);
  });

  it('the delays of a chain add: 40 inverters of 5 ns turn an edge at 100 ns into one at 300 ns', () => {
    const sim = new Simulator();
    const first = sim.addNet('n0');
    patternSource(sim, sim.addDriver(first), 0, [{ t: ns(100), v: 1 }]);
    let last = first;
    for (let i = 1; i <= 40; i += 1) {
      const n = sim.addNet(`n${i}`);
      addGate(sim, 'NOT', [last], n, { delay: { lh: 5, hl: 5 } });
      last = n;
    }
    sim.watch(last);
    sim.run(ns(400));
    // An even number of inverters: the output follows the input, 200 ns later.
    assert.deepEqual(changes(sim, last), [
      [0, 0],
      [300, 1],
    ]);
  });
});

describe('long chains do not depend on a count of passes', () => {
  it('a chain of 20000 inverters settles in one run, and the output is the input inverted an even number of times', () => {
    const sim = new Simulator();
    const first = sim.addNet('n0');
    const driver = sim.addDriver(first, 0);
    sim.setInitial(driver, 1);
    let last = first;
    for (let i = 1; i <= 20000; i += 1) {
      const n = sim.addNet(`n${i}`);
      addGate(sim, 'NOT', [last], n, { scale: 0 });
      last = n;
    }
    const settled = sim.settle();
    assert.equal(settled.oscillation, undefined);
    assert.equal(sim.value(last), 1);
    // An odd number of them from a low input.
    const again = new Simulator();
    const a = again.addNet('a');
    const d2 = again.addDriver(a, 0);
    again.setInitial(d2, 0);
    let end = a;
    for (let i = 1; i <= 20001; i += 1) {
      const n = again.addNet(`m${i}`);
      addGate(again, 'NOT', [end], n, { scale: 0 });
      end = n;
    }
    assert.equal(again.settle().oscillation, undefined);
    // 20001 inverters of a low input: high, then alternating, so the last is high.
    assert.equal(again.value(end), 1);
  });

  it('a chain of 5000 gates with delay carries an edge through in the sum of its delays', () => {
    const sim = new Simulator();
    const first = sim.addNet('n0');
    patternSource(sim, sim.addDriver(first), 0, [{ t: ns(10), v: 1 }]);
    let last = first;
    for (let i = 1; i <= 5000; i += 1) {
      const n = sim.addNet(`n${i}`);
      addGate(sim, 'BUF', [last], n, { delay: { lh: 2, hl: 2 } });
      last = n;
    }
    sim.watch(last);
    sim.run(ns(20000));
    assert.deepEqual(changes(sim, last), [
      [0, 0],
      [10 + 5000 * 2, 1],
    ]);
  });
});

describe('loops', () => {
  it('a ring of three inverting gates oscillates with a period of six delays once it is enabled', () => {
    const sim = new Simulator();
    const enable = sim.addNet('en');
    const a = sim.addNet('a');
    const b = sim.addNet('b');
    const c = sim.addNet('c');
    patternSource(sim, sim.addDriver(enable), 0, [{ t: ns(100), v: 1 }]);
    // With the enable low the NAND holds a high, b low and c high, which is at rest. Raised, it is an inverter.
    addGate(sim, 'NAND', [enable, c], a, { delay: { lh: 10, hl: 10 } });
    addGate(sim, 'NOT', [a], b, { delay: { lh: 10, hl: 10 } });
    addGate(sim, 'NOT', [b], c, { delay: { lh: 10, hl: 10 } });
    sim.watch(a);
    const result = sim.run(ns(500));
    assert.equal(result.oscillation, undefined);
    const rises = changes(sim, a)
      .filter(([t, v]) => t > 100 && v === 1)
      .map(([t]) => t);
    assert.ok(rises.length >= 5, `${rises.length} rises`);
    for (let i = 1; i < rises.length; i += 1) assert.equal(rises[i]! - rises[i - 1]!, 60);
  });

  it('a ring with no delay at all is reported as an oscillation and does not hang', () => {
    const sim = new Simulator();
    const a = sim.addNet('a');
    const b = sim.addNet('b');
    const c = sim.addNet('c');
    const da = addGate(sim, 'NOT', [c], a, { scale: 0 });
    const db = addGate(sim, 'NOT', [a], b, { scale: 0 });
    const dc = addGate(sim, 'NOT', [b], c, { scale: 0 });
    // Defined levels to start from (an unknown ring stays unknown): the ring has no state at rest.
    sim.setInitial(da, 1);
    sim.setInitial(db, 1);
    sim.setInitial(dc, 1);
    const result = sim.settle();
    assert.ok(result.oscillation !== undefined);
    assert.ok(result.oscillation.nets.length > 0);
  });

  it('an SR latch of two NOR gates holds its state, and the reset and set change it', () => {
    const sim = new Simulator();
    const s = sim.addNet('s');
    const r = sim.addNet('r');
    const q = sim.addNet('q');
    const qn = sim.addNet('qn');
    // Set at 100, released at 200; reset at 300, released at 400.
    patternSource(sim, sim.addDriver(s), 0, [
      { t: ns(100), v: 1 },
      { t: ns(200), v: 0 },
    ]);
    patternSource(sim, sim.addDriver(r), 0, [
      { t: ns(300), v: 1 },
      { t: ns(400), v: 0 },
    ]);
    addGate(sim, 'NOR', [r, qn], q, { delay: { lh: 10, hl: 10 } });
    addGate(sim, 'NOR', [s, q], qn, { delay: { lh: 12, hl: 12 } });
    sim.watch(q);
    sim.run(ns(600));
    const states = (t: number): Logic => levelAt(sim.traceOf(q), ns(t));
    assert.equal(states(250), 1);
    assert.equal(states(350), 0);
    assert.equal(states(550), 0);
  });
});

describe('clocks and resolution', () => {
  it('a clock of 1 MHz at 25 percent duty rises every 1000 ns and is high for 250 ns', () => {
    const sim = new Simulator();
    const clk = sim.addNet('clk');
    clockSource(sim, sim.addDriver(clk), { periodPs: ns(1000), duty: 0.25 });
    sim.watch(clk);
    sim.run(ns(3500));
    const tr = changes(sim, clk);
    const rises = tr.filter(([, v]) => v === 1).map(([t]) => t);
    const falls = tr.filter(([, v]) => v === 0 && true).map(([t]) => t);
    assert.deepEqual(rises, [750, 1750, 2750]);
    assert.deepEqual(
      falls.filter((t) => t > 0),
      [1000, 2000, 3000],
    );
  });

  it('two drivers that disagree make an unknown, and a pull-up reads high when nothing drives', () => {
    const sim = new Simulator();
    const n = sim.addNet('n', 1);
    const a = sim.addDriver(n, 'Z');
    const b = sim.addDriver(n, 'Z');
    assert.equal(sim.value(n), 1);
    sim.setInitial(a, 0);
    assert.equal(sim.value(n), 0);
    sim.setInitial(b, 1);
    assert.equal(sim.value(n), 'X');
    sim.setInitial(b, 'Z');
    assert.equal(sim.value(n), 0);
  });
});

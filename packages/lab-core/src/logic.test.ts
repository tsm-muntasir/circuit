import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ARMED,
  COUNTER_PINS,
  DFF_UNITS,
  LOGIC_DEVICES,
  MEMORY_START,
  clocked,
  evaluate,
  gate,
  powerMode,
  readLevel,
} from './logic.ts';
import type { Drive, Level, Levels, Memory } from './logic.ts';

const LEVELS: Level[] = [0, 1, 'X'];

describe('three-valued logic', () => {
  it('knows the truth tables of the gates for every pair of defined inputs', () => {
    const expect: Record<string, number[]> = {
      // Rows: a, b = 00, 01, 10, 11.
      NAND: [1, 1, 1, 0],
      NOR: [1, 0, 0, 0],
      AND: [0, 0, 0, 1],
      OR: [0, 1, 1, 1],
      XOR: [0, 1, 1, 0],
    };
    for (const [op, rows] of Object.entries(expect)) {
      [0, 1].forEach((a) =>
        [0, 1].forEach((b) =>
          assert.equal(
            gate(op as 'NAND', a as Level, b as Level),
            rows[a * 2 + b],
            `${op} ${a} ${b}`,
          ),
        ),
      );
    }
    assert.equal(gate('NOT', 0), 1);
    assert.equal(gate('NOT', 1), 0);
  });

  it('leaves a result undefined only when the defined inputs do not decide it', () => {
    assert.equal(gate('NAND', 0, 'X'), 1);
    assert.equal(gate('NAND', 1, 'X'), 'X');
    assert.equal(gate('NOR', 1, 'X'), 0);
    assert.equal(gate('NOR', 0, 'X'), 'X');
    assert.equal(gate('AND', 0, 'X'), 0);
    assert.equal(gate('OR', 1, 'X'), 1);
    for (const a of LEVELS) assert.equal(gate('XOR', a, 'X'), 'X');
    assert.equal(gate('NOT', 'X'), 'X');
  });

  it('reads a level from a voltage with a band between the thresholds', () => {
    assert.equal(readLevel(0), 0);
    assert.equal(readLevel(0.8), 0);
    assert.equal(readLevel(0.81), 'X');
    assert.equal(readLevel(1.99), 'X');
    assert.equal(readLevel(2), 1);
    assert.equal(readLevel(5), 1);
  });

  it('is powered between 4.5 and 5.5 volts, undefined outside that to 2.5, and off below', () => {
    assert.equal(powerMode(5), 'ok');
    assert.equal(powerMode(4.5), 'ok');
    assert.equal(powerMode(5.5), 'ok');
    assert.equal(powerMode(4.4), 'range');
    assert.equal(powerMode(6), 'range');
    assert.equal(powerMode(2.5), 'range');
    assert.equal(powerMode(2.4), 'off');
    assert.equal(powerMode(0), 'off');
    assert.equal(powerMode(Number.NaN), 'off');
  });
});

describe('the gates of the 74-series', () => {
  const gates: [string, string, (a: number, b: number) => number][] = [
    ['7400', 'NAND', (a, b) => 1 - (a & b)],
    ['7402', 'NOR', (a, b) => 1 - (a | b)],
    ['7408', 'AND', (a, b) => a & b],
    ['7432', 'OR', (a, b) => a | b],
    ['7486', 'XOR', (a, b) => a ^ b],
  ];
  for (const [name, op, f] of gates) {
    it(`${name} gives ${op} on each of its four gates, for each input pair, at its own pins`, () => {
      const device = LOGIC_DEVICES[name]!;
      assert.equal(device.kind, 'gates');
      if (device.kind !== 'gates') return;
      assert.equal(device.units.length, 4);
      for (const unit of device.units) {
        for (const a of [0, 1] as const)
          for (const b of [0, 1] as const) {
            const levels: Levels = { [unit.inputs[0]!]: a, [unit.inputs[1]!]: b };
            const { drives } = evaluate(device, MEMORY_START, levels, 'ok');
            assert.equal(
              drives[unit.output],
              f(a, b) === 1 ? 'H' : 'L',
              `${name} ${a}${b} at ${unit.output}`,
            );
          }
      }
    });
  }

  it('7404 inverts on each of its six gates', () => {
    const device = LOGIC_DEVICES['7404']!;
    assert.equal(device.outputs.length, 6);
    for (const out of device.outputs) {
      const unit = (device as Extract<typeof device, { kind: 'gates' }>).units.find(
        (u) => u.output === out,
      )!;
      for (const a of [0, 1] as const) {
        const { drives } = evaluate(device, MEMORY_START, { [unit.inputs[0]!]: a }, 'ok');
        assert.equal(drives[out], a === 1 ? 'L' : 'H');
      }
    }
  });

  it('uses every pin of the package once at most, and the supply pins are not among the others', () => {
    for (const device of Object.values(LOGIC_DEVICES)) {
      const pins = [...device.inputs, ...device.outputs];
      assert.equal(new Set(pins).size, pins.length, `${device.name}: a pin is used twice`);
      assert.ok(!pins.includes(device.vcc) && !pins.includes(device.gnd), device.name);
      for (const pin of [...pins, device.vcc, device.gnd]) {
        assert.ok(Number(pin) >= 1 && Number(pin) <= device.pins, `${device.name}: pin ${pin}`);
      }
    }
  });

  it('drives nothing with no supply, and an undefined level out of range, whatever the inputs', () => {
    const device = LOGIC_DEVICES['7400']!;
    const levels: Levels = { '1': 1, '2': 1 };
    assert.equal(evaluate(device, MEMORY_START, levels, 'off').drives['3'], 'Z');
    assert.equal(evaluate(device, MEMORY_START, levels, 'range').drives['3'], 'X');
  });
});

describe('the 7474 flip-flop', () => {
  const device = LOGIC_DEVICES['7474']!;
  const u = DFF_UNITS[0];
  const idle = (extra: Levels = {}): Levels => ({
    [u.clr]: 1,
    [u.pre]: 1,
    [u.d]: 0,
    [u.clk]: 0,
    [DFF_UNITS[1].clr]: 1,
    [DFF_UNITS[1].pre]: 1,
    [DFF_UNITS[1].d]: 0,
    [DFF_UNITS[1].clk]: 0,
    ...extra,
  });
  const armed = (state = 0): Memory => ({ state, clock: ARMED });
  const q1 = (m: Memory): number => m.state % 3;
  const outputs = (m: Memory, levels: Levels): Record<string, Drive> =>
    evaluate(device, m, levels, 'ok').drives as Record<string, Drive>;

  it('takes its data on the rising edge of the clock, and not on the falling edge or while the clock is high', () => {
    let m = armed();
    // D high, clock low then high: a rising edge.
    m = clocked(device, m, idle({ [u.d]: 1, [u.clk]: 1 }), 'ok');
    assert.equal(q1(m), 1);
    // The data changes while the clock is high: nothing happens.
    m = clocked(device, m, idle({ [u.d]: 0, [u.clk]: 1 }), 'ok');
    assert.equal(q1(m), 1);
    // The clock falls: nothing happens.
    m = clocked(device, m, idle({ [u.d]: 0, [u.clk]: 0 }), 'ok');
    assert.equal(q1(m), 1);
    // The next rising edge takes the 0.
    m = clocked(device, m, idle({ [u.d]: 0, [u.clk]: 1 }), 'ok');
    assert.equal(q1(m), 0);
  });

  it('shows Q and its complement', () => {
    const high = outputs(armed(1), idle());
    assert.equal(high[u.q], 'H');
    assert.equal(high[u.qn], 'L');
    const low = outputs(armed(0), idle());
    assert.equal(low[u.q], 'L');
    assert.equal(low[u.qn], 'H');
  });

  it('is cleared by a low clear and set by a low preset, at once and with no clock', () => {
    assert.equal(q1(evaluate(device, armed(1), idle({ [u.clr]: 0 }), 'ok').memory), 0);
    assert.equal(q1(evaluate(device, armed(0), idle({ [u.pre]: 0 }), 'ok').memory), 1);
    // A clock edge does not get past a clear.
    const m = clocked(device, armed(0), idle({ [u.d]: 1, [u.clk]: 1, [u.clr]: 0 }), 'ok');
    assert.equal(q1(m), 0);
  });

  it('gives a one on both outputs with clear and preset together', () => {
    const d = outputs(armed(0), idle({ [u.clr]: 0, [u.pre]: 0 }));
    assert.equal(d[u.q], 'H');
    assert.equal(d[u.qn], 'H');
  });

  it('has an undefined output when its data is undefined at the edge, and ignores an undefined clock', () => {
    const m = clocked(device, armed(0), idle({ [u.d]: 'X', [u.clk]: 1 }), 'ok');
    assert.equal(q1(m), 2);
    assert.equal(outputs(m, idle())[u.q], 'X');
    const same = clocked(device, armed(1), idle({ [u.d]: 0, [u.clk]: 'X' }), 'ok');
    assert.equal(q1(same), 1);
  });

  it('keeps its two flip-flops apart', () => {
    const v = DFF_UNITS[1];
    const m = clocked(device, armed(), idle({ [v.d]: 1, [v.clk]: 1 }), 'ok');
    assert.equal(m.state, 3);
  });

  it('does not take the supply coming on for a clock edge: the first look only reads the clock', () => {
    const first = clocked(device, MEMORY_START, idle({ [u.d]: 1, [u.clk]: 1 }), 'ok');
    assert.equal(q1(first), 0);
    assert.ok(first.clock & ARMED);
    assert.equal(first.clock & 1, 1);
    const second = clocked(device, first, idle({ [u.d]: 1, [u.clk]: 1 }), 'ok');
    assert.equal(q1(second), 0);
  });

  it('forgets when it has no supply, and is not clocked out of its range', () => {
    const off = evaluate(device, armed(1), idle(), 'off');
    assert.deepEqual(off.memory, MEMORY_START);
    const range = clocked(device, armed(0), idle({ [u.d]: 1, [u.clk]: 1 }), 'range');
    assert.equal(q1(range), 0);
  });
});

describe('the 7493 counter', () => {
  const device = LOGIC_DEVICES['7493']!;
  const { ckA, ckB, reset, q } = COUNTER_PINS;
  const levels = (a: Level, b: Level, r = 0 as Level): Levels => ({
    [ckA]: a,
    [ckB]: b,
    [reset[0]]: r,
    [reset[1]]: r,
  });
  const count = (m: Memory): number => m.state;

  it('counts on the falling edge of the first clock, as a stage of its own', () => {
    let m: Memory = { state: 0, clock: ARMED | 1 };
    m = clocked(device, m, levels(0, 0), 'ok');
    assert.equal(count(m), 1);
    m = clocked(device, m, levels(1, 0), 'ok');
    assert.equal(count(m), 1);
    m = clocked(device, m, levels(0, 0), 'ok');
    assert.equal(count(m), 0);
  });

  it('counts the other three stages on the falling edge of the second clock, to 7 and round to 0', () => {
    let m: Memory = { state: 0, clock: ARMED | 2 };
    const seen: number[] = [];
    for (let i = 0; i < 9; i += 1) {
      m = clocked(device, m, levels(0, 0), 'ok');
      seen.push(count(m) >> 1);
      m = clocked(device, m, levels(0, 1), 'ok');
    }
    assert.deepEqual(seen, [1, 2, 3, 4, 5, 6, 7, 0, 1]);
  });

  it('shows the count on QA to QD, with QA the least', () => {
    for (let n = 0; n < 16; n += 1) {
      const { drives } = evaluate(device, { state: n, clock: ARMED }, levels(0, 0), 'ok');
      q.forEach((pin, bit) => assert.equal(drives[pin], (n >> bit) & 1 ? 'H' : 'L', `${n} ${pin}`));
    }
  });

  it('is reset to zero at once by both resets high, and holds there against the clock', () => {
    const r = evaluate(device, { state: 11, clock: ARMED }, levels(0, 0, 1), 'ok');
    assert.equal(r.memory.state, 0);
    const held = clocked(device, { state: 0, clock: ARMED | 1 }, levels(0, 0, 1), 'ok');
    assert.equal(held.state, 0);
    // One reset alone does nothing.
    const one = evaluate(
      device,
      { state: 5, clock: ARMED },
      { ...levels(0, 0), [reset[0]]: 1 },
      'ok',
    );
    assert.equal(one.memory.state, 5);
  });

  it('has the supply on pins 5 and 10', () => {
    assert.equal(device.vcc, '5');
    assert.equal(device.gnd, '10');
  });
});

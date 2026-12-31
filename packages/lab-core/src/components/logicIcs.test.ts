import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LOGIC_DEVICES, MEMORY_START, clocked, drivesOfMemory, evaluate } from '../logic.ts';
import type { Drive, Level, Memory } from '../logic.ts';
import { withLogic } from '../simulate.ts';
import type { DmmDisplay } from '../simulate.ts';
import { Bench, apply } from '../testBench.ts';

/*
 * The 74138, 74139, 74148, 74151, 74153 and 74164. The expected outputs are the function tables of their data sheets,
 * written out here as tables and not worked out with the code that is tested. A pin is `H` or `L` as the model drives it.
 */

type Pins = Record<string, Level>;
const drives = (name: string, levels: Pins, memory: Memory = MEMORY_START): Record<string, Drive> =>
  evaluate(LOGIC_DEVICES[name]!, memory, levels, 'ok').drives;
const H = 'H';
const L = 'L';

describe('the 74138, a 3-to-8 decoder and demultiplexer', () => {
  // Pins: A 1, B 2, C 3, G2A 4, G2B 5, G1 6. Outputs Y0 to Y7 on 15, 14, 13, 12, 11, 10, 9, 7.
  const Y = ['15', '14', '13', '12', '11', '10', '9', '7'];
  const inputs = (n: number, g1: Level, g2a: Level, g2b: Level): Pins => ({
    '1': (n & 1) as Level,
    '2': ((n >> 1) & 1) as Level,
    '3': ((n >> 2) & 1) as Level,
    '4': g2a,
    '5': g2b,
    '6': g1,
  });

  for (let n = 0; n < 8; n += 1) {
    it(`address ${n}, enabled: only Y${n} is low`, () => {
      const out = drives('74138', inputs(n, 1, 0, 0));
      Y.forEach((pin, i) => assert.equal(out[pin], i === n ? L : H, `Y${i}`));
    });
  }

  it('is all high when any enable is wrong: G1 low, G2A high, or G2B high', () => {
    for (const [g1, g2a, g2b] of [
      [0, 0, 0],
      [1, 1, 0],
      [1, 0, 1],
      [0, 1, 1],
    ] as const) {
      const out = drives('74138', inputs(5, g1, g2a, g2b));
      for (const pin of Y) assert.equal(out[pin], H, `${g1}${g2a}${g2b} pin ${pin}`);
    }
  });

  it('as a demultiplexer, the data on G1 comes out inverted on the addressed output', () => {
    // G1 high is "data = 1": the addressed output goes low. G1 low is "data = 0": it stays high.
    assert.equal(drives('74138', inputs(2, 1, 0, 0))['13'], L);
    assert.equal(drives('74138', inputs(2, 0, 0, 0))['13'], H);
  });

  it('has undefined outputs when an address pin is undefined and it is enabled, and defined ones when it is not', () => {
    const open = { ...inputs(0, 1, 0, 0), '1': 'X' as Level };
    assert.equal(drives('74138', open)['15'], 'X');
    const disabled = { ...inputs(0, 0, 0, 0), '1': 'X' as Level };
    assert.equal(drives('74138', disabled)['15'], H);
  });
});

describe('the 74139, two 2-to-4 decoders', () => {
  // First decoder: G 1, A 2, B 3, Y0 to Y3 on 4, 5, 6, 7. Second: G 15, A 14, B 13, Y0 to Y3 on 12, 11, 10, 9.
  it('enabled, selects one output of each by its own address', () => {
    // First at address 2 (A low, B high), second at address 1 (A high, B low).
    const out = drives('74139', { '1': 0, '2': 0, '3': 1, '15': 0, '14': 1, '13': 0 });
    assert.deepEqual([out['4'], out['5'], out['6'], out['7']], [H, H, L, H]);
    assert.deepEqual([out['12'], out['11'], out['10'], out['9']], [H, L, H, H]);
  });

  it('is all high for a decoder whose enable is high, and does not disturb the other', () => {
    const out = drives('74139', { '1': 1, '2': 0, '3': 0, '15': 0, '14': 0, '13': 0 });
    assert.deepEqual([out['4'], out['5'], out['6'], out['7']], [H, H, H, H]);
    assert.deepEqual([out['12'], out['11'], out['10'], out['9']], [L, H, H, H]);
  });
});

describe('the 74148, an 8-to-3 priority encoder (all active low)', () => {
  // Inputs 0 to 7 on 10, 11, 12, 13, 1, 2, 3, 4; EI 5. Outputs A0 9, A1 7, A2 6, GS 14, EO 15.
  const IN = ['10', '11', '12', '13', '1', '2', '3', '4'];
  const lines = (low: number[], ei: Level = 0): Pins => ({
    ...Object.fromEntries(IN.map((p, i) => [p, low.includes(i) ? 0 : 1])),
    '5': ei,
  });
  const word = (o: Record<string, Drive>): string =>
    `${o['6']}${o['7']}${o['9']} GS=${o['14']} EO=${o['15']}`;

  // The data sheet's table: the highest input that is low is encoded as the inverse of its number.
  for (const [low, a2a1a0, gs, eo] of [
    [[7], 'LLL', 'L', 'H'],
    [[6], 'LLH', 'L', 'H'],
    [[5], 'LHL', 'L', 'H'],
    [[4], 'LHH', 'L', 'H'],
    [[3], 'HLL', 'L', 'H'],
    [[2], 'HLH', 'L', 'H'],
    [[1], 'HHL', 'L', 'H'],
    [[0], 'HHH', 'L', 'H'],
    [[3, 1, 0], 'HLL', 'L', 'H'],
    [[7, 0], 'LLL', 'L', 'H'],
  ] as const) {
    it(`with inputs ${low.join(', ')} low, A2 A1 A0 = ${a2a1a0}`, () => {
      assert.equal(word(drives('74148', lines([...low]))), `${a2a1a0} GS=${gs} EO=${eo}`);
    });
  }

  it('with no input low, all outputs are high, GS is high and EO is low: nothing to encode', () => {
    assert.equal(word(drives('74148', lines([]))), 'HHH GS=H EO=L');
  });

  it('with the enable input high, every output is high, including EO', () => {
    assert.equal(word(drives('74148', lines([3], 1))), 'HHH GS=H EO=H');
  });
});

describe('the 74151, an 8-to-1 multiplexer', () => {
  // D0 to D7 on 4, 3, 2, 1, 15, 14, 13, 12; A 11, B 10, C 9; strobe 7; Y 5, W 6 (the inverse of Y).
  const D = ['4', '3', '2', '1', '15', '14', '13', '12'];
  const mux = (select: number, data: number, strobe: Level = 0): Pins => ({
    ...Object.fromEntries(D.map((p, i) => [p, ((data >> i) & 1) as Level])),
    '11': (select & 1) as Level,
    '10': ((select >> 1) & 1) as Level,
    '9': ((select >> 2) & 1) as Level,
    '7': strobe,
  });

  for (let n = 0; n < 8; n += 1) {
    it(`address ${n} passes D${n}: high when only D${n} is high, low when only D${n} is low`, () => {
      const high = drives('74151', mux(n, 1 << n));
      assert.deepEqual([high['5'], high['6']], [H, L]);
      const low = drives('74151', mux(n, 0xff ^ (1 << n)));
      assert.deepEqual([low['5'], low['6']], [L, H]);
    });
  }

  it('is low (and W high) when the strobe is high, whatever the data', () => {
    const out = drives('74151', mux(3, 0xff, 1));
    assert.deepEqual([out['5'], out['6']], [L, H]);
  });
});

describe('the 74153, two 4-to-1 multiplexers', () => {
  // A 14 and B 2 in common. First: strobe 1, C0 to C3 on 6, 5, 4, 3, Y 7. Second: strobe 15, C0 to C3 on 10, 11, 12, 13, Y 9.
  it('selects the input the two address lines name, in each half', () => {
    for (let n = 0; n < 4; n += 1) {
      const first = ['6', '5', '4', '3'];
      const second = ['10', '11', '12', '13'];
      const levels: Pins = {
        '14': (n & 1) as Level,
        '2': ((n >> 1) & 1) as Level,
        '1': 0,
        '15': 0,
      };
      // Only input n of the first half is high; only input n of the second half is low.
      first.forEach((p, i) => (levels[p] = i === n ? 1 : 0));
      second.forEach((p, i) => (levels[p] = i === n ? 0 : 1));
      const out = drives('74153', levels);
      assert.equal(out['7'], H, `first half, address ${n}`);
      assert.equal(out['9'], L, `second half, address ${n}`);
    }
  });

  it('has its own strobe for each half', () => {
    const levels: Pins = { '14': 0, '2': 0, '1': 1, '15': 0, '6': 1, '10': 1 };
    for (const p of ['5', '4', '3', '11', '12', '13']) levels[p] = 1;
    const out = drives('74153', levels);
    assert.equal(out['7'], L, 'strobed off');
    assert.equal(out['9'], H, 'enabled');
  });
});

describe('the 74164, an 8-bit shift register with serial input (clear active low, shifts on the rising clock)', () => {
  // A 1, B 2, clock 8, clear 9, QA to QD on 3, 4, 5, 6, QE to QH on 10, 11, 12, 13.
  const Q = ['3', '4', '5', '6', '10', '11', '12', '13'];
  const device = LOGIC_DEVICES['74164']!;
  const outputs = (m: Memory): string => {
    const d = drivesOfMemory(device, m);
    return Q.map((p) => (d[p] === H ? '1' : '0')).join('');
  };
  /** Present the inputs to the part, then a clock rising from low to high. */
  function pulse(m: Memory, data: Level, clear: Level = 1): Memory {
    const base: Pins = { '1': data, '2': 1, '9': clear, '8': 0 };
    const armed = clocked(device, m, base, 'ok');
    return clocked(device, armed, { ...base, '8': 1 }, 'ok');
  }

  it('takes the data in at QA and moves it along one place on each rising edge', () => {
    let m: Memory = MEMORY_START;
    m = clocked(device, m, { '1': 1, '2': 1, '9': 1, '8': 0 }, 'ok');
    const seen: string[] = [];
    for (const bit of [1, 0, 1, 1, 0, 0, 0, 0, 0] as const) {
      m = pulse(m, bit);
      seen.push(outputs(m));
      // Take the clock low again before the next rise.
      m = clocked(device, m, { '1': bit, '2': 1, '9': 1, '8': 0 }, 'ok');
    }
    assert.deepEqual(seen, [
      '10000000',
      '01000000',
      '10100000',
      '11010000',
      '01101000',
      '00110100',
      '00011010',
      '00001101',
      '00000110',
    ]);
  });

  it('ANDs the two data inputs: a 0 on either shifts in a 0', () => {
    let m: Memory = clocked(device, MEMORY_START, { '1': 1, '2': 0, '9': 1, '8': 0 }, 'ok');
    m = clocked(device, m, { '1': 1, '2': 0, '9': 1, '8': 1 }, 'ok');
    assert.equal(outputs(m), '00000000');
  });

  it('is cleared at once by a low clear, with no clock', () => {
    const full: Memory = { state: 0xff, clock: 16 };
    assert.equal(outputs(full), '11111111');
    const out = evaluate(device, full, { '1': 1, '2': 1, '9': 0, '8': 0 }, 'ok');
    assert.equal(out.memory.state, 0);
  });

  it('does not shift while the clear is held low, nor on a falling edge', () => {
    let m: Memory = clocked(device, MEMORY_START, { '1': 1, '2': 1, '9': 1, '8': 1 }, 'ok');
    m = clocked(device, m, { '1': 1, '2': 1, '9': 1, '8': 0 }, 'ok');
    assert.equal(m.state, 0, 'a fall is not an edge');
    m = clocked(device, m, { '1': 1, '2': 1, '9': 0, '8': 1 }, 'ok');
    assert.equal(m.state, 0, 'held in clear');
  });
});

describe('the logic ICs on a bench', () => {
  // The supply is the rails of the board: the plus on the upper rail, the minus on the lower. DIP16 at f1: pins 1 to 8 are
  // columns 1 to 8 of the lower half, pins 9 to 16 columns 8 to 1 of the upper half.
  const hole = (pin: number, lower: string, upper: string): string =>
    pin <= 8 ? `${lower}${pin}` : `${upper}${17 - pin}`;

  function decoder(address: number, probePin: number) {
    const b = new Bench();
    const psu = b.psu({ voltage: 5, currentLimit: 1 });
    b.part('ic-dip16', 'f1', { device: '74138' });
    b.lead(psu, 'POS', 'T+1');
    b.lead(psu, 'NEG', 'T-1');
    // Vcc pin 16 and ground pin 8.
    b.jumper(hole(16, 'h', 'b'), 'T+2');
    b.jumper(hole(8, 'h', 'b'), 'T-2');
    // The address on pins 1, 2, 3; G1 high on 6; G2A and G2B low on 4 and 5.
    let plus = 3;
    let minus = 3;
    for (const [pin, high] of [
      [1, (address & 1) === 1],
      [2, (address & 2) === 2],
      [3, (address & 4) === 4],
      [4, false],
      [5, false],
      [6, true],
    ] as const) {
      if (high) b.jumper(hole(pin, 'i', 'c'), `T+${plus++}`);
      else b.jumper(hole(pin, 'i', 'c'), `T-${minus++}`);
    }
    const dmm = b.dmm({ mode: 'vdc' });
    b.lead(dmm, 'VOHM', hole(probePin, 'g', 'd'));
    b.lead(dmm, 'COM', 'T-20');
    return { b, dmm };
  }
  const volts = (o: ReturnType<typeof decoder>): number =>
    (o.b.run().displays[o.dmm] as DmmDisplay).value!;

  it('74138 at address 5: Y5 (pin 10) is a TTL low and Y4 (pin 11) a TTL high, on the pins of the data sheet', () => {
    const low = volts(decoder(5, 10));
    const high = volts(decoder(5, 11));
    assert.ok(low < 0.4, `Y5 ${low}`);
    assert.ok(high > 2.4, `Y4 ${high}`);
  });

  it('74138 at address 0: Y0 (pin 15) is low and Y5 (pin 10) is high', () => {
    assert.ok(volts(decoder(0, 15)) < 0.4);
    assert.ok(volts(decoder(0, 10)) > 2.4);
  });

  it('a 74164 on a bench shifts a 1 in on a rising clock, and keeps it in the file', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5, currentLimit: 1 });
    const sr = b.part('ic-dip14', 'f1', { device: '74164' });
    // Pins 1 to 7 are columns 1 to 7 of the lower half, 8 to 14 columns 7 to 1 of the upper half.
    b.lead(psu, 'POS', 'T+1');
    b.lead(psu, 'NEG', 'T-1');
    b.jumper('b1', 'T+2');
    b.jumper('h7', 'T-2');
    // The data (pins 1 and 2) high, the clear (pin 9, column 6 upper) high, the clock (pin 8, column 7 upper) on a lead
    // that is taken from the minus rail to the plus rail.
    b.jumper('h1', 'T+3');
    b.jumper('h2', 'T+4');
    b.jumper('b6', 'T+5');
    b.jumper('b7', 'T-3');
    let s = b.run();
    b.doc = withLogic(b.doc, s.logic);
    assert.equal(s.logic[sr]!.state, 0);
    // Take the clock lead off the minus rail and put it on the plus rail: a rising clock.
    const clock = b.doc.wires.find((w) => w.a.kind === 'hole' && w.a.hole === 't/7/b')!;
    b.doc = apply(b.doc, { type: 'delete', targets: [{ kind: 'wire', id: clock.id }] });
    b.jumper('b7', 'T+6');
    s = b.run();
    assert.equal(s.logic[sr]!.state, 1);
  });
});

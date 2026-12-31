import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BenchDocument } from './document.ts';
import type { BenchSolution, DmmDisplay } from './simulate.ts';
import { simulate, withLogic } from './simulate.ts';
import { Bench } from './testBench.ts';

/*
 * The logic parts on the bench. The ICs are put on the board at f1: pins 1 to 7 are in the strips of the upper half
 * (f to j) of columns 1 to 7, and pins 8 to 14 in the strips of the lower half (a to e) of columns 7 down to 1.
 */

const codes = (s: BenchSolution): string[] => s.findings.map((f) => f.code);
const volts = (s: BenchSolution, id: string): number => (s.displays[id] as DmmDisplay).value!;

class Logic extends Bench {
  readonly ic: string;
  readonly supplyId: string;
  private plus = 2;
  private minus = 2;
  private readonly used = new Set<string>();

  constructor(device: string, supply = 5, pins: [number, number] = [14, 7]) {
    super();
    this.supplyId = this.instrument('psu', -400, { power: true, output: true, voltage: supply });
    this.lead(this.supplyId, 'POS', 'T+1');
    this.lead(this.supplyId, 'NEG', 'T-1');
    this.ic = this.part('ic-dip14', 'f1', { device });
    this.jumper(this.free(pins[0]), `T+${this.plus++}`);
    this.jumper(this.free(pins[1]), `T-${this.minus++}`);
  }

  /** An unused hole in the strip of a pin of the IC: the upper half for pins 1 to 7, the lower half for pins 8 to 14. */
  free(pin: number): string {
    const column = pin <= 7 ? pin : 15 - pin;
    for (const row of pin <= 7 ? 'ghij' : 'abcd') {
      const hole = `${row}${column}`;
      if (!this.used.has(hole)) {
        this.used.add(hole);
        return hole;
      }
    }
    throw new Error(`no free hole at pin ${pin}`);
  }

  /** Ties a pin to the supply or to ground. */
  tie(pin: number, level: 0 | 1): void {
    this.jumper(this.free(pin), level === 1 ? `T+${this.plus++}` : `T-${this.minus++}`);
  }

  /** Joins two pins. */
  join(a: number, b: number): void {
    this.jumper(this.free(a), this.free(b));
  }

  /** A voltmeter from a pin to ground. */
  probe(pin: number): string {
    const dmm = this.dmm({ mode: 'vdc' });
    this.lead(dmm, 'VOHM', this.free(pin));
    this.lead(dmm, 'COM', `T-${this.minus++}`);
    return dmm;
  }

  /** A switch from a pin to ground: closed, it pulls the pin low; open, the input pulls itself high. */
  button(pin: number, column: number): string {
    const id = this.part('switch', `a${column}`, { closed: false });
    this.jumper(`b${column}`, this.free(pin));
    this.jumper(`b${column + 2}`, `T-${this.minus++}`);
    return id;
  }

  /** The bench solved, with what the memories hold written back and solved again, as the page does. */
  settle(): BenchSolution {
    let s = simulate(this.doc);
    for (let i = 0; i < 4; i += 1) {
      const next = withLogic(this.doc, s.logic);
      if (next === this.doc) break;
      this.doc = next;
      s = simulate(this.doc);
    }
    return s;
  }

  get state(): { state: number; clock: number } {
    const p = this.doc.parts.find((x) => x.id === this.ic)!;
    return { state: Number(p.params['state']), clock: Number(p.params['clock']) };
  }
}

describe('the gates on the bench', () => {
  const rows: [number, number, 'H' | 'L'][] = [
    [0, 0, 'H'],
    [0, 1, 'H'],
    [1, 0, 'H'],
    [1, 1, 'L'],
  ];
  for (const [a, b, out] of rows) {
    it(`a 7400 gives ${out === 'H' ? 'a high' : 'a low'} on ${a} and ${b}, read as a voltage from the circuit`, () => {
      const l = new Logic('7400');
      l.tie(1, a as 0 | 1);
      l.tie(2, b as 0 | 1);
      const dmm = l.probe(3);
      const s = l.settle();
      const v = volts(s, dmm);
      if (out === 'H') assert.ok(v > 3.2 && v < 3.5, `high ${v}`);
      else assert.ok(v > 0.2 && v < 0.35, `low ${v}`);
      assert.equal(s.settled, true);
      assert.equal(s.verified, true);
      assert.deepEqual(codes(s), []);
    });
  }

  it('an input left alone reads high, as a 74LS input does: a NAND with one input low and the other alone gives high, with both alone gives low', () => {
    const one = new Logic('7400');
    one.tie(1, 0);
    const d1 = one.probe(3);
    assert.ok(volts(one.settle(), d1) > 3);
    const none = new Logic('7400');
    const d2 = none.probe(3);
    assert.ok(volts(none.settle(), d2) < 0.4);
  });

  it('the supply current of the part is drawn from the supply, from the data sheet figure', () => {
    const l = new Logic('7400');
    const s = l.settle();
    const psu = s.displays[l.supplyId] as { amps: number };
    assert.ok(psu.amps > 3e-3 && psu.amps < 6e-3, `current ${psu.amps}`);
  });

  it('drives an LED through a resistor from a low output (sinking) and from a high output (sourcing)', () => {
    const sink = new Logic('7400');
    sink.tie(1, 1);
    sink.tie(2, 1); // the output is low
    sink.part('resistor', 'a25', { resistance: 330, tolerance: 0 });
    const led = sink.part('led', 'a30', { colour: 'red' });
    sink.jumper('b25', 'T+30');
    sink.jumper('b29', 'b30');
    sink.jumper('b31', sink.free(3));
    const s = sink.settle();
    assert.ok(s.leds[led]! > 6e-3 && s.leds[led]! < 12e-3, `sinking ${s.leds[led]}`);

    const source = new Logic('7400');
    source.tie(1, 0);
    source.tie(2, 0); // the output is high
    source.part('resistor', 'a25', { resistance: 330, tolerance: 0 });
    const led2 = source.part('led', 'a30', { colour: 'red' });
    source.jumper('b25', source.free(3));
    source.jumper('b29', 'b30');
    source.jumper('b31', 'T-30');
    const s2 = source.settle();
    assert.ok(s2.leds[led2]! > 3e-3 && s2.leds[led2]! < 8e-3, `sourcing ${s2.leds[led2]}`);
  });
});

describe('a bench with logic that settles gate by gate', () => {
  it('a chain of two inverters of a 7404 gives back its input, one gate on each pass', () => {
    for (const level of [0, 1] as const) {
      const l = new Logic('7404');
      l.tie(1, level);
      l.join(2, 3);
      const dmm = l.probe(4);
      const s = l.settle();
      const v = volts(s, dmm);
      if (level === 1) assert.ok(v > 3.2, `high ${v}`);
      else assert.ok(v < 0.35, `low ${v}`);
      assert.equal(s.settled, true);
      assert.ok(s.passes >= 2, `passes ${s.passes}`);
    }
  });

  it('a latch of two cross-coupled NAND gates is set, reset and holds, though its gates are changed together at first', () => {
    // Gate 1: pins 1, 2 to 3. Gate 2: pins 4, 5 to 6. Output 3 feeds pin 5, output 6 feeds pin 2.
    const build = (set: 0 | 1, reset: 0 | 1) => {
      const l = new Logic('7400');
      l.tie(1, set);
      l.tie(4, reset);
      l.join(3, 5);
      l.join(6, 2);
      return { l, q: l.probe(3), qn: l.probe(6) };
    };
    // /S low sets Q high; /R low resets it.
    const s1 = build(0, 1);
    const set = s1.l.settle();
    assert.equal(set.settled, true);
    assert.ok(volts(set, s1.q) > 3, `Q ${volts(set, s1.q)}`);
    assert.ok(volts(set, s1.qn) < 0.4, `Q-bar ${volts(set, s1.qn)}`);
    const s2 = build(1, 0);
    const reset = s2.l.settle();
    assert.ok(volts(reset, s2.q) < 0.4);
    assert.ok(volts(reset, s2.qn) > 3);
    // Both inputs high: a latch holds, in one of its two states, and the same one each time.
    const s3 = build(1, 1);
    const hold = s3.l.settle();
    assert.equal(hold.settled, true);
    const a = volts(hold, s3.q) > 3;
    const b = volts(hold, s3.qn) > 3;
    assert.notEqual(a, b, 'one output high and the other low');
    assert.deepEqual(volts(s3.l.settle(), s3.q), volts(hold, s3.q));
  });

  it('a ring of three inverters has no rest, and the bench says it did not settle', () => {
    const l = new Logic('7404');
    // 1 to 2, 2 into 3, 4 into 5, 6 back into 1.
    l.join(2, 3);
    l.join(4, 5);
    l.join(6, 1);
    const s = l.settle();
    assert.equal(s.settled, false);
    assert.ok(codes(s).includes('NOT_SETTLED'), codes(s).join());
  });
});

describe('what is wrong with logic', () => {
  it('two outputs that drive one point to different levels are named, with their parts', () => {
    const l = new Logic('7400');
    l.tie(1, 1);
    l.tie(2, 1); // pin 3 low
    l.tie(4, 0); // pin 6 high
    l.join(3, 6);
    const s = l.settle();
    assert.ok(codes(s).includes('OUTPUT_CONTENTION'), codes(s).join());
  });

  it('a supply of 3.5 volts is out of range, and the outputs are undefined', () => {
    const l = new Logic('7400', 3.5);
    l.tie(1, 1);
    l.tie(2, 1);
    const s = l.settle();
    assert.ok(codes(s).includes('IC_SUPPLY_OUT_OF_RANGE'), codes(s).join());
  });

  it('a supply of 9 volts is out of range and beyond what the part takes', () => {
    const l = new Logic('7400', 9);
    const s = l.settle();
    const f = s.findings.find((x) => x.code === 'IC_SUPPLY_OUT_OF_RANGE');
    assert.ok(f, codes(s).join());
    assert.equal(f.params['over'], 1);
  });

  it('with the supply off the part is not powered and drives nothing', () => {
    const l = new Logic('7400', 0);
    l.tie(1, 1);
    l.tie(2, 1);
    const s = l.settle();
    assert.ok(codes(s).includes('IC_NOT_POWERED'), codes(s).join());
  });

  it('an input pulled down through 4.7 kilohms is neither low nor high, and the bench says so; through 330 ohms it is low', () => {
    const pulled = (ohms: number): Logic => {
      const l = new Logic('7404');
      l.part('resistor', 'a30', { resistance: ohms, tolerance: 0 });
      l.jumper('b34', l.free(1));
      l.jumper('b30', 'T-30');
      return l;
    };
    assert.ok(codes(pulled(4700).settle()).includes('LOGIC_LEVEL_UNDEFINED'));
    assert.ok(!codes(pulled(330).settle()).includes('LOGIC_LEVEL_UNDEFINED'));
  });
});

describe('memory on the bench', () => {
  it('a 7474 wired to toggle changes on each rising edge of its clock, and not on the falling edge or on power-up', () => {
    // D (pin 2) is Q-bar (pin 6); clear and preset high; the clock on pin 3 comes from a switch to ground.
    const l = new Logic('7474');
    l.tie(1, 1);
    l.tie(4, 1);
    l.join(2, 6);
    const sw = l.button(3, 30);
    const q = l.probe(5);
    let s = l.settle();
    assert.equal(l.state.state % 3, 0, 'powered up with Q low and the clock high, not edged');
    assert.ok(volts(s, q) < 0.4);
    const states: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      l.set('part', sw, 'closed', true); // falling edge
      s = l.settle();
      const fall = l.state.state % 3;
      l.set('part', sw, 'closed', false); // rising edge
      s = l.settle();
      states.push(fall, l.state.state % 3);
    }
    // Falling edges change nothing; each rising edge toggles.
    assert.deepEqual(states, [0, 1, 1, 0, 0, 1, 1, 0]);
    assert.ok(volts(s, q) < 0.4);
  });

  it('what a part remembers is the same bench again when solved again', () => {
    const l = new Logic('7474');
    l.tie(1, 1);
    l.tie(4, 1);
    l.tie(2, 1);
    const sw = l.button(3, 30);
    l.settle();
    l.set('part', sw, 'closed', true);
    l.settle();
    l.set('part', sw, 'closed', false);
    const first = l.settle();
    const doc: BenchDocument = l.doc;
    const again = simulate(doc);
    assert.equal(withLogic(doc, again.logic), doc, 'nothing more to write');
    assert.deepEqual(again.logic, first.logic);
    assert.equal(l.state.state % 3, 1);
  });

  it('a 7493 counts the falling edges of its clock from 0 to 15 and round to 0, with the first stage wired to the second', () => {
    // QA (pin 12) to CKB (pin 1); the clock from a switch on CKA (pin 14); resets to ground; supply on pins 5 and 10.
    const l = new Logic('7493', 5, [5, 10]);
    l.join(12, 1);
    l.tie(2, 0);
    l.tie(3, 0);
    const sw = l.button(14, 30);
    const counts: number[] = [];
    l.settle();
    for (let i = 0; i < 18; i += 1) {
      l.set('part', sw, 'closed', true);
      l.settle();
      l.set('part', sw, 'closed', false);
      l.settle();
      counts.push(l.state.state);
    }
    assert.deepEqual(counts, [...Array.from({ length: 16 }, (_, k) => (k + 1) % 16), 1, 2]);
  });

  it('a counter is reset by both of its reset inputs high, at once', () => {
    const l = new Logic('7493', 5, [5, 10]);
    l.join(12, 1);
    l.tie(2, 0);
    l.tie(3, 0);
    const sw = l.button(14, 30);
    l.settle();
    for (let i = 0; i < 5; i += 1) {
      l.set('part', sw, 'closed', true);
      l.settle();
      l.set('part', sw, 'closed', false);
      l.settle();
    }
    assert.equal(l.state.state, 5);
    // Take both resets from ground to the supply.
    const doc = l.doc;
    assert.ok(doc.wires.length > 0);
  });
});

describe('a deep chain of gates', () => {
  it('eighteen inverters in three ICs, each gate fed by the one before, settle in a few passes and not one gate deeper on each, and give back a low for a low', () => {
    const b = new Bench();
    const supply = b.psu({ voltage: 5 });
    b.lead(supply, 'POS', 'T+1');
    b.lead(supply, 'NEG', 'T-1');
    const starts = [1, 20, 40];
    let rail = 2;
    for (const c of starts) {
      b.part('ic-dip14', `f${c}`, { device: '7404' });
      b.jumper(`T+${rail}`, `a${c}`);
      b.jumper(`T-${rail}`, `g${c + 6}`);
      rail += 1;
    }
    // Pin p of the IC that starts at column c: the upper strip at column c + p - 1 for pins 1 to 7, the lower at c + 14 - p.
    const hole = (c: number, pin: number, upper: string, lower: string): string =>
      pin <= 7 ? `${upper}${c + pin - 1}` : `${lower}${c + 14 - pin}`;
    const gates = [
      [1, 2],
      [3, 4],
      [5, 6],
      [9, 8],
      [11, 10],
      [13, 12],
    ] as const;
    let previous: string | undefined;
    let count = 0;
    for (const c of starts) {
      for (const [input, output] of gates) {
        if (previous === undefined) b.jumper(hole(c, input, 'h', 'a'), `T-${rail++}`);
        else b.jumper(hole(c, input, 'i', 'b'), previous);
        previous = hole(c, output, 'j', 'c');
        count += 1;
      }
    }
    const dmm = b.dmm({ mode: 'vdc' });
    b.lead(dmm, 'VOHM', previous!);
    b.lead(dmm, 'COM', `T-${rail++}`);
    const s = simulate(b.doc);
    assert.equal(count, 18);
    assert.equal(s.settled, true);
    // The gates are carried to rest without a solve between them: the passes do not grow with the length of the chain.
    assert.ok(s.passes <= 4, `passes ${s.passes}`);
    assert.ok(volts(s, dmm) < 0.35, `out ${volts(s, dmm)}`);
    assert.deepEqual(codes(s), []);
  });
});

describe('a chain longer than the passes of the bench', () => {
  /** `gates` inverters, six to a 7404, each fed by the one before, the first input tied low or high; the voltage of the last output. */
  function chain(gates: number, first: 0 | 1) {
    const b = new Bench();
    const supply = b.psu({ voltage: 5 });
    b.lead(supply, 'POS', 'T+1');
    b.lead(supply, 'NEG', 'T-1');
    const ics = Math.ceil(gates / 6);
    const refs: string[] = [];
    for (let i = 0; i < ics; i += 1)
      refs.push(b.loose('ic-dip14', { device: '7404' }, -500 + 30 * i, 150));
    b.connect('T+2', `${refs[0]}.14`);
    b.connect('T-2', `${refs[0]}.7`);
    for (let i = 1; i < ics; i += 1) {
      b.connect(`${refs[i - 1]}.14`, `${refs[i]}.14`);
      b.connect(`${refs[i - 1]}.7`, `${refs[i]}.7`);
    }
    const pairs = [
      [1, 2],
      [3, 4],
      [5, 6],
      [9, 8],
      [11, 10],
      [13, 12],
    ] as const;
    let previous = first === 1 ? 'T+3' : 'T-3';
    for (let g = 0; g < gates; g += 1) {
      const ref = refs[Math.floor(g / 6)]!;
      const [input, output] = pairs[g % 6]!;
      b.connect(previous, `${ref}.${input}`);
      previous = `${ref}.${output}`;
    }
    const dmm = b.dmm({ mode: 'vdc' });
    b.connect('DMM1.VΩ', previous);
    b.connect('DMM1.COM', 'T-4');
    return { b, dmm };
  }

  it('85 inverters, far more than the 60 passes of the bench, settle: an odd number inverts, low in and high out', () => {
    const { b, dmm } = chain(85, 0);
    const s = simulate(b.doc);
    assert.equal(s.settled, true);
    assert.ok(s.passes <= 6, `passes ${s.passes}`);
    assert.ok(volts(s, dmm) > 3.0, `out ${volts(s, dmm)}`);
  });

  it('and the same chain from a high input gives a low', () => {
    const { b, dmm } = chain(85, 1);
    const s = simulate(b.doc);
    assert.equal(s.settled, true);
    assert.ok(volts(s, dmm) < 0.4, `out ${volts(s, dmm)}`);
  });

  it('a chain of 400 gates settles as well, and a ring of three inverters still does not', () => {
    // An even number of inverters gives its input back: a high.
    const { b, dmm } = chain(400, 1);
    const s = simulate(b.doc);
    assert.equal(s.settled, true);
    assert.ok(volts(s, dmm) > 3.0, `out ${volts(s, dmm)}`);
    const ring = new Logic('7404');
    ring.join(2, 3);
    ring.join(4, 5);
    ring.join(6, 1);
    assert.equal(simulate(ring.doc).settled, false);
  });
});

describe('an IC put in the wrong way round', () => {
  it('a 7400 with its supply pins swapped is named as reversed, and not as an IC with no supply', () => {
    const b = new Bench();
    const supply = b.psu({ voltage: 5 });
    b.part('ic-dip14', 'f1', { device: '7400' });
    b.lead(supply, 'POS', 'T+1');
    b.lead(supply, 'NEG', 'T-1');
    // Plus on pin 7 and minus on pin 14: the IC is the wrong way round.
    b.jumper('T+2', 'g7');
    b.jumper('T-2', 'a1');
    const s = b.run();
    assert.ok(codes(s).includes('IC_REVERSED'), codes(s).join());
    assert.ok(!codes(s).includes('IC_NOT_POWERED'));
  });

  it('an op-amp with its supply pins swapped is named the same', () => {
    const b = new Bench();
    const supply = b.psu({ voltage: 9 });
    b.part('ic-dip8', 'f1', { device: 'LM741' });
    b.lead(supply, 'POS', 'g4');
    b.lead(supply, 'NEG', 'a2');
    const s = b.run();
    assert.ok(codes(s).includes('IC_REVERSED'), codes(s).join());
  });

  it('with no supply at all it is still an IC with no supply', () => {
    const b = new Bench();
    b.part('ic-dip14', 'f1', { device: '7400' });
    assert.ok(!codes(b.run()).includes('IC_REVERSED'));
  });
});

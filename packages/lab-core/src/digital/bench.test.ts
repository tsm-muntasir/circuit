import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { simulate, withLogic } from '../simulate.ts';
import { Bench } from '../testBench.ts';
import { digitalStudy } from './bench.ts';
import type { DigitalStudy } from './bench.ts';
import { NS } from './kernel.ts';

/**
 * The digital laboratory on a bench: the circuit as it is wired in the breadboard, run in time with the delays of the parts.
 * The expected instants are the clock edges of the clock source and the delays of the data sheet, added up in the test.
 */

type Ok = Extract<DigitalStudy, { ok: true }>;

/** The hole of a pin of an IC at f1, one row for each lead that is wanted at the pin (upper half: g to j; lower half: a to d). */
const hole = (pin: number, k = 0): string =>
  pin <= 7 ? `${'ghij'[k]}${pin}` : `${'abcd'[k]}${15 - pin}`;

function supplied(device: string, pins: { vcc: number; gnd: number }) {
  const b = new Bench();
  const supply = b.psu({ voltage: 5 });
  b.lead(supply, 'POS', 'T+1');
  b.lead(supply, 'NEG', 'T-1');
  const ic = b.part('ic-dip14', 'f1', { device });
  b.jumper(hole(pins.vcc), 'T+2');
  b.jumper(hole(pins.gnd), 'T-2');
  return { b, ic };
}

const q = (study: Ok, node: string): [number, string][] =>
  (study.byNode.get(node) ?? []).map((c) => [c.t / NS, String(c.v)]);

describe('a 7474 on the bench with a clock source divides the clock by two', () => {
  function divider(frequency: number) {
    const { b } = supplied('7474', { vcc: 14, gnd: 7 });
    // CLR and PRE high, D joined to Q-bar, the clock on pin 3.
    b.jumper(hole(1), 'T+3');
    b.jumper(hole(4), 'T+4');
    b.jumper(hole(2), hole(6));
    const ck = b.loose('clock-source', { frequency, voltage: 5 });
    b.connect(`${ck}.OUT`, hole(3));
    b.connect(`${ck}.GND`, 'T-3');
    return b;
  }

  it('Q changes 13 ns after each rise of a 1 MHz clock going high and 25 ns going low, and the clock has half the frequency', () => {
    const b = divider(1e6);
    const study = digitalStudy(b.doc);
    assert.equal(study.ok, true);
    const s = study as Ok;
    assert.deepEqual(
      s.clocks.map((c) => Math.round(c.frequency)),
      [1e6],
    );
    const out = s.signals.find((x) => x.label === 'U1 1Q')!;
    // The clock rises at 500, 1500, 2500 ... ns (low for half a period first).
    assert.deepEqual(q(s, out.node).slice(0, 5), [
      [0, '0'],
      [513, '1'],
      [1525, '0'],
      [2513, '1'],
      [3525, '0'],
    ]);
    assert.deepEqual(s.violations, []);
  });

  it('the state at the end of the run is the number that is saved with the part, and a run from that state goes on from it', () => {
    const b = divider(1e6);
    const first = digitalStudy(b.doc, { durationNs: 3000 }) as Ok;
    // Three rises (500, 1500, 2500): Q is high after the first, low after the second, high after the third.
    // The 7474 state is the first flip-flop's Q plus three times the second's: 1.
    const saved = first.parts.find((p) => p.ref === 'U1')!.state;
    assert.equal(saved, 1);
    // The bench with that state written into the part: the next rise (3500) takes it low.
    const doc = withLogic(b.doc, {
      [b.doc.parts.find((p) => p.ref === 'U1')!.id]: { state: saved, clock: 0 },
    });
    const second = digitalStudy(doc, { durationNs: 1000 }) as Ok;
    const out = second.signals.find((x) => x.label === 'U1 1Q')!;
    assert.deepEqual(q(second, out.node), [
      [0, '1'],
      [525, '0'],
    ]);
  });

  it('a clock of 1 kHz is a period of a millisecond: the study runs eight of them and Q has four periods', () => {
    const s = digitalStudy(divider(1000).doc) as Ok;
    assert.equal(s.durationPs, 8 * 1e9);
    const out = s.signals.find((x) => x.label === 'U1 1Q')!;
    const rises = q(s, out.node).filter(([, v]) => v === '1').length;
    assert.equal(rises, 4);
  });
});

describe('violations and states that are not levels', () => {
  it('data that changes with the clock edge is a set-up violation, reported, and Q is unknown', () => {
    const { b } = supplied('7474', { vcc: 14, gnd: 7 });
    b.jumper(hole(1), 'T+3');
    b.jumper(hole(4), 'T+4');
    const clock = b.loose('clock-source', { frequency: 1e6 });
    const data = b.loose('clock-source', { frequency: 1e6 });
    b.connect(`${clock}.OUT`, hole(3));
    b.connect(`${clock}.GND`, 'T-3');
    b.connect(`${data}.OUT`, hole(2));
    b.connect(`${data}.GND`, 'T-4');
    const s = digitalStudy(b.doc, { durationNs: 2000 }) as Ok;
    assert.ok(s.violations.some((v) => v.kind === 'setup'));
    const out = s.signals.find((x) => x.label === 'U1 1Q')!;
    assert.ok(q(s, out.node).some(([, v]) => v === 'X'));
  });

  it('a part with no supply drives nothing, and a bench with no logic is not a study', () => {
    const b = new Bench();
    b.part('ic-dip14', 'f1', { device: '7404' });
    const s = digitalStudy(b.doc, { durationNs: 100 });
    assert.equal(s.ok, true);
    assert.equal(digitalStudy(new Bench().doc).ok, false);
  });
});

describe('the study and the settled bench agree on what a counter holds', () => {
  /** A 74161 at f1 with its enables, load and clear high and a clock source on the clock pin. */
  function counter(frequency: number) {
    const b = new Bench();
    const supply = b.psu({ voltage: 5 });
    b.lead(supply, 'POS', 'T+1');
    b.lead(supply, 'NEG', 'T-1');
    b.part('ic-dip16', 'f1', { device: '74161' });
    const h = (pin: number, k = 0): string =>
      pin <= 8 ? `${'ghij'[k]}${pin}` : `${'abcd'[k]}${17 - pin}`;
    b.jumper(h(16), 'T+2');
    b.jumper(h(8), 'T-2');
    for (const [i, pin] of [1, 7, 9, 10].entries()) b.jumper(h(pin), `T+${3 + i}`);
    const ck = b.loose('clock-source', { frequency, voltage: 5 });
    b.connect(`${ck}.OUT`, h(2));
    b.connect(`${ck}.GND`, 'T-3');
    return { b, ck, h };
  }

  it('eight clocks of 1 MHz take a 74161 from 0 to 8: QD is high and the others low, and the state saved is 8', () => {
    const { b } = counter(1e6);
    const s = digitalStudy(b.doc, { durationNs: 8000 }) as Ok;
    assert.equal(s.parts[0]!.state, 8);
    const level = (label: string): string => {
      const sig = s.signals.find((x) => x.label === label)!;
      return String(sig.trace[sig.trace.length - 1]!.v);
    };
    assert.deepEqual(['U1 QA', 'U1 QB', 'U1 QC', 'U1 QD'].map(level), ['0', '0', '0', '1']);
  });

  it('the bench stepped by hand, a rise and a fall of the clock source at a time, counts the same way as the clock does in time', () => {
    const { b, ck } = counter(1e6);
    const clockId = b.doc.parts.find((p) => p.ref === ck)!.id;
    // The first look at a part that has just been powered arms it with the levels as they are: the supply coming on is no edge.
    let doc = withLogic(b.doc, simulate(b.doc).logic);
    for (let i = 0; i < 11; i += 1) {
      for (const level of [true, false]) {
        doc = {
          ...doc,
          parts: doc.parts.map((p) =>
            p.id === clockId ? { ...p, params: { ...p.params, level } } : p,
          ),
        };
        const solution = simulate(doc);
        doc = withLogic(doc, solution.logic);
      }
    }
    const id = doc.parts.find((p) => p.ref === 'U1')!.id;
    assert.equal(doc.parts.find((p) => p.id === id)!.params['state'], 11);
    // The same bench in time, 11 clocks: the same number.
    const timed = digitalStudy(counter(1e6).b.doc, { durationNs: 11000 }) as Ok;
    assert.equal(timed.parts[0]!.state, 11);
  });
});

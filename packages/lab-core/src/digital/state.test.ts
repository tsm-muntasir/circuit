import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BenchDocument } from '../document.ts';
import { simulate, withLogic } from '../simulate.ts';
import type { DmmDisplay } from '../simulate.ts';
import { Bench } from '../testBench.ts';
import { digitalStudy } from './bench.ts';
import type { DigitalStudy } from './bench.ts';

/**
 * Sequential circuits keep their state across clock transitions, and a bench that is saved and loaded gives it back: the
 * count of a counter, the bits of a shift register and a flip-flop's output, as the numbers saved with the parts. The round
 * trip is the one the page makes (JSON), and what is read afterwards is read from the circuit, not from the saved numbers.
 */

type Ok = Extract<DigitalStudy, { ok: true }>;

/** A 74161 at f1 on a clock source that is stepped by hand, with a multimeter on each of QA to QD. */
function counter() {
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
  const ck = b.loose('clock-source', { frequency: 1e6, voltage: 5 });
  b.connect(`${ck}.OUT`, h(2));
  b.connect(`${ck}.GND`, 'T-3');
  const meters = [14, 13, 12, 11].map((pin, i) => {
    const m = b.dmm({ mode: 'vdc' });
    b.lead(m, 'VOHM', h(pin, 1));
    b.lead(m, 'COM', `T-${4 + i}`);
    return m;
  });
  return { b, ck, meters };
}

const count = (doc: BenchDocument, meters: string[]): number => {
  const s = simulate(doc);
  return meters.reduce((n, m, i) => n + ((s.displays[m] as DmmDisplay).value! > 2 ? 2 ** i : 0), 0);
};

/** One pulse of the clock source: its level high, then low, and the memories written after each. */
function pulse(doc: BenchDocument, clockId: string): BenchDocument {
  let next = doc;
  for (const level of [true, false]) {
    next = {
      ...next,
      parts: next.parts.map((p) =>
        p.id === clockId ? { ...p, params: { ...p.params, level } } : p,
      ),
    };
    next = withLogic(next, simulate(next).logic);
  }
  return next;
}

describe('state across clock transitions and a save', () => {
  it('a counter keeps its count between the pulses, saves it, and counts on from it when the bench is loaded', () => {
    const { b, ck, meters } = counter();
    const clockId = b.doc.parts.find((p) => p.ref === ck)!.id;
    let doc = withLogic(b.doc, simulate(b.doc).logic);
    assert.equal(count(doc, meters), 0);
    for (let n = 1; n <= 11; n += 1) {
      doc = pulse(doc, clockId);
      assert.equal(count(doc, meters), n, `after ${n} pulses the outputs read ${n}`);
    }
    // Saved and loaded as the page does: JSON.
    const loaded = JSON.parse(JSON.stringify(doc)) as BenchDocument;
    assert.equal(count(loaded, meters), 11, 'the loaded bench shows the saved count');
    // It counts on: 12, 13, ... and wraps from 15 to 0.
    let after = loaded;
    for (let n = 12; n <= 17; n += 1) {
      after = pulse(after, clockId);
      assert.equal(count(after, meters), n % 16, `after loading, pulse ${n - 11}`);
    }
  });

  it('the run in time starts from the saved count: eight clocks from 11 end at 3', () => {
    const { b, ck, meters } = counter();
    const clockId = b.doc.parts.find((p) => p.ref === ck)!.id;
    let doc = withLogic(b.doc, simulate(b.doc).logic);
    for (let n = 0; n < 11; n += 1) doc = pulse(doc, clockId);
    const loaded = JSON.parse(JSON.stringify(doc)) as BenchDocument;
    void meters;
    const study = digitalStudy(loaded, { durationNs: 8000 }) as Ok;
    assert.equal(study.parts.find((p) => p.ref === 'U1')!.state, (11 + 8) % 16);
    // The first level the diagram shows for QA is the saved count's: 11 is odd.
    const qa = study.signals.find((s) => s.label === 'U1 QA')!;
    assert.equal(qa.trace[0]!.v, 1);
  });

  it('a shift register keeps its bits through the clock pulses and a save', () => {
    const b = new Bench();
    const supply = b.psu({ voltage: 5 });
    b.lead(supply, 'POS', 'T+1');
    b.lead(supply, 'NEG', 'T-1');
    b.part('ic-dip14', 'f1', { device: '74164' });
    b.jumper('a1', 'T+2');
    b.jumper('g7', 'T-2');
    b.jumper('a6', 'T+3');
    const data = b.loose('clock-source', {});
    const clock = b.loose('clock-source', {});
    b.connect(`${data}.OUT`, 'h1');
    b.connect(`${data}.GND`, 'T-3');
    b.jumper('i1', 'i2');
    b.connect(`${clock}.OUT`, 'a7');
    b.connect(`${clock}.GND`, 'T-4');
    const ids = [data, clock].map((r) => b.doc.parts.find((p) => p.ref === r)!.id);
    let doc = withLogic(b.doc, simulate(b.doc).logic);
    const set = (id: string, level: boolean): void => {
      doc = {
        ...doc,
        parts: doc.parts.map((p) => (p.id === id ? { ...p, params: { ...p.params, level } } : p)),
      };
      doc = withLogic(doc, simulate(doc).logic);
    };
    // The data 1, 1, 0, 1 shifted in, one pulse of the clock for each.
    for (const bit of [true, true, false, true]) {
      set(ids[0]!, bit);
      set(ids[1]!, true);
      set(ids[1]!, false);
    }
    const unit = doc.parts.find((p) => p.ref === 'U1')!;
    // QA is the last bit in: 1, QB 0, QC 1, QD 1: the number 1 + 4 + 8 = 13.
    assert.equal(unit.params['state'], 13);
    const loaded = JSON.parse(JSON.stringify(doc)) as BenchDocument;
    assert.equal(loaded.parts.find((p) => p.ref === 'U1')!.params['state'], 13);
    const sol = simulate(loaded);
    assert.equal(sol.logic[unit.id]!.state, 13);
  });
});

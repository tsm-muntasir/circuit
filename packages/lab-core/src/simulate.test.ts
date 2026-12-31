import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { applyEdit, createBench } from './document.ts';
import type { BenchDocument, Edit, Seat } from './document.ts';
import type { DmmDisplay, PsuDisplay } from './simulate.ts';
import { toleranceFactor } from './netlist.ts';
import { electricalKey, simulate, withDamage } from './simulate.ts';
import { netOfHole, resolveNets } from './connectivity.ts';
import { parseSeatLabel } from './labels.ts';

const NOW = '2026-12-15T00:00:00.000Z';

function apply(doc: BenchDocument, edit: Edit): BenchDocument {
  const r = applyEdit(doc, edit);
  assert.equal(r.error, undefined, `${edit.type}: ${r.error}`);
  return r.doc;
}

/** A bench built the way a person does: parts into holes, leads from the instruments to holes. */
class Bench {
  doc = createBench('b', 'Test', NOW);

  hole(label: string): Seat {
    const seat = parseSeatLabel(this.doc, label);
    assert.ok(seat, `no hole ${label}`);
    return seat;
  }

  /** A part with its first lead in the named hole. */
  part(type: string, at: string, params: Record<string, number | boolean | string> = {}): string {
    this.doc = apply(this.doc, { type: 'add', objectType: type, x: -500, y: -300 });
    const id = this.doc.parts.at(-1)!.id;
    for (const [key, value] of Object.entries(params))
      this.doc = apply(this.doc, { type: 'setParam', target: { kind: 'part', id }, key, value });
    const seat = this.hole(at);
    assert.equal(seat.kind, 'hole');
    if (seat.kind === 'hole')
      this.doc = apply(this.doc, {
        type: 'seatPart',
        partId: id,
        boardId: seat.boardId,
        hole: seat.hole,
      });
    assert.ok(this.doc.parts.find((p) => p.id === id)!.seating, `${type} did not seat at ${at}`);
    return id;
  }

  instrument(
    type: 'psu' | 'dmm',
    x: number,
    panel: Record<string, number | boolean | string> = {},
  ): string {
    this.doc = apply(this.doc, { type: 'add', objectType: type, x, y: -250 });
    const id = this.doc.instruments.at(-1)!.id;
    for (const [key, value] of Object.entries(panel))
      this.doc = apply(this.doc, {
        type: 'setParam',
        target: { kind: 'instrument', id },
        key,
        value,
      });
    return id;
  }

  psu(panel: Record<string, number | boolean | string> = {}): string {
    return this.instrument('psu', -400, { power: true, output: true, ...panel });
  }

  dmm(panel: Record<string, number | boolean | string> = {}): string {
    return this.instrument('dmm', -150, panel);
  }

  /** A lead from a jack of an instrument to a hole. */
  lead(instrumentId: string, jack: string, to: string): void {
    this.doc = apply(this.doc, {
      type: 'addWire',
      a: { kind: 'jack', instrumentId, jack },
      b: this.hole(to),
      colour: jack === 'COM' || jack === 'NEG' ? 'black' : 'red',
    });
  }

  jumper(a: string, b: string): void {
    this.doc = apply(this.doc, {
      type: 'addWire',
      a: this.hole(a),
      b: this.hole(b),
      colour: 'green',
    });
  }

  set(
    kind: 'part' | 'instrument',
    id: string,
    key: string,
    value: number | boolean | string,
  ): void {
    this.doc = apply(this.doc, { type: 'setParam', target: { kind, id }, key, value });
  }

  run() {
    return simulate(this.doc);
  }
}

const near = (actual: number, expected: number, relative = 1e-6, absolute = 1e-12): void =>
  assert.ok(
    Math.abs(actual - expected) <= Math.max(absolute, relative * Math.abs(expected)),
    `${actual} is not ${expected}`,
  );

/** The potential of the net a hole is in, relative to the reference of its island. */
function volts(b: Bench, s: ReturnType<Bench['run']>, label: string): number {
  const seat = b.hole(label);
  assert.equal(seat.kind, 'hole');
  const net =
    seat.kind === 'hole'
      ? netOfHole(b.doc, resolveNets(b.doc), seat.boardId, seat.hole)
      : undefined;
  assert.ok(net, `${label} is in no net`);
  return s.netVoltage[net.id] ?? NaN;
}

const dmmOf = (s: ReturnType<Bench['run']>, id: string): DmmDisplay => {
  const d = s.displays[id];
  assert.equal(d?.kind, 'dmm');
  return d as DmmDisplay;
};
const psuOf = (s: ReturnType<Bench['run']>, id: string): PsuDisplay => {
  const d = s.displays[id];
  assert.equal(d?.kind, 'psu');
  return d as PsuDisplay;
};
const codes = (s: ReturnType<Bench['run']>): string[] => s.findings.map((f) => f.code);

/** 10 V, two 1 MΩ in series, the meter across the lower one. Columns 1, 5 and 9 are the three nodes. */
function divider(options: { reversed?: boolean } = {}) {
  const b = new Bench();
  const psu = b.psu({ voltage: 10 });
  b.part('resistor', 'e1', { resistance: 1e6 });
  b.part('resistor', 'd5', { resistance: 1e6 });
  const dmm = b.dmm();
  b.lead(psu, 'POS', 'a1');
  b.lead(psu, 'NEG', 'a9');
  b.lead(dmm, 'VOHM', options.reversed ? 'b9' : 'b5');
  b.lead(dmm, 'COM', options.reversed ? 'b5' : 'b9');
  return { b, psu, dmm };
}

describe('AT-I1 and AT-I9: a voltmeter across a divider', () => {
  it('AT-I1: reads the loaded value, 4.7619 V, not 5 V', () => {
    const { b, dmm } = divider();
    const s = b.run();
    const d = dmmOf(s, dmm);
    assert.equal(d.state, 'ok');
    near(d.value!, (10 * ((1e6 * 1e7) / (1e6 + 1e7))) / (1e6 + (1e6 * 1e7) / (1e6 + 1e7)), 1e-6);
    near(d.value!, 4.7619, 1e-4);
    assert.equal(d.text, '4.76');
    assert.equal(d.unit, 'V');
    assert.equal(d.fullScale, 40);
    assert.equal(s.verified, true);
    assert.equal(s.settled, true);
  });

  it('AT-I9: reversed probes read the same magnitude with a minus sign', () => {
    const forward = dmmOf(divider().b.run(), 'i2');
    const r = divider({ reversed: true });
    const reversed = dmmOf(r.b.run(), r.dmm);
    near(reversed.value!, -forward.value!, 1e-9);
    assert.equal(reversed.text, '-4.76');
  });

  it('is the same on every run', () => {
    const { b } = divider();
    assert.deepEqual(b.run(), b.run());
  });

  it('a meter that is switched off does not load the circuit', () => {
    const { b, dmm } = divider();
    const withMeterOff = (() => {
      b.set('instrument', dmm, 'mode', 'off');
      return b.run();
    })();
    assert.equal(dmmOf(withMeterOff, dmm).state, 'off');
    // Without the meter the lower resistor sees 5 V exactly.
    near(volts(b, withMeterOff, 'a5'), 5, 1e-6);
  });

  it('on the 400 mV range the input resistance is a gigohm, on the others 10 megohm', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 0.3 });
    b.part('resistor', 'e1', { resistance: 1e6 });
    b.part('resistor', 'd5', { resistance: 1e6 });
    const dmm = b.dmm();
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a9');
    b.lead(dmm, 'VOHM', 'b5');
    b.lead(dmm, 'COM', 'b9');
    const low = dmmOf(b.run(), dmm);
    // 0.3 V across two 1 MΩ: 0.15 V at the middle, loaded by 1 GΩ.
    near(low.value!, 0.3 * (1 / (1 + 1 / (1 + 1 / 1000))) * 1, 1e-3);
    assert.equal(low.fullScale, 0.4);
    b.set('instrument', dmm, 'range', '1');
    const fixed = dmmOf(b.run(), dmm);
    assert.equal(fixed.fullScale, 4);
    assert.ok(fixed.value! < low.value!, 'the 10 MΩ range loads more');
  });

  it('a fixed range shows OL above its full scale and says so', () => {
    const { b, dmm } = divider();
    b.set('instrument', dmm, 'range', '1');
    const s = b.run();
    const d = dmmOf(s, dmm);
    assert.equal(d.state, 'overload');
    assert.equal(d.text, 'OL');
    assert.ok(codes(s).includes('RANGE_EXCEEDED'));
  });
});

describe('AT-I2: an ammeter in series', () => {
  function series(limit = 1) {
    const b = new Bench();
    const psu = b.psu({ voltage: 5, currentLimit: limit });
    b.part('resistor', 'e1', { resistance: 100 });
    const dmm = b.dmm({ mode: 'madc' });
    b.lead(psu, 'POS', 'a1');
    b.lead(dmm, 'MA', 'a5');
    b.lead(dmm, 'COM', 'a9');
    b.lead(psu, 'NEG', 'b9');
    return { b, psu, dmm };
  }

  it('reads 5 V over 100 Ω plus the 1 Ω shunt and the 10 mΩ output resistance, and shows the burden', () => {
    const { b, dmm } = series();
    const s = b.run();
    const d = dmmOf(s, dmm);
    // The specification's 49.505 mA neglects the output resistance. With it, 5 / 101.01 = 49.500 mA.
    near(d.value!, 5 / 101.01, 1e-6);
    assert.equal(d.text, '49.5');
    assert.equal(d.unit, 'mA');
    near(d.burden!, 0.0495, 1e-3);
    assert.deepEqual(codes(s), []);
  });

  it('a supply set under the fuse rating protects the meter: no fuse opens', () => {
    const { b, dmm } = series(0.3);
    b.part('resistor', 'e12', { resistance: 1 });
    const s = b.run();
    assert.equal(dmmOf(s, dmm).fuseMa, 'ok');
  });
});

describe('AT-I3 and AT-I4: resistance', () => {
  function ohms(resistors: number) {
    const b = new Bench();
    b.part('resistor', 'e1', { resistance: 1000 });
    if (resistors > 1) b.part('resistor', 'd1', { resistance: 1000 });
    const dmm = b.dmm({ mode: 'ohm' });
    b.lead(dmm, 'VOHM', 'a1');
    b.lead(dmm, 'COM', 'a5');
    return { b, dmm };
  }

  it('AT-I3: 1 kΩ reads 1000 Ω on the 4 kΩ range, 0.1 mA, 0.1 V', () => {
    const { b, dmm } = ohms(1);
    const d = dmmOf(b.run(), dmm);
    assert.equal(d.state, 'ok');
    assert.equal(d.rangeIndex, 1);
    near(d.testCurrent!, 1e-4);
    near(d.testVolts!, 0.1, 1e-9);
    assert.equal(d.shown, 1000);
    assert.equal(d.text, '1.000');
    assert.equal(d.unit, 'kΩ');
  });

  it('AT-I3: two 1 kΩ in parallel read 500 Ω', () => {
    const { b, dmm } = ohms(2);
    const d = dmmOf(b.run(), dmm);
    assert.equal(d.shown, 500);
    assert.equal(d.text, '500');
  });

  it('a small resistance uses the 400 Ω range with a 1 mA test current', () => {
    const b = new Bench();
    b.part('resistor', 'e1', { resistance: 47 });
    const dmm = b.dmm({ mode: 'ohm' });
    b.lead(dmm, 'VOHM', 'a1');
    b.lead(dmm, 'COM', 'a5');
    const d = dmmOf(b.run(), dmm);
    assert.equal(d.rangeIndex, 0);
    near(d.testCurrent!, 1e-3);
    assert.equal(d.text, '47.0');
    assert.equal(d.unit, 'Ω');
  });

  it('a fixed range shows OL when the resistance is above it', () => {
    const { b, dmm } = ohms(1);
    b.set('instrument', dmm, 'range', '0');
    const d = dmmOf(b.run(), dmm);
    assert.equal(d.state, 'overload');
  });

  it('probes on nothing show OL: there is no path for the test current', () => {
    const b = new Bench();
    const dmm = b.dmm({ mode: 'ohm' });
    b.lead(dmm, 'VOHM', 'a1');
    b.lead(dmm, 'COM', 'a20');
    const d = dmmOf(b.run(), dmm);
    assert.equal(d.state, 'overload');
  });

  it('a capacitor is open to the test current, and the meter reads OL', () => {
    const b = new Bench();
    b.part('capacitor', 'e1', { capacitance: 1e-6 });
    const dmm = b.dmm({ mode: 'ohm' });
    b.lead(dmm, 'VOHM', 'a1');
    b.lead(dmm, 'COM', 'a2');
    assert.equal(dmmOf(b.run(), dmm).state, 'overload');
  });

  it('AT-I4: with the supply output on in the circuit there is no number, and the finding says why', () => {
    const { b, dmm } = ohms(1);
    const psu = b.psu();
    b.lead(psu, 'POS', 'b1');
    b.lead(psu, 'NEG', 'b5');
    const s = b.run();
    const d = dmmOf(s, dmm);
    assert.equal(d.state, 'invalid');
    assert.equal(d.reason, 'energised');
    assert.equal(d.text, '----');
    assert.equal(d.value, undefined);
    assert.ok(codes(s).includes('ENERGISED_RESISTANCE_MEASUREMENT'));
  });

  it('a supply that is off, or whose output is off, does not stop the measurement', () => {
    const { b, dmm } = ohms(1);
    const psu = b.psu({ output: false });
    b.lead(psu, 'POS', 'b1');
    b.lead(psu, 'NEG', 'b5');
    assert.equal(dmmOf(b.run(), dmm).state, 'ok');
  });

  it('continuity beeps at 50 Ω or less and not above', () => {
    const b = new Bench();
    b.part('resistor', 'e1', { resistance: 22 });
    const dmm = b.dmm({ mode: 'cont' });
    b.lead(dmm, 'VOHM', 'a1');
    b.lead(dmm, 'COM', 'a5');
    assert.equal(dmmOf(b.run(), dmm).beep, true);
    const loud = new Bench();
    loud.part('resistor', 'e1', { resistance: 120 });
    const quiet = loud.dmm({ mode: 'cont' });
    loud.lead(quiet, 'VOHM', 'a1');
    loud.lead(quiet, 'COM', 'a5');
    const d = dmmOf(loud.run(), quiet);
    assert.equal(d.beep, false);
    assert.equal(d.state, 'ok');
  });
});

describe('AT-I5 and AT-I6: the supply limits its current', () => {
  it('AT-I5: 5 V, limit 50 mA, 50 Ω: constant-current mode, 50 mA, 2.5 V', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5, currentLimit: 0.05 });
    b.part('resistor', 'e1', { resistance: 50 });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a5');
    const s = b.run();
    const d = psuOf(s, psu);
    assert.equal(d.mode, 'CC');
    near(d.amps, 0.05, 1e-4);
    near(d.volts, 2.5, 1e-4);
    assert.equal(d.voltsText, '2.50');
    assert.equal(d.ampsText, '0.050');
    assert.ok(codes(s).includes('PSU_CURRENT_LIMIT'));
  });

  it('below its limit it stays in constant-voltage mode at the set voltage less the output drop', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5, currentLimit: 0.5 });
    b.part('resistor', 'e1', { resistance: 100 });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a5');
    const s = b.run();
    const d = psuOf(s, psu);
    assert.equal(d.mode, 'CV');
    near(d.volts, 5 - (5 / 100.01) * 0.01, 1e-6);
    near(d.amps, 5 / 100.01, 1e-6);
    assert.deepEqual(codes(s), []);
  });

  it('AT-I6: a short between the posts limits at the set current with the voltage near zero', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5, currentLimit: 0.05 });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'b1');
    const s = b.run();
    const d = psuOf(s, psu);
    assert.equal(d.mode, 'CC');
    near(d.volts, 0, 1, 1e-9);
    near(d.amps, 0.05, 1e-9);
    assert.ok(codes(s).includes('PSU_CURRENT_LIMIT'));
  });

  it('an open output shows the set voltage and no current', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 12.34 });
    const d = psuOf(b.run(), psu);
    assert.equal(d.mode, 'CV');
    near(d.volts, 12.34, 1e-9);
    near(d.amps, 0, 1, 1e-12);
    assert.equal(d.voltsText, '12.34');
  });

  it('with the output off the posts are open, and the display shows the setting', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5, output: false });
    b.part('resistor', 'e1', { resistance: 100 });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a5');
    const s = b.run();
    const d = psuOf(s, psu);
    assert.equal(d.mode, 'off');
    assert.equal(d.preset, true);
    assert.equal(d.voltsText, '5.00');
    assert.equal(d.amps, 0);
    assert.ok(Object.values(s.netVoltage).every((v) => v === 0));
  });

  it('with the power off nothing is shown', () => {
    const b = new Bench();
    const psu = b.psu({ power: false });
    const d = psuOf(b.run(), psu);
    assert.equal(d.powered, false);
    assert.equal(d.voltsText, '');
  });
});

describe('AT-I7: an ammeter across the supply', () => {
  function across() {
    const b = new Bench();
    const psu = b.psu({ voltage: 5, currentLimit: 0.5 });
    const dmm = b.dmm({ mode: 'madc' });
    b.lead(psu, 'POS', 'a1');
    b.lead(dmm, 'MA', 'b1');
    b.lead(psu, 'NEG', 'a5');
    b.lead(dmm, 'COM', 'b5');
    return { b, psu, dmm };
  }

  it('the supply limits at 0.5 A, which is over the 0.4 A fuse. The fuse opens and the supply sees an open circuit', () => {
    const { b, psu, dmm } = across();
    const s = b.run();
    assert.equal(s.damage.length, 1);
    assert.equal(s.damage[0]!.fuse, 'fuseMa');
    near(s.damage[0]!.current, 0.5, 1e-4);
    assert.equal(s.damage[0]!.rating, 0.4);
    assert.deepEqual(s.blown, [{ instrumentId: dmm, fuse: 'fuseMa' }]);
    assert.equal(dmmOf(s, dmm).fuseMa, 'blown');
    const supply = psuOf(s, psu);
    assert.equal(supply.mode, 'CV');
    near(supply.volts, 5, 1e-9);
    near(supply.amps, 0, 1, 1e-12);
    assert.ok(codes(s).includes('FUSE_BLOWN'));
    assert.ok(codes(s).includes('AMMETER_IN_PARALLEL'));
    // The reading shows nothing flowing, with an open fuse.
    assert.equal(dmmOf(s, dmm).value, 0);
  });

  it('is the same on every run, and the same again once the fuse state is saved in the bench', () => {
    const { b, dmm } = across();
    const first = b.run();
    assert.deepEqual(first, b.run());
    b.set('instrument', dmm, 'fuseMa', 'blown');
    const again = b.run();
    assert.equal(again.damage.length, 0);
    assert.deepEqual(again.blown, first.blown);
    assert.ok(codes(again).includes('FUSE_BLOWN'));
    // With the fuse already open there is no shunt to be across the supply, so no finding about it.
    assert.ok(!codes(again).includes('AMMETER_IN_PARALLEL'));
  });

  it('replacing the fuse (setting it ok) makes the same thing happen again', () => {
    const { b, dmm } = across();
    b.set('instrument', dmm, 'fuseMa', 'blown');
    b.set('instrument', dmm, 'fuseMa', 'ok');
    assert.equal(b.run().damage.length, 1);
  });

  it('a supply with a limit over the fuse and a 10 A jack: the 10 A fuse holds at 3 A', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5, currentLimit: 3 });
    const dmm = b.dmm({ mode: 'adc' });
    b.lead(psu, 'POS', 'a1');
    b.lead(dmm, '10A', 'b1');
    b.lead(psu, 'NEG', 'a5');
    b.lead(dmm, 'COM', 'b5');
    const s = b.run();
    assert.equal(s.damage.length, 0);
    near(dmmOf(s, dmm).value!, 3, 1e-3);
    assert.ok(codes(s).includes('AMMETER_IN_PARALLEL'));
    assert.ok(codes(s).includes('PSU_CURRENT_LIMIT'));
  });
});

describe('AT-I8: a voltmeter in series', () => {
  it('reads nearly the source voltage, with nearly nothing across the load, and the finding names it', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5 });
    b.part('resistor', 'e1', { resistance: 1000 });
    const dmm = b.dmm();
    b.lead(psu, 'POS', 'a1');
    b.lead(dmm, 'VOHM', 'a5');
    b.lead(dmm, 'COM', 'a9');
    b.lead(psu, 'NEG', 'b9');
    const s = b.run();
    const d = dmmOf(s, dmm);
    near(d.value!, 5 * (1e7 / (1e7 + 1000)), 1e-3);
    // Across the load: the voltage of column 1 less column 5.
    const load = volts(b, s, 'a1') - volts(b, s, 'a5');
    assert.ok(Math.abs(load) < 1e-3, `${load}`);
    assert.ok(codes(s).includes('VOLTMETER_IN_SERIES'));
  });

  it('a voltmeter across the supply, or across one part, is not in series', () => {
    const { b } = divider();
    assert.ok(!codes(b.run()).includes('VOLTMETER_IN_SERIES'));
    const direct = new Bench();
    const psu = direct.psu();
    const dmm = direct.dmm();
    direct.lead(psu, 'POS', 'a1');
    direct.lead(psu, 'NEG', 'a5');
    direct.lead(dmm, 'VOHM', 'b1');
    direct.lead(dmm, 'COM', 'b5');
    const s = direct.run();
    assert.ok(!codes(s).includes('VOLTMETER_IN_SERIES'));
    near(dmmOf(s, dmm).value!, 5, 1e-4);
  });
});

describe('jacks that do not match the selector', () => {
  it('volts selected with a lead in the mA socket: ----, and the shunt is still in the circuit', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5, currentLimit: 0.2 });
    b.part('resistor', 'e1', { resistance: 100 });
    const dmm = b.dmm({ mode: 'vdc' });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a5');
    b.lead(dmm, 'MA', 'b1');
    b.lead(dmm, 'COM', 'b5');
    const s = b.run();
    const d = dmmOf(s, dmm);
    assert.equal(d.state, 'invalid');
    assert.equal(d.reason, 'jack-mismatch');
    assert.ok(codes(s).includes('METER_JACK_MISMATCH'));
    // The shunt is across the supply, which goes into current limit.
    assert.equal(psuOf(s, psu).mode, 'CC');
  });

  it('current selected with the lead in the volts socket is a mismatch too', () => {
    const b = new Bench();
    b.part('resistor', 'e1', { resistance: 100 });
    const dmm = b.dmm({ mode: 'madc' });
    b.lead(dmm, 'VOHM', 'a1');
    b.lead(dmm, 'COM', 'a5');
    assert.equal(dmmOf(b.run(), dmm).reason, 'jack-mismatch');
  });

  it('the mA socket with the 10 A selector is a mismatch', () => {
    const b = new Bench();
    const dmm = b.dmm({ mode: 'adc' });
    b.lead(dmm, 'MA', 'a1');
    b.lead(dmm, 'COM', 'a5');
    assert.equal(dmmOf(b.run(), dmm).reason, 'jack-mismatch');
  });
});

describe('what the solver cannot do', () => {
  it('two inductors in parallel are a loop of wires with no one answer, and the finding says so', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5 });
    b.part('inductor', 'e1', {});
    b.part('inductor', 'd1', {});
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a5');
    const s = b.run();
    assert.ok(codes(s).includes('SOLVE_FAILED'), codes(s).join());
    assert.equal(s.verified, false);
    assert.equal(psuOf(s, psu).failed, true);
  });

  it('a capacitor on its own, or with a lead in the air, is left out of a DC solve and does no harm', () => {
    const b = new Bench();
    b.part('capacitor', 'e1', {});
    assert.deepEqual(codes(b.run()), []);
    const psu = b.psu({ voltage: 5 });
    b.part('resistor', 'e10', { resistance: 100 });
    b.lead(psu, 'POS', 'a10');
    b.lead(psu, 'NEG', 'a14');
    b.jumper('b10', 'b1');
    const s = b.run();
    assert.equal(s.verified, true);
    near(psuOf(s, psu).amps, 5 / 100.01, 1e-6);
  });

  it('two supplies across each other are solved: the stronger limits, and drives the other as a load', () => {
    const b = new Bench();
    const one = b.psu({ voltage: 5 });
    const two = b.psu({ voltage: 9 });
    b.lead(one, 'POS', 'a1');
    b.lead(one, 'NEG', 'a5');
    b.lead(two, 'POS', 'b1');
    b.lead(two, 'NEG', 'b5');
    const s = b.run();
    assert.equal(psuOf(s, two).mode, 'CC');
    assert.equal(psuOf(s, one).mode, 'CV');
    assert.ok(psuOf(s, one).amps < 0, 'the 5 V supply is being driven');
    assert.equal(s.verified, true);
  });

  it('parts that have no model yet are named, and are not in the circuit', () => {
    const b = new Bench();
    b.part('ic-dip8', 'e1');
    const s = b.run();
    assert.deepEqual(codes(s), ['PART_NOT_MODELLED']);
  });

  it('a part lying on the bench is not in the circuit and is not named', () => {
    const b = new Bench();
    b.doc = apply(b.doc, { type: 'add', objectType: 'resistor', x: -500, y: -300 });
    assert.deepEqual(b.run().findings, []);
  });

  it('a clip on the lead of a part on the bench puts it in the circuit', () => {
    const b = new Bench();
    b.doc = apply(b.doc, { type: 'add', objectType: 'resistor', x: -500, y: -300 });
    const id = b.doc.parts[0]!.id;
    const dmm = b.dmm({ mode: 'ohm' });
    for (const [jack, terminal] of [
      ['VOHM', 'A'],
      ['COM', 'B'],
    ] as const)
      b.doc = apply(b.doc, {
        type: 'addWire',
        a: { kind: 'jack', instrumentId: dmm, jack },
        b: { kind: 'terminal', partId: id, terminal },
        colour: 'red',
      });
    assert.equal(b.doc.wires[0]!.kind, 'alligator');
    const d = dmmOf(b.run(), dmm);
    assert.equal(d.shown, 1000);
  });
});

describe('the reference of an island', () => {
  it('is the earth when a lead is on the earth post, else the negative post of the supply', () => {
    const b = new Bench();
    const psu = b.psu();
    b.part('resistor', 'e1');
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a5');
    assert.deepEqual(Object.values(b.run().references), ['supply']);
    b.lead(psu, 'EARTH', 'b5');
    assert.deepEqual(Object.values(b.run().references), ['earth']);
  });

  it('does not change a reading', () => {
    const { b, psu, dmm } = divider();
    const before = dmmOf(b.run(), dmm).value!;
    b.lead(psu, 'EARTH', 'c5');
    // The reference changes which numbers the solver subtracts, so they agree to its rounding, not to the last digit.
    near(dmmOf(b.run(), dmm).value!, before, 1e-7);
  });
});

describe('the battery and the other passive parts', () => {
  it('a 9 V battery with clips drives a load through its internal resistance', () => {
    const b = new Bench();
    b.doc = apply(b.doc, { type: 'add', objectType: 'battery-9v', x: -500, y: -300 });
    const battery = b.doc.parts[0]!.id;
    b.part('resistor', 'e1', { resistance: 99 });
    // The load is at 0.8 W, over three times what the part takes. This test is about the voltage, not about that.
    b.doc = { ...b.doc, settings: { ...b.doc.settings, damage: false } };
    const dmm = b.dmm({ mode: 'vdc' });
    for (const [terminal, to] of [
      ['+', 'a1'],
      ['-', 'a5'],
    ] as const)
      b.doc = apply(b.doc, {
        type: 'addWire',
        a: { kind: 'terminal', partId: battery, terminal },
        b: b.hole(to),
        colour: terminal === '+' ? 'red' : 'black',
      });
    b.lead(dmm, 'VOHM', 'b1');
    b.lead(dmm, 'COM', 'b5');
    const d = dmmOf(b.run(), dmm);
    // 9 V across 1 Ω inside and 99 Ω outside, the meter's 10 MΩ over the 99 Ω.
    near(d.value!, 9 * (99 / 100), 1e-4);
  });

  it('a closed switch passes and an open one blocks; an inductor is a wire and a capacitor is open', () => {
    const run = (type: string, params: Record<string, number | boolean | string>) => {
      const b = new Bench();
      b.part(type, 'e1', params);
      const dmm = b.dmm({ mode: 'ohm' });
      b.lead(dmm, 'VOHM', 'a1');
      b.lead(dmm, 'COM', type === 'switch' ? 'a3' : 'a5');
      return dmmOf(b.run(), dmm);
    };
    assert.equal(run('switch', { closed: true }).state, 'ok');
    assert.equal(run('switch', { closed: false }).state, 'overload');
    assert.equal(run('inductor', {}).shown, 0);
    assert.equal(run('capacitor', {}).state, 'overload');
  });

  it('a potentiometer splits its track by the position of the wiper', () => {
    const b = new Bench();
    b.part('potentiometer', 'e1', { resistance: 10000, position: 25 });
    const dmm = b.dmm({ mode: 'ohm' });
    b.lead(dmm, 'VOHM', 'a1');
    b.lead(dmm, 'COM', 'a2');
    // Lead A is in column 1 and the wiper in column 2: a quarter of the track.
    assert.equal(dmmOf(b.run(), dmm).shown, 2500);
  });
});

describe('what the saved bench keeps of the damage', () => {
  it('writes the open fuse into the panel, and a bench that is read back settles with no new damage', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5, currentLimit: 0.5 });
    const dmm = b.dmm({ mode: 'madc' });
    b.lead(psu, 'POS', 'a1');
    b.lead(dmm, 'MA', 'b1');
    b.lead(psu, 'NEG', 'a5');
    b.lead(dmm, 'COM', 'b5');
    const first = b.run();
    const saved = withDamage(b.doc, first.damage);
    assert.equal(saved.instruments.find((i) => i.id === dmm)!.panel['fuseMa'], 'blown');
    const again = simulate(saved);
    assert.equal(again.damage.length, 0);
    assert.deepEqual(again.blown, first.blown);
    assert.deepEqual(again.displays, first.displays);
    // Nothing damaged: the same document comes back.
    assert.equal(withDamage(b.doc, []), b.doc);
  });

  it('does not change with where things are drawn, only with what is connected and set', () => {
    const { b, psu, dmm } = divider();
    const key = electricalKey(b.doc);
    const moved = applyEdit(b.doc, {
      type: 'move',
      targets: [{ kind: 'instrument', id: psu }],
      dx: 10,
      dy: 10,
    }).doc;
    assert.equal(electricalKey(moved), key);
    b.set('instrument', dmm, 'mode', 'ohm');
    assert.notEqual(electricalKey(b.doc), key);
  });
});

describe('the overcurrent trip of the supply', () => {
  function shorted(protect: boolean) {
    const b = new Bench();
    const psu = b.psu({ voltage: 5, currentLimit: 0.5, protect });
    b.part('resistor', 'e1', { resistance: 0.5 });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a5');
    return { b, psu };
  }

  it('without the trip the supply limits; with it the output goes off and the display says PROT', () => {
    const limiting = shorted(false);
    assert.equal(psuOf(limiting.b.run(), limiting.psu).mode, 'CC');
    const { b, psu } = shorted(true);
    const s = b.run();
    const d = psuOf(s, psu);
    assert.equal(d.tripped, true);
    assert.equal(d.mode, 'off');
    assert.equal(d.voltsText, 'PROT');
    assert.equal(s.trips.length, 1);
    assert.equal(s.trips[0]!.current, 0.5);
    assert.ok(codes(s).includes('PSU_PROTECTION_TRIPPED'));
    assert.ok(!codes(s).includes('PSU_CURRENT_LIMIT'));
  });

  it('is written into the bench, and pressing the output again trips it again while the cause is there', () => {
    const { b, psu } = shorted(true);
    const first = b.run();
    b.doc = withDamage(b.doc, first.damage, first.trips);
    const panel = b.doc.instruments.find((i) => i.id === psu)!.panel;
    assert.equal(panel['tripped'], true);
    assert.equal(panel['output'], false);
    const again = b.run();
    assert.equal(again.trips.length, 0);
    assert.equal(psuOf(again, psu).voltsText, 'PROT');
    b.set('instrument', psu, 'tripped', false);
    b.set('instrument', psu, 'output', true);
    assert.equal(b.run().trips.length, 1);
  });

  it('does not trip below the limit', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5, currentLimit: 0.5, protect: true });
    b.part('resistor', 'e1', { resistance: 100 });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a5');
    const s = b.run();
    assert.equal(s.trips.length, 0);
    assert.equal(psuOf(s, psu).mode, 'CV');
  });
});

describe('short circuits', () => {
  it('a supply with less than an ohm across it, and a battery with its terminals joined, are named', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5, currentLimit: 3 });
    b.part('resistor', 'e1', { resistance: 0.5 });
    b.doc = { ...b.doc, settings: { ...b.doc.settings, damage: false } };
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a5');
    assert.ok(codes(b.run()).includes('SHORT_CIRCUIT'));
    const joined = new Bench();
    const p = joined.psu();
    joined.lead(p, 'POS', 'a1');
    joined.lead(p, 'NEG', 'b1');
    assert.ok(codes(joined.run()).includes('SHORT_CIRCUIT'));
    const normal = new Bench();
    const q = normal.psu();
    normal.part('resistor', 'e1', { resistance: 100 });
    normal.lead(q, 'POS', 'a1');
    normal.lead(q, 'NEG', 'a5');
    assert.ok(!codes(normal.run()).includes('SHORT_CIRCUIT'));
  });

  it('a supply set to 0 V across a small resistance is not a short: it is asked for no current', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 0, currentLimit: 3 });
    b.part('resistor', 'e1', { resistance: 0.5 });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a5');
    assert.ok(!codes(b.run()).includes('SHORT_CIRCUIT'));
  });

  it('a battery across a wire', () => {
    const b = new Bench();
    b.doc = apply(b.doc, { type: 'add', objectType: 'battery-9v', x: -500, y: -300 });
    const battery = b.doc.parts[0]!.id;
    for (const [terminal, to] of [
      ['+', 'a1'],
      ['-', 'b1'],
    ] as const)
      b.doc = apply(b.doc, {
        type: 'addWire',
        a: { kind: 'terminal', partId: battery, terminal },
        b: b.hole(to),
        colour: 'red',
      });
    const s = b.run();
    const found = s.findings.find((f) => f.code === 'SHORT_CIRCUIT');
    assert.ok(found);
    assert.equal(found.objects[0]!.kind, 'part');
  });
});

describe('the settings of the bench', () => {
  const set = (
    b: Bench,
    key: 'toleranceMode' | 'contactResistance' | 'instrumentAccuracy' | 'damage',
    value: unknown,
  ) => {
    b.doc = apply(b.doc, { type: 'setSetting', key, value });
  };

  it('stated accuracy adds the worst the display may be off by, the same every time, and keeps the solved value', () => {
    const { b, dmm } = divider();
    const exact = dmmOf(b.run(), dmm);
    set(b, 'instrumentAccuracy', true);
    const worst = dmmOf(b.run(), dmm);
    assert.equal(worst.accuracyApplied, true);
    near(worst.value!, exact.value!, 1e-12);
    // 4.7619 + 0.5 % of it + 2 counts of 10 mV.
    near(worst.shown!, 4.7619 * 1.005 + 0.02, 1e-3);
    assert.equal(worst.text, '4.81');
    assert.deepEqual(dmmOf(b.run(), dmm), worst);
  });

  it('with damage off a fuse does not open, and the meter shows OL for a current over its range', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5, currentLimit: 0.5 });
    const dmm = b.dmm({ mode: 'madc' });
    b.lead(psu, 'POS', 'a1');
    b.lead(dmm, 'MA', 'b1');
    b.lead(psu, 'NEG', 'a5');
    b.lead(dmm, 'COM', 'b5');
    set(b, 'damage', false);
    const s = b.run();
    assert.equal(s.damage.length, 0);
    assert.ok(!codes(s).includes('FUSE_BLOWN'));
    assert.equal(dmmOf(s, dmm).state, 'overload');
  });

  it('sampled tolerances give each part a value inside its tolerance, the same on every run', () => {
    const run = (seed: number) => {
      const b = new Bench();
      b.doc = { ...b.doc, seed };
      b.part('resistor', 'e1', { resistance: 1000, tolerance: 5 });
      const dmm = b.dmm({ mode: 'ohm' });
      b.lead(dmm, 'VOHM', 'a1');
      b.lead(dmm, 'COM', 'a5');
      set(b, 'toleranceMode', 'sampled');
      return dmmOf(b.run(), dmm).value!;
    };
    const one = run(1);
    assert.ok(one >= 950 - 1e-9 && one <= 1050 + 1e-9, `${one}`);
    assert.notEqual(one, 1000);
    assert.equal(run(1), one);
    assert.notEqual(run(2), one);
    for (let seed = 0; seed < 200; seed += 1) {
      const factor = toleranceFactor(seed, 'p1', 5);
      assert.ok(factor >= 0.95 && factor <= 1.05);
    }
  });

  it('a contact resistance puts that much in each lead of a part in a hole', () => {
    const b = new Bench();
    b.part('resistor', 'e1', { resistance: 1000 });
    const dmm = b.dmm({ mode: 'ohm' });
    b.lead(dmm, 'VOHM', 'a1');
    b.lead(dmm, 'COM', 'a5');
    assert.equal(dmmOf(b.run(), dmm).shown, 1000);
    set(b, 'contactResistance', 5);
    const s = b.run();
    assert.equal(dmmOf(s, dmm).shown, 1010);
    assert.equal(s.verified, true);
    // The picture's nets are still the ones that are reported.
    assert.ok(Object.keys(s.netVoltage).length > 0);
  });

  it('refuses a setting that is not one, or a value it cannot have', () => {
    const doc = createBench('d', 'T', NOW);
    for (const edit of [
      { type: 'setSetting', key: 'toleranceMode', value: 'wild' },
      { type: 'setSetting', key: 'contactResistance', value: -1 },
      { type: 'setSetting', key: 'contactResistance', value: 11 },
      { type: 'setSetting', key: 'instrumentAccuracy', value: 'yes' },
      { type: 'setSetting', key: 'damage', value: 1 },
    ] as const)
      assert.equal(applyEdit(doc, edit).error, 'bad-value', JSON.stringify(edit));
  });
});

describe('the marker on numbers that did not verify', () => {
  it('names the nets of an island that could not be solved, and none otherwise', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5 });
    b.part('inductor', 'e1', {});
    b.part('inductor', 'd1', {});
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a5');
    assert.ok(b.run().unverifiedNets.length > 0);
    assert.deepEqual(divider().b.run().unverifiedNets, []);
  });
});

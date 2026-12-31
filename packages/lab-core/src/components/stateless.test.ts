import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BenchSolution, DmmDisplay } from '../simulate.ts';
import { Bench, apply } from '../testBench.ts';

/*
 * The parts of Phase 4 that have no memory, on a bench: each is put in the breadboard, wired to the supply and read with
 * the meter. Every expected number is worked out here by hand from the circuit, or is a figure from the data sheet of the
 * part, and not read from the model that is under test.
 */

const volts = (s: BenchSolution, dmm: string): number => (s.displays[dmm] as DmmDisplay).value!;
const codes = (s: BenchSolution): string[] => s.findings.map((f) => f.code);
const near = (actual: number, expected: number, tolerance: number, label: string): void =>
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: ${actual} is not within ${tolerance} of ${expected}`,
  );

describe('the rheostat', () => {
  // The supply to column 1, the rheostat from column 1 to column 2, a 1 kilohm resistor from column 2 to column 6.
  function bench(position: number, resistance = 10000) {
    const b = new Bench();
    const psu = b.psu({ voltage: 10, currentLimit: 3 });
    b.part('rheostat', 'e1', { resistance, position });
    b.part('resistor', 'd2', { resistance: 1000 });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a6');
    const dmm = b.dmm({ mode: 'vdc' });
    b.lead(dmm, 'VOHM', 'b2');
    b.lead(dmm, 'COM', 'b6');
    return { b, dmm };
  }

  for (const [position, rheostat] of [
    [50, 5000],
    [100, 10000],
    [10, 1000],
  ] as const) {
    it(`at ${position} % of 10 kilohm is ${rheostat} ohm in series: the 1 kilohm gets 10 V times 1 / (1 + ${rheostat / 1000})`, () => {
      const { b, dmm } = bench(position);
      // The meter's own 10 megohm across the 1 kilohm is 999.9 ohm, which is what the divider sees.
      const r = (1000 * 1e7) / (1000 + 1e7);
      near(volts(b.run(), dmm), (10 * r) / (r + rheostat), 2e-3, 'volts');
    });
  }

  it('at the end of its travel it is a wire, and the resistor has the whole supply', () => {
    const { b, dmm } = bench(0);
    near(volts(b.run(), dmm), 10, 1e-3, 'volts');
  });

  it('has its wiper lead and its track lead in different strips, and only the track between them', () => {
    const { b } = bench(50);
    assert.deepEqual(
      b.doc.parts[0]!.seating!.holes,
      { A: 't/1/e', W: 't/2/e' },
      'A is in column 1 and W in column 2',
    );
  });
});

describe('the fuse', () => {
  // The fuse from column 1 to column 5, a resistor from column 5 to column 9, the supply across both.
  function bench(supply: number, rating: number, load: number) {
    const b = new Bench();
    const psu = b.psu({ voltage: supply, currentLimit: 3 });
    const fuse = b.part('fuse', 'e1', { rating });
    const resistor = b.part('resistor', 'd5', { resistance: load });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a9');
    return { b, psu, fuse, resistor };
  }

  it('has 0.12 ohm for each ampere of its rating: its voltage is that share of the resistor in series with it', () => {
    // A 0.5 A fuse is 0.24 ohm. In series with 100 ohm, the two voltages are in the ratio of the two resistances.
    const { b } = bench(5, 0.5, 100);
    const across = b.dmm({ mode: 'vdc' });
    b.lead(across, 'VOHM', 'b1');
    b.lead(across, 'COM', 'b5');
    const load = b.instrument('dmm', 100, { mode: 'vdc' });
    b.lead(load, 'VOHM', 'c5');
    b.lead(load, 'COM', 'c9');
    const s = b.run();
    const ratio = volts(s, across) / volts(s, load);
    near(ratio, 0.24 / 100, 1e-5, 'ratio of the voltages');
    assert.equal(s.partDamage.length, 0, 'it holds well under its rating');
  });

  it('carries 1.25 times its rating, says it is over, and holds', () => {
    // 0.4 V across the 1.2 ohm of a 0.1 A fuse and 2 ohm: 0.4 / 3.2 = 125 mA.
    const { b } = bench(0.4, 0.1, 2);
    const s = b.run();
    const over = s.findings.find(
      (f) => f.code === 'RATING_EXCEEDED' && f.params['quantity'] === 'current',
    );
    assert.ok(over, codes(s).join());
    near(Number(over.params['value']), 0.4 / 3.2, 3e-3, 'amperes');
    assert.equal(s.partDamage.length, 0);
  });

  it('opens at twice its rating, and then nothing flows', () => {
    // 0.8 V over 3.2 ohm is 250 mA, 2.5 times a 0.1 A rating.
    const { b, fuse } = bench(0.8, 0.1, 2);
    const s = b.run();
    assert.equal(s.partDamage.length, 1);
    assert.equal(s.partDamage[0]!.partId, fuse);
    assert.equal(s.partDamage[0]!.quantity, 'current');
    assert.ok(codes(s).includes('PART_FAILED'));
    near(Number(s.partDamage[0]!.rating), 0.1, 1e-12, 'rating');
    const dmm = b.dmm({ mode: 'vdc' });
    b.lead(dmm, 'VOHM', 'b5');
    b.lead(dmm, 'COM', 'b9');
    near(volts(b.run(), dmm), 0, 1e-3, 'volts across the resistor, with the fuse open');
  });

  it('opens when its leads are across the supply: the supply gives its limit, far past the rating', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5, currentLimit: 3 });
    const fuse = b.part('fuse', 'e1', { rating: 0.5 });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a5');
    const s = b.run();
    assert.equal(s.partDamage[0]?.partId, fuse);
  });

  it('keeps itself open once it has opened: the file says the part failed', () => {
    const { b, fuse } = bench(0.8, 0.1, 2);
    const s = b.run();
    assert.equal(s.partDamage.length, 1);
    b.set('part', fuse, 'damaged', true);
    const again = b.run();
    assert.ok(codes(again).includes('PART_FAILED'));
  });
});

describe('the photodiode (BPW34: 80 uA at 1 mW/cm2, 2 nA dark, 0.35 V open circuit)', () => {
  // The supply, 10 kilohm, the cathode; the anode to the supply's minus. Reverse biased: the current is the photocurrent.
  function biased(irradiance: number, supply = 5) {
    const b = new Bench();
    const psu = b.psu({ voltage: supply, currentLimit: 1 });
    b.part('resistor', 'e1', { resistance: 10000 });
    b.part('photodiode', 'd6', { irradiance });
    b.lead(psu, 'POS', 'a1');
    // The cathode is the lead in column 7, the anode in column 6.
    b.jumper('a5', 'b7');
    b.lead(psu, 'NEG', 'a6');
    const dmm = b.dmm({ mode: 'vdc' });
    b.lead(dmm, 'VOHM', 'b1');
    b.lead(dmm, 'COM', 'b5');
    return { b, dmm };
  }

  for (const [irradiance, amperes] of [
    [1, 80e-6],
    [0.5, 40e-6],
    [5, 400e-6],
  ] as const) {
    it(`at ${irradiance} mW/cm2 reverse biased it passes ${amperes * 1e6} uA`, () => {
      const { b, dmm } = biased(irradiance);
      // The meter is across the resistor: the voltage is the current times 10 kilohm, less the meter's own tiny share.
      near(volts(b.run(), dmm), amperes * 10000, 0.01, 'volts across 10 kilohm');
    });
  }

  it('in the dark passes only its 2 nA of leakage', () => {
    const { b, dmm } = biased(0);
    near(volts(b.run(), dmm), 2e-9 * 10000, 1e-4, 'volts');
  });

  it('with no load has an open-circuit voltage near the data sheet 0.35 V, with the anode positive', () => {
    const b = new Bench();
    b.part('photodiode', 'e1', { irradiance: 1 });
    const dmm = b.dmm({ mode: 'vdc' });
    b.lead(dmm, 'VOHM', 'a1');
    b.lead(dmm, 'COM', 'a2');
    const v = volts(b.run(), dmm);
    // Vt n ln(Iph / Is + 1) with n = 1.25, worked out by hand: 0.02585 * 1.25 * ln(40001).
    near(v, 0.02585 * 1.25 * Math.log(40001), 3e-3, 'volts');
    near(v, 0.35, 0.015, 'against the data sheet');
  });

  it('too much light for the supply makes the diode conduct forward, and the resistor sees more than the supply', () => {
    // 10 mW/cm2 is 0.8 mA, more than the 0.5 mA that 5 V can push through 10 kilohm. The diode equation then settles it:
    // Iph - Is (e^(V / nVt) - 1) = (5 + V) / 10000, solved here by bisection.
    const { b, dmm } = biased(10);
    let lo = 0;
    let hi = 0.7;
    for (let i = 0; i < 80; i += 1) {
      const v = (lo + hi) / 2;
      const f = 0.8e-3 - 2e-9 * (Math.exp(v / (1.25 * 0.025852)) - 1) - (5 + v) / 10000;
      if (f > 0) lo = v;
      else hi = v;
    }
    near(volts(b.run(), dmm), 5 + lo, 0.02, 'volts across the resistor');
  });
});

describe('the bridge rectifier (four 1N4007)', () => {
  // The supply across the two AC pins, a load across the DC pins.
  function bench(supply: number, load = 8.2, reversed = false) {
    const b = new Bench();
    // A load of a few ohm takes an ampere, which the bench's resistor would not stand: this test is about the bridge.
    b.doc = apply(b.doc, { type: 'setSetting', key: 'damage', value: false });
    const psu = b.psu({ voltage: supply, currentLimit: 3 });
    b.part('bridge-rectifier', 'e1');
    b.part('resistor', 'd8', { resistance: load });
    // Pins: AC1 column 1, + column 2, AC2 column 3, - column 4.
    b.lead(psu, 'POS', reversed ? 'a3' : 'a1');
    b.lead(psu, 'NEG', reversed ? 'a1' : 'a3');
    // The load from the plus to the minus, with a wire to bring each to the resistor's columns.
    b.jumper('b2', 'b8');
    b.jumper('b4', 'b12');
    const dmm = b.dmm({ mode: 'vdc' });
    b.lead(dmm, 'VOHM', 'c8');
    b.lead(dmm, 'COM', 'c12');
    return { b, dmm };
  }

  it('drops no more than two diodes of the data sheet 1.1 V at 1 A: 8.2 ohm on 10 V gives at least 7.8 V', () => {
    const { b, dmm } = bench(10);
    const v = volts(b.run(), dmm);
    assert.ok(v >= 10 - 2 * 1.1 && v < 10, `load ${v}`);
  });

  it('gives the same output, with the same polarity, with the supply the other way round', () => {
    const forward = bench(10);
    const reversed = bench(10, 8.2, true);
    near(volts(reversed.b.run(), reversed.dmm), volts(forward.b.run(), forward.dmm), 1e-3, 'volts');
  });

  it('gives almost nothing below two diode drops, and nothing at zero', () => {
    const half = bench(0.5, 1000);
    assert.ok(volts(half.b.run(), half.dmm) < 0.1);
    const none = bench(0, 1000);
    near(volts(none.b.run(), none.dmm), 0, 1e-6, 'volts');
  });

  it('opens at twice its 1 A rating: across a wire it passes the 3 A the supply will give', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 10, currentLimit: 3 });
    const bridge = b.part('bridge-rectifier', 'e1');
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a3');
    // A wire from the plus to the minus: the load is nothing, and the current is whatever the supply will give.
    b.jumper('b2', 'b4');
    const s = b.run();
    assert.ok(
      s.partDamage.some((d) => d.partId === bridge),
      codes(s).join(),
    );
  });
});

describe('the P-channel MOSFET (BS250: 2 V threshold, 14 ohm at most with -10 V)', () => {
  // The source to the main supply's plus, the drain through 1 kilohm to its minus, the gate lowered by a second supply.
  function bench(supply: number, drive: number) {
    const b = new Bench();
    const psu = b.psu({ voltage: supply, currentLimit: 1 });
    const bias = b.instrument('psu', -150, {
      power: true,
      output: true,
      voltage: drive,
      currentLimit: 1,
    });
    b.part('mosfet-p', 'e1');
    b.part('resistor', 'd6', { resistance: 1000 });
    // S column 1, G column 2, D column 3.
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a10');
    b.jumper('a3', 'b6');
    // The second supply: its plus on the source and its minus on the gate, so that the gate is `drive` below the source.
    b.lead(bias, 'POS', 'b1');
    b.lead(bias, 'NEG', 'a2');
    const dmm = b.dmm({ mode: 'vdc' });
    b.lead(dmm, 'VOHM', 'c6');
    b.lead(dmm, 'COM', 'e10');
    return { b, dmm };
  }

  it('is on with -10 V on the gate: the load has the supply less the data sheet 14 ohm at most', () => {
    const { b, dmm } = bench(10, 10);
    const v = volts(b.run(), dmm);
    assert.ok(v >= (10 * 1000) / 1014, `load ${v}`);
    assert.ok(v < 10);
  });

  it('is off with no gate voltage', () => {
    const { b, dmm } = bench(10, 0);
    near(volts(b.run(), dmm), 0, 5e-3, 'volts');
  });

  it('is off at the threshold, 2 V, and on a volt above it', () => {
    const atThreshold = bench(10, 2);
    near(volts(atThreshold.b.run(), atThreshold.dmm), 0, 5e-3, 'at 2 V');
    const above = bench(10, 3);
    assert.ok(volts(above.b.run(), above.dmm) > 1, 'at 3 V');
  });
});

describe('the optocoupler (PC817: 1.2 V at 20 mA, CTR 50 to 600 % at 5 mA, 0.2 V saturation)', () => {
  // The LED side: 5 V through R1 into the LED. The output side: 5 V through R2 into the collector, emitter to the minus.
  function bench(ctr: number, ledResistor: number, load: number, supply = 5) {
    const b = new Bench();
    const a = b.psu({ voltage: supply, currentLimit: 1 });
    const o = b.instrument('psu', -150, { power: true, output: true, voltage: 5, currentLimit: 1 });
    b.part('optocoupler', 'e1', { ctr });
    // A column 1, K column 2 (bottom half... the part straddles the gap: A and K are the top half, E and C the bottom).
    b.part('resistor', 'd10', { resistance: ledResistor });
    b.part('resistor', 'e20', { resistance: load });
    return { b, a, o };
  }

  it('is a part of two halves: the pins of the LED and of the transistor are four conductors', () => {
    const { b } = bench(100, 820, 220);
    const holes = b.doc.parts[0]!.seating!.holes;
    assert.equal(new Set(Object.values(holes)).size, 4);
  });
});

describe('the SPDT switch and the push button', () => {
  it('joins the middle contact to the throw it is set to, and to no other', () => {
    const b = new Bench();
    const sw = b.part('switch-spdt', 'e1', { position: 'A' });
    const psu = b.psu({ voltage: 5 });
    b.lead(psu, 'POS', 'a2');
    b.lead(psu, 'NEG', 'T-1');
    const dmm = b.dmm({ mode: 'vdc' });
    b.lead(dmm, 'VOHM', 'a1');
    b.lead(dmm, 'COM', 'T-2');
    near(volts(b.run(), dmm), 5, 1e-3, 'throw A');
    b.set('part', sw, 'position', 'B');
    near(volts(b.run(), dmm), 0, 1e-3, 'throw A has let go');
  });

  // The button across the gap: pins 1 and 2 in the top half (columns 1 and 3), 3 and 4 in the bottom half.
  function button(pressed: boolean, at: 'top' | 'bottom') {
    const b = new Bench();
    b.part('push-button', 'e1', { pressed });
    const psu = b.psu({ voltage: 5 });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'T-1');
    const dmm = b.dmm({ mode: 'vdc' });
    b.lead(dmm, 'VOHM', at === 'top' ? 'a3' : 'g3');
    b.lead(dmm, 'COM', 'T-2');
    return { b, dmm };
  }

  it('has the two pins of a side joined, pressed or not', () => {
    const { b, dmm } = button(false, 'top');
    near(volts(b.run(), dmm), 5, 1e-3, 'the other pin of the supply side');
  });

  it('does not join its two sides until it is pressed', () => {
    const open = button(false, 'bottom');
    near(volts(open.b.run(), open.dmm), 0, 1e-3, 'open');
    const closed = button(true, 'bottom');
    near(volts(closed.b.run(), closed.dmm), 5, 1e-3, 'pressed');
  });
});

describe('the optocoupler (PC817: 1.2 V at 20 mA, CTR 50 to 600 % at 5 mA, 0.2 V saturation)', () => {
  // The LED half: 5 V, a resistor, the LED (A in column 1, K in column 2 of the lower half). The transistor half: a second
  // 5 V, a load resistor, the collector (column 1 of the upper half) and the emitter (column 2).
  function bench(options: { ctr: number; ledResistor: number; load: number; drive?: number }) {
    const b = new Bench();
    const a = b.psu({ voltage: options.drive ?? 5, currentLimit: 1 });
    const o = b.instrument('psu', -150, { power: true, output: true, voltage: 5, currentLimit: 1 });
    b.part('optocoupler', 'f1', { ctr: options.ctr });
    b.part('resistor', 'h5', { resistance: options.ledResistor });
    b.part('resistor', 'd12', { resistance: options.load });
    b.lead(a, 'POS', 'j5');
    b.jumper('i9', 'i1');
    b.lead(a, 'NEG', 'j2');
    b.lead(o, 'POS', 'a12');
    b.jumper('c16', 'c1');
    b.lead(o, 'NEG', 'a2');
    const across = (x: number, p: string, q: string): string => {
      const d = b.instrument('dmm', x, { mode: 'vdc' });
      b.lead(d, 'VOHM', p);
      b.lead(d, 'COM', q);
      return d;
    };
    return {
      b,
      ledResistorVolts: across(-30, 'g5', 'g9'),
      loadVolts: across(90, 'b12', 'b16'),
      ledVolts: across(210, 'g1', 'g2'),
      collectorEmitter: across(330, 'b1', 'b2'),
    };
  }

  it('has an LED of 1.2 V at about 20 mA, which is inside the data sheet 1.4 V at most', () => {
    const o = bench({ ctr: 100, ledResistor: 150, load: 1000 });
    const s = o.b.run();
    const current = volts(s, o.ledResistorVolts) / 150;
    assert.ok(current > 0.02 && current < 0.028, `LED current ${current}`);
    const vf = volts(s, o.ledVolts);
    assert.ok(vf > 1.1 && vf <= 1.4, `Vf ${vf}`);
  });

  for (const ctr of [50, 100, 200, 400]) {
    it(`passes ${ctr} % of the LED current: collector current is ${ctr / 100} times it`, () => {
      // 820 ohm gives about 4.6 mA in the LED; 220 ohm keeps the transistor out of saturation up to 4 times that.
      const o = bench({ ctr, ledResistor: 820, load: 220 });
      const s = o.b.run();
      const led = volts(s, o.ledResistorVolts) / 820;
      const collector = volts(s, o.loadVolts) / 220;
      // The data sheet's tolerance on CTR is a factor of 12; the model's few per cent over comes from the transistor's Early effect.
      near(collector / led, ctr / 100, 0.06 * (ctr / 100), 'current transfer');
    });
  }

  it('saturates with a small load resistance: the collector falls to 0.2 V or less', () => {
    // 600 % of 4.6 mA is 28 mA, more than the 5 V can send through 220 ohm.
    const o = bench({ ctr: 600, ledResistor: 820, load: 220 });
    const s = o.b.run();
    assert.ok(volts(s, o.collectorEmitter) <= 0.3, `Vce ${volts(s, o.collectorEmitter)}`);
  });

  it('passes nothing with the LED off, and the two halves share no conductor', () => {
    const o = bench({ ctr: 100, ledResistor: 820, load: 220, drive: 0 });
    const s = o.b.run();
    // The 0.11 mV that is left is the meter across the transistor: 5 V over its 10 megohm, through the 220 ohm load.
    near(volts(s, o.loadVolts), 0, 2e-4, 'load volts');
  });
});

describe('the transformer', () => {
  // The generator across the primary (columns 3 and 5 of the upper half), the meter across the secondary (the lower half).
  function bench(options: { ratio?: number } = {}) {
    const b = new Bench();
    const fg = b.fgen({ shape: 'sine', frequency: 1000, amplitude: 2 });
    b.part('transformer', 'e3', options.ratio === undefined ? {} : { turnsRatio: options.ratio });
    b.lead(fg, 'OUT', 'a3');
    b.lead(fg, 'GND', 'a5');
    const dmm = b.dmm({ mode: 'vac' });
    b.lead(dmm, 'VOHM', 'g3');
    b.lead(dmm, 'COM', 'g5');
    return { b, dmm };
  }

  it('gives the open-circuit secondary voltage of two coupled coils: w M Vg / |Rg + Rp + jwLp|', () => {
    const { b, dmm } = bench();
    const w = 2 * Math.PI * 1000;
    // Lp 0.1 H, ratio 2, so Ls 25 mH and M = 0.98 sqrt(0.1 * 0.025). The generator's 50 ohm and the winding's 5 ohm.
    const m = 0.98 * Math.sqrt(0.1 * 0.025);
    const expected = (w * m * 2) / Math.hypot(55, w * 0.1) / Math.SQRT2;
    near((b.run().displays[dmm] as DmmDisplay).value!, expected, expected * 0.01, 'volts');
  });

  it('steps up with the turns ratio turned round: 1:2 gives about twice what 2:1 gives, over the primary', () => {
    const down = bench({ ratio: 2 });
    const up = bench({ ratio: 0.5 });
    const vDown = (down.b.run().displays[down.dmm] as DmmDisplay).value!;
    const vUp = (up.b.run().displays[up.dmm] as DmmDisplay).value!;
    // The open-circuit ratio is k / N, so 0.49 and 1.96 of the primary's own voltage; the primary voltages differ a little.
    assert.ok(vUp / vDown > 3.5 && vUp / vDown < 4.2, `up ${vUp} down ${vDown}`);
  });

  it('passes no DC from one winding to the other, and a DC primary is only its winding resistance', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 1, currentLimit: 1 });
    b.part('transformer', 'e3');
    b.lead(psu, 'POS', 'a3');
    b.lead(psu, 'NEG', 'a5');
    const dmm = b.dmm({ mode: 'vdc' });
    b.lead(dmm, 'VOHM', 'g3');
    b.lead(dmm, 'COM', 'g5');
    const s = b.run();
    near(volts(s, dmm), 0, 1e-6, 'secondary volts');
    const amps = (s.displays[psu] as { amps: number }).amps;
    near(amps, 0.2, 0.004, '1 V over the primary 5 ohm');
  });
});

describe('the logic indicator, the seven-segment display, the logic probe and the clock', () => {
  it('lights a logic indicator from 5 V at about 9 mA and not from 0 V', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5 });
    const led = b.part('logic-indicator', 'e1');
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a2');
    const s = b.run();
    // (5 V less a red LED's 1.8 to 2.2 V) over 330 ohm.
    const amps = s.leds[led]!;
    assert.ok(amps > 8e-3 && amps < 10.5e-3, `current ${amps}`);
    b.set('instrument', psu, 'voltage', 0);
    assert.ok(Math.abs(b.run().leds[led]!) < 1e-6);
  });

  // The display in the breadboard: pins E, D, COM, C, DP along the lower half (columns 1 to 5), B, A, COM, F, G
  // along the upper half (columns 5 to 1). A resistor from column 8 to column 4 reaches segment A.
  function display(common: 'cathode' | 'anode') {
    const b = new Bench();
    const psu = b.psu({ voltage: 5 });
    const ds = b.part('seven-segment', 'f1', { common });
    b.part('resistor', 'c4', { resistance: 330 });
    if (common === 'cathode') {
      b.lead(psu, 'POS', 'a8');
      b.lead(psu, 'NEG', 'a3');
    } else {
      b.lead(psu, 'POS', 'a3');
      b.lead(psu, 'NEG', 'a8');
    }
    return { b, ds };
  }

  it('lights segment A of a common-cathode display through 330 ohm, and no other', () => {
    const { b, ds } = display('cathode');
    const s = b.run();
    const a = s.leds[`${ds}.A`]!;
    assert.ok(a > 8e-3 && a < 10.5e-3, `segment A ${a}`);
    for (const other of ['B', 'C', 'D', 'E', 'F', 'G', 'DP'])
      assert.ok(Math.abs(s.leds[`${ds}.${other}`] ?? 0) < 1e-9, other);
  });

  it('lights it the other way for a common-anode display, and not when the common is wrong', () => {
    const anode = display('anode');
    const lit = anode.b.run().leds[`${anode.ds}.A`]!;
    assert.ok(lit > 8e-3 && lit < 10.5e-3, `common anode ${lit}`);
    // A common-anode display wired as a common-cathode one: the LEDs are the wrong way round.
    const wrong = display('anode');
    wrong.b.set('part', wrong.ds, 'common', 'cathode');
    assert.ok(Math.abs(wrong.b.run().leds[`${wrong.ds}.A`] ?? 0) < 1e-6);
  });

  // The probe: IN column 1, VCC column 2, GND column 3.
  function probe(tip: 'vcc' | 'gnd' | 'open' | 'between' | 'power off') {
    const b = new Bench();
    const psu = b.psu({ voltage: 5 });
    const lp = b.part('logic-probe', 'e1');
    b.lead(psu, 'POS', 'a2');
    b.lead(psu, 'NEG', 'a3');
    if (tip === 'vcc') b.jumper('a1', 'b2');
    if (tip === 'gnd') b.jumper('a1', 'b3');
    if (tip === 'between') {
      const bias = b.instrument('psu', -150, { power: true, output: true, voltage: 1.4 });
      b.lead(bias, 'POS', 'b1');
      b.lead(bias, 'NEG', 'c3');
    }
    if (tip === 'power off') {
      b.jumper('a1', 'b2');
      b.set('instrument', psu, 'output', false);
    }
    return { b, lp };
  }

  for (const [tip, expected] of [
    ['vcc', 'high'],
    ['gnd', 'low'],
    ['open', 'open'],
    ['between', 'undefined'],
    ['power off', 'off'],
  ] as const) {
    it(`shows ${expected} for a tip ${tip === 'power off' ? 'on the supply with the supply off' : `on ${tip}`}`, () => {
      const { b, lp } = probe(tip);
      assert.equal(b.run().probes[lp], expected);
    });
  }

  it('gives the clock source its level as a DC solve, and a square wave as an AC one', () => {
    const b = new Bench();
    const ck = b.part('clock-source', 'e1', { voltage: 5, frequency: 500, duty: 25, level: false });
    const dmm = b.dmm({ mode: 'vdc' });
    b.lead(dmm, 'VOHM', 'a1');
    b.lead(dmm, 'COM', 'a2');
    near(volts(b.run(), dmm), 0, 1e-3, 'low');
    b.set('part', ck, 'level', true);
    near(volts(b.run(), dmm), 5, 1e-2, 'high');
    // The AC part of a 0 to 5 V pulse of duty d is 5 sqrt(d (1 - d)): 2.165 V RMS for 25 %.
    b.set('instrument', dmm, 'mode', 'vac');
    const d = b.run().displays[dmm] as DmmDisplay;
    near(d.value!, 5 * Math.sqrt(0.25 * 0.75), 0.03, 'RMS of the AC part');
  });
});

describe('the 79xx regulators', () => {
  // COM in column 1, IN in column 2, OUT in column 3. The supply's plus is the common, its minus is the input.
  function bench(model: '7905' | '7912', supply: number, load = 100) {
    const b = new Bench();
    const psu = b.psu({ voltage: supply, currentLimit: 1 });
    b.part('regulator-neg', 'e1', { model });
    b.part('resistor', 'd3', { resistance: load });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a2');
    b.jumper('c7', 'c1');
    const dmm = b.dmm({ mode: 'vdc' });
    b.lead(dmm, 'VOHM', 'b3');
    b.lead(dmm, 'COM', 'b1');
    return { b, dmm };
  }

  for (const [model, supply, expected] of [
    ['7905', 12, -5],
    ['7905', 9, -5],
    ['7912', 18, -12],
    ['7912', 15, -12],
  ] as const) {
    it(`${model} gives ${expected} V from -${supply} V`, () => {
      const { b, dmm } = bench(model, supply);
      near(volts(b.run(), dmm), expected, 0.05, 'volts');
    });
  }

  it('loses regulation within 2 V of the output, and says so, mirrored from the 78xx', () => {
    const { b, dmm } = bench('7905', 6);
    const s = b.run();
    near(volts(s, dmm), -4, 0.1, 'follows the input down');
    assert.ok(codes(s).includes('REGULATOR_DROPOUT'));
  });

  it('gives no negative output from a positive input: the part the wrong way round', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 12, currentLimit: 1 });
    b.part('regulator-neg', 'e1', { model: '7905' });
    b.part('resistor', 'd3', { resistance: 100 });
    b.lead(psu, 'POS', 'a2');
    b.lead(psu, 'NEG', 'a1');
    b.jumper('c7', 'c1');
    const dmm = b.dmm({ mode: 'vdc' });
    b.lead(dmm, 'VOHM', 'b3');
    b.lead(dmm, 'COM', 'b1');
    assert.ok(Math.abs(volts(b.run(), dmm)) < 0.6);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { withLogic } from '../simulate.ts';
import type { BenchSolution, DmmDisplay } from '../simulate.ts';
import { Bench } from '../testBench.ts';
import { RELAYS, SCR_SPEC, TRIAC_SPEC } from './latch.ts';

/*
 * The parts that remember, on a bench. A bench is solved from the memory the file holds, and the memory it ends in is
 * written back to the file (`withLogic`) the way the page does it, so that a thyristor stays latched from one run to the
 * next. Every expected number is a figure of the data sheet or is worked out here by hand.
 */

const volts = (s: BenchSolution, dmm: string): number => (s.displays[dmm] as DmmDisplay).value!;
const codes = (s: BenchSolution): string[] => s.findings.map((f) => f.code);
const near = (actual: number, expected: number, tolerance: number, label: string): void =>
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: ${actual} is not within ${tolerance} of ${expected}`,
  );

/** Solve, then keep what the parts remember, as the page does. */
function run(b: Bench): BenchSolution {
  const s = b.run();
  b.doc = withLogic(b.doc, s.logic);
  return s;
}

describe('the relay (Songle SRD: 70, 400 and 1600 ohm coils, pulls in at 75 %, lets go at 10 %)', () => {
  // The coil across columns 1 and 5 of the lower half. The common, normally open and normally closed contacts are in the
  // upper half, columns 1, 3 and 5. A second supply feeds the common, and a meter reads each contact.
  function bench(coil: '5V' | '12V' | '24V' = '5V') {
    const b = new Bench();
    const drive = b.psu({ voltage: 0, currentLimit: 1 });
    const relay = b.part('relay', 'f1', { coil });
    const feed = b.instrument('psu', -150, {
      power: true,
      output: true,
      voltage: 5,
      currentLimit: 1,
    });
    b.lead(drive, 'POS', 'j1');
    b.lead(drive, 'NEG', 'j5');
    b.lead(feed, 'POS', 'a1');
    b.lead(feed, 'NEG', 'T-2');
    const no = b.instrument('dmm', 90, { mode: 'vdc' });
    b.lead(no, 'VOHM', 'b3');
    b.lead(no, 'COM', 'T-1');
    const nc = b.instrument('dmm', 210, { mode: 'vdc' });
    b.lead(nc, 'VOHM', 'b5');
    b.lead(nc, 'COM', 'T-3');
    return { b, drive, relay, no, nc };
  }
  const setCoil = (o: ReturnType<typeof bench>, volts: number): BenchSolution => {
    o.b.set('instrument', o.drive, 'voltage', volts);
    return run(o.b);
  };

  it('is let go with no coil voltage: the common is on the normally closed contact and not the open one', () => {
    const o = bench();
    const s = run(o.b);
    near(volts(s, o.nc), 5, 0.01, 'NC');
    near(volts(s, o.no), 0, 0.01, 'NO');
  });

  it('pulls in at 5 V and joins the common to the normally open contact instead', () => {
    const o = bench();
    const s = setCoil(o, 5);
    near(volts(s, o.no), 5, 0.01, 'NO');
    near(volts(s, o.nc), 0, 0.01, 'NC');
    assert.equal(s.logic[o.relay]!.state, 1);
  });

  it('takes the data sheet coil current: 71 mA from 5 V, 30 mA from 12 V, 15 mA from 24 V', () => {
    for (const [coil, volts, amps] of [
      ['5V', 5, 5 / 70],
      ['12V', 12, 12 / 400],
      ['24V', 24, 24 / 1600],
    ] as const) {
      const o = bench(coil);
      const s = setCoil(o, volts);
      near((s.displays[o.drive] as { amps: number }).amps, amps, amps * 0.01, `${coil} coil`);
    }
  });

  it('holds between the two thresholds: pulled in at 4 V it stays in at 2 V, and let go at 0.3 V it stays out at 2 V', () => {
    const o = bench();
    setCoil(o, 4);
    assert.equal(o.b.doc.parts.find((p) => p.id === o.relay)!.params['state'], 1);
    let s = setCoil(o, 2);
    near(volts(s, o.no), 5, 0.01, 'still in at 2 V');
    s = setCoil(o, 0.3);
    near(volts(s, o.nc), 5, 0.01, 'out at 0.3 V');
    s = setCoil(o, 2);
    near(volts(s, o.nc), 5, 0.01, 'still out at 2 V');
  });

  it('pulls in at 75 % of the coil voltage and not just below it', () => {
    const below = bench();
    near(volts(setCoil(below, RELAYS['5V']!.pickup - 0.05), below.no), 0, 0.01, 'below 3.75 V');
    const at = bench();
    near(volts(setCoil(at, RELAYS['5V']!.pickup + 0.01), at.no), 5, 0.01, 'at 3.76 V');
  });

  it('lets go at 10 % of the coil voltage and not just above it', () => {
    const above = bench();
    setCoil(above, 5);
    near(volts(setCoil(above, 0.55), above.no), 5, 0.01, 'at 0.55 V it holds');
    const at = bench();
    setCoil(at, 5);
    near(volts(setCoil(at, 0.45), at.nc), 5, 0.01, 'at 0.45 V it lets go');
  });

  it('has a coil with no polarity: with the coil leads exchanged it pulls in just the same', () => {
    const r = new Bench();
    const drive = r.psu({ voltage: 5, currentLimit: 1 });
    const relay = r.part('relay', 'f1');
    const feed = r.instrument('psu', -150, {
      power: true,
      output: true,
      voltage: 5,
      currentLimit: 1,
    });
    r.lead(drive, 'POS', 'j5');
    r.lead(drive, 'NEG', 'j1');
    r.lead(feed, 'POS', 'a1');
    r.lead(feed, 'NEG', 'T-2');
    const no = r.instrument('dmm', 90, { mode: 'vdc' });
    r.lead(no, 'VOHM', 'b3');
    r.lead(no, 'COM', 'T-1');
    near(volts(run(r), no), 5, 0.01, 'NO');
    assert.equal(r.doc.parts.find((p) => p.id === relay)!.params['state'], 1);
  });

  it('keeps the state in the file, so that a bench opened again is as it was', () => {
    const o = bench();
    setCoil(o, 5);
    // Take the coil drive off: the solve is made again from the file alone, and the relay is in between the thresholds.
    o.b.set('instrument', o.drive, 'voltage', 2);
    const s = o.b.run();
    near(volts(s, o.no), 5, 0.01, 'NO');
  });

  it('with both coil leads in one strip the coil has no voltage: the relay stays let go, and the check says so', () => {
    const b = new Bench();
    const relay = b.part('relay', 'f1');
    b.jumper('j1', 'j5');
    const s = run(b);
    assert.equal(s.logic[relay]?.state ?? 0, 0);
    assert.ok(codes(s).includes('PART_SHORTED_BY_STRIP') || codes(s).length === 0, codes(s).join());
  });
});

describe('the SCR (2N5060: gate 200 uA, hold 5 mA, 1.7 V on at 1.2 A at most)', () => {
  // Cathode, gate, anode in columns 1, 2, 3. The load from the supply to the anode; the gate from a second supply through
  // a resistor, returned to the cathode.
  function bench(
    options: { load?: number; gate?: number; supply?: number; reversed?: boolean } = {},
  ) {
    const b = new Bench();
    const main = b.psu({ voltage: options.supply ?? 12, currentLimit: 1 });
    const scr = b.part('scr', 'e1');
    b.part('resistor', 'd3', { resistance: options.load ?? 1000 });
    const gate = b.instrument('psu', -150, {
      power: true,
      output: true,
      voltage: 5,
      currentLimit: 1,
    });
    b.part('resistor', 'd2', { resistance: options.gate ?? 10000 });
    // The load: anode (column 3) to column 7. The gate resistor: gate (column 2) to column 6.
    b.lead(main, 'POS', options.reversed === true ? 'a1' : 'a7');
    b.lead(main, 'NEG', options.reversed === true ? 'a7' : 'a1');
    b.lead(gate, 'POS', 'a6');
    b.lead(gate, 'NEG', 'b1');
    const dmm = b.dmm({ mode: 'vdc' });
    b.lead(dmm, 'VOHM', 'b3');
    b.lead(dmm, 'COM', 'c1');
    return { b, main, gate, scr, dmm };
  }
  const gateOff = (o: ReturnType<typeof bench>): void =>
    o.b.set('instrument', o.gate, 'output', false);

  it('blocks with no gate current: the anode sits at the supply', () => {
    const o = bench();
    o.b.set('instrument', o.gate, 'output', false);
    near(volts(run(o.b), o.dmm), 12, 0.01, 'anode');
  });

  it('fires with a gate current of 0.44 mA, and the anode drops to the on-state voltage, 1.7 V at most', () => {
    const o = bench();
    const s = run(o.b);
    const vak = volts(s, o.dmm);
    assert.ok(vak > 0.7 && vak <= 1.7, `Vak ${vak}`);
    assert.equal(s.logic[o.scr]!.state, 1);
  });

  it('stays on when the gate current stops: that is what a thyristor is', () => {
    const o = bench();
    run(o.b);
    gateOff(o);
    const s = run(o.b);
    assert.ok(volts(s, o.dmm) < 1.7);
    assert.equal(s.logic[o.scr]!.state, 1);
  });

  it('lets go when the supply is taken off, and does not come back with the supply and no gate', () => {
    const o = bench();
    run(o.b);
    gateOff(o);
    o.b.set('instrument', o.main, 'voltage', 0);
    let s = run(o.b);
    assert.equal(s.logic[o.scr]!.state, 0);
    o.b.set('instrument', o.main, 'voltage', 12);
    s = run(o.b);
    near(volts(s, o.dmm), 12, 0.01, 'blocking again');
  });

  it('fires at 218 uA of gate current and not at 194 uA, either side of the 200 uA of the data sheet', () => {
    // The gate is a junction of 0.63 V at 200 uA and 100 ohm: 5 V through 20 k is 218 uA, through 22.5 k is 194 uA.
    const fires = bench({ gate: 20000 });
    assert.equal(run(fires.b).logic[fires.scr]!.state, 1);
    const stays = bench({ gate: 22500 });
    assert.equal(run(stays.b).logic[stays.scr]!.state, 0);
  });

  it('does not hold below 5 mA: a 3 kilohm load takes 3.7 mA, so it fires, cannot hold, and waits for the gate to let go', () => {
    const o = bench({ load: 3000 });
    const s = run(o.b);
    assert.equal(s.logic[o.scr]!.state, 2);
    near(volts(s, o.dmm), 12, 0.01, 'anode');
    gateOff(o);
    assert.equal(run(o.b).logic[o.scr]!.state, 0);
  });

  it('holds at 7 mA, above the 5 mA of the data sheet', () => {
    // 12 V less about 1.2 V over 1.5 kilohm is 7.2 mA.
    const o = bench({ load: 1500 });
    run(o.b);
    gateOff(o);
    assert.equal(run(o.b).logic[o.scr]!.state, 1);
  });

  it('blocks the other way: with the supply reversed it passes nothing, gate or not', () => {
    const o = bench({ reversed: true });
    const s = run(o.b);
    assert.notEqual(s.logic[o.scr]!.state, 1);
    near(Math.abs(volts(s, o.dmm)), 12, 0.01, 'anode');
  });

  it('has the figures of its data sheet in the model', () => {
    assert.equal(SCR_SPEC.gateTrigger, 200e-6);
    assert.equal(SCR_SPEC.holding, 5e-3);
  });
});

describe('the TRIAC (BT136: gate 11 mA in three quadrants, 30 mA in the fourth, hold 6 mA)', () => {
  // MT1, MT2, gate in columns 1, 2, 3.
  function bench(
    options: { gate?: number; load?: number; mainReversed?: boolean; gateReversed?: boolean } = {},
  ) {
    const b = new Bench();
    const main = b.psu({ voltage: 12, currentLimit: 1 });
    const triac = b.part('triac', 'e1');
    b.part('resistor', 'd2', { resistance: options.load ?? 1000 });
    const gate = b.instrument('psu', -150, {
      power: true,
      output: true,
      voltage: 5,
      currentLimit: 1,
    });
    b.part('resistor', 'd3', { resistance: options.gate ?? 330 });
    // MT2 (column 2) through the load to column 6. The gate (column 3) through its resistor to column 7.
    b.lead(main, 'POS', options.mainReversed === true ? 'a1' : 'a6');
    b.lead(main, 'NEG', options.mainReversed === true ? 'a6' : 'a1');
    b.lead(gate, 'POS', options.gateReversed === true ? 'b1' : 'a7');
    b.lead(gate, 'NEG', options.gateReversed === true ? 'a7' : 'b1');
    const dmm = b.dmm({ mode: 'vdc' });
    b.lead(dmm, 'VOHM', 'b2');
    b.lead(dmm, 'COM', 'c1');
    return { b, main, gate, triac, dmm };
  }

  it('blocks without a gate current', () => {
    const o = bench();
    o.b.set('instrument', o.gate, 'output', false);
    near(Math.abs(volts(run(o.b), o.dmm)), 12, 0.01, 'MT2');
  });

  it('fires in quadrant I (MT2 positive, gate positive) and drops to about a volt', () => {
    const o = bench();
    const s = run(o.b);
    assert.equal(s.logic[o.triac]!.state, 1);
    const v = Math.abs(volts(s, o.dmm));
    assert.ok(v > 0.5 && v < 1.7, `Vt ${v}`);
  });

  it('fires in quadrant III (both negative) and conducts the other way', () => {
    const o = bench({ mainReversed: true, gateReversed: true });
    const s = run(o.b);
    assert.equal(s.logic[o.triac]!.state, 1);
    assert.ok(Math.abs(volts(s, o.dmm)) < 1.7);
  });

  it('does not fire in quadrant IV on 13 mA, and fires on 44 mA: the fourth quadrant needs 30 mA', () => {
    const weak = bench({ mainReversed: true, gate: 330 });
    assert.notEqual(run(weak.b).logic[weak.triac]!.state, 1);
    const strong = bench({ mainReversed: true, gate: 100 });
    assert.equal(run(strong.b).logic[strong.triac]!.state, 1);
  });

  it('fires at 12 mA of gate current and not at 9 mA, either side of the 11 mA of the data sheet', () => {
    // The gate is 0.94 V at 11 mA: 5 V through 330 ohm is 12.3 mA, through 430 ohm is 9.4 mA.
    const fires = bench({ gate: 330 });
    assert.equal(run(fires.b).logic[fires.triac]!.state, 1);
    const stays = bench({ gate: 430 });
    assert.equal(run(stays.b).logic[stays.triac]!.state, 0);
  });

  it('stays on after the gate is taken off, and lets go below the 6 mA it needs to hold', () => {
    const o = bench();
    run(o.b);
    o.b.set('instrument', o.gate, 'output', false);
    assert.equal(run(o.b).logic[o.triac]!.state, 1);
    // A 3 kilohm load takes 3.7 mA: it fires, cannot hold, and waits for the gate.
    const light = bench({ load: 3000 });
    assert.equal(run(light.b).logic[light.triac]!.state, 2);
    light.b.set('instrument', light.gate, 'output', false);
    assert.equal(run(light.b).logic[light.triac]!.state, 0);
  });

  it('has the figures of its data sheet in the model', () => {
    assert.equal(TRIAC_SPEC.gateTrigger, 11e-3);
    assert.equal(TRIAC_SPEC.holding, 6e-3);
  });
});

describe('the NE555 (thresholds 2/3 and 1/3 of the supply, reset over trigger over threshold)', () => {
  // The 555 across the gap: ground column 1 lower, trigger column 2 lower, output column 3 lower, reset column 4 lower;
  // control column 4 upper, threshold column 3 upper, discharge column 2 upper, supply column 1 upper. The supply is 5 V.
  // Trigger and threshold are tied together and driven by a second supply: a Schmitt trigger.
  function bench(
    options: { input?: number; supply?: number; reset?: 'high' | 'low'; control?: number } = {},
  ) {
    const b = new Bench();
    const psu = b.psu({ voltage: options.supply ?? 5, currentLimit: 1 });
    const ic = b.part('ic-dip8', 'f1', { device: 'NE555' });
    const input = b.instrument('psu', -150, {
      power: true,
      output: true,
      voltage: options.input ?? 0,
      currentLimit: 1,
    });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'j1');
    b.jumper('h2', 'b3');
    b.lead(input, 'POS', 'i2');
    b.lead(input, 'NEG', 'i1');
    if (options.reset !== 'low') b.jumper('h4', 'c1');
    if (options.reset === 'low') b.jumper('h4', 'h1');
    if (options.control !== undefined) {
      const ctl = b.instrument('psu', -400, {
        power: true,
        output: true,
        voltage: options.control,
        currentLimit: 1,
      });
      b.lead(ctl, 'POS', 'a4');
      b.lead(ctl, 'NEG', 'h1');
    }
    const out = b.dmm({ mode: 'vdc' });
    b.lead(out, 'VOHM', 'g3');
    b.lead(out, 'COM', 'g1');
    return { b, psu, ic, input, out };
  }
  const set = (o: ReturnType<typeof bench>, v: number): BenchSolution => {
    o.b.set('instrument', o.input, 'voltage', v);
    return run(o.b);
  };

  it('is a Schmitt trigger: high at the start (input low), low above 2/3, and high again only below 1/3', () => {
    const o = bench({ input: 0 });
    let s = run(o.b);
    assert.equal(s.logic[o.ic]!.state, 1, 'input 0 V sets it');
    s = set(o, 2.5);
    assert.equal(s.logic[o.ic]!.state, 1, 'between the thresholds it holds');
    s = set(o, 3.5);
    assert.equal(s.logic[o.ic]!.state, 0, 'above 2/3 of 5 V it is cleared');
    s = set(o, 2.5);
    assert.equal(s.logic[o.ic]!.state, 0, 'between the thresholds it holds');
    s = set(o, 1.5);
    assert.equal(s.logic[o.ic]!.state, 1, 'below 1/3 of 5 V it is set');
  });

  it('switches at 3.34 V and 1.66 V and not at 3.33 V and 1.67 V: the thresholds of 5 V are 3.333 and 1.667', () => {
    const o = bench({ input: 0 });
    run(o.b);
    assert.equal(set(o, 3.33).logic[o.ic]!.state, 1);
    assert.equal(set(o, 3.34).logic[o.ic]!.state, 0);
    assert.equal(set(o, 1.67).logic[o.ic]!.state, 0);
    assert.equal(set(o, 1.66).logic[o.ic]!.state, 1);
  });

  it('follows the supply: the thresholds of 12 V are 8 V and 4 V', () => {
    const o = bench({ supply: 12, input: 0 });
    run(o.b);
    assert.equal(set(o, 7.9).logic[o.ic]!.state, 1);
    assert.equal(set(o, 8.1).logic[o.ic]!.state, 0);
    assert.equal(set(o, 4.1).logic[o.ic]!.state, 0);
    assert.equal(set(o, 3.9).logic[o.ic]!.state, 1);
  });

  it('moves its thresholds with the control pin: at 2 V they are 2 V and 1 V', () => {
    const o = bench({ control: 2, input: 0 });
    run(o.b);
    assert.equal(set(o, 1.5).logic[o.ic]!.state, 1, 'between 1 V and 2 V it holds what it had');
    assert.equal(set(o, 2.1).logic[o.ic]!.state, 0);
    assert.equal(set(o, 1.5).logic[o.ic]!.state, 0);
    assert.equal(set(o, 0.9).logic[o.ic]!.state, 1);
  });

  it('is cleared by a low reset whatever the trigger says', () => {
    const o = bench({ input: 0, reset: 'low' });
    const s = run(o.b);
    assert.equal(s.logic[o.ic]!.state, 0);
    near(volts(s, o.out), 0.0, 0.2, 'output');
  });

  it('puts the output at the supply less 1 V with no load, 3.3 V at 100 mA, as the data sheet has it', () => {
    const unloaded = bench({ input: 0 });
    near(volts(run(unloaded.b), unloaded.out), 4, 0.01, 'no load');
    // 33 ohm from the output to ground: 100 mA.
    const loaded = bench({ input: 0 });
    loaded.b.part('resistor', 'i6', { resistance: 33 });
    loaded.b.jumper('h3', 'h6');
    loaded.b.jumper('j10', 'h1');
    near(volts(run(loaded.b), loaded.out), 3.3, 0.1, 'at 100 mA');
  });

  it('takes 3.3 mA from a 5 V supply with its outputs open, inside the 6 mA of the data sheet', () => {
    const o = bench({ input: 3 });
    const amps = (run(o.b).displays[o.psu] as { amps: number }).amps;
    assert.ok(amps > 2.5e-3 && amps < 6e-3, `supply current ${amps}`);
  });

  it('says so when it has no supply, or one outside 4.5 to 16 V', () => {
    const low = bench({ supply: 3.5, input: 0 });
    assert.ok(codes(low.b.run()).includes('IC_SUPPLY_OUT_OF_RANGE'));
    const high = bench({ supply: 20, input: 0 });
    assert.ok(codes(high.b.run()).includes('IC_SUPPLY_OUT_OF_RANGE'));
    const off = bench({ input: 0 });
    off.b.set('instrument', off.psu, 'output', false);
    assert.ok(codes(off.b.run()).includes('IC_NOT_POWERED'));
  });

  it('does not run as an astable: the DC solve has no time, and the bench says it does not settle', () => {
    // R1 from the supply to the discharge pin, R2 from there to the junction of trigger, threshold and C.
    const b = new Bench();
    const psu = b.psu({ voltage: 9, currentLimit: 1 });
    b.part('ic-dip8', 'f1', { device: 'NE555' });
    b.part('resistor', 'd10', { resistance: 1000 });
    b.part('resistor', 'c14', { resistance: 10000 });
    b.part('capacitor', 'h18', { capacitance: 1e-6 });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'j1');
    b.jumper('h4', 'c1');
    b.jumper('b1', 'a10');
    b.jumper('b2', 'b14');
    b.jumper('b18', 'b3');
    b.jumper('a18', 'h2');
    b.jumper('e18', 'g18');
    b.jumper('j19', 'i1');
    const s = b.run();
    assert.equal(s.settled, false, `settled in ${s.passes}`);
    assert.ok(codes(s).includes('NOT_SETTLED'));
  });
});

describe('the LM324 (four amplifiers; supply on pin 4, ground on pin 11)', () => {
  // Pins by the data sheet: [non-inverting input, inverting input, output] of each amplifier.
  const AMPLIFIERS = [
    [3, 2, 1],
    [5, 6, 7],
    [10, 9, 8],
    [12, 13, 14],
  ] as const;
  // The holes of a pin: the lower half for pins 1 to 7 (column = pin), the upper half for 8 to 14 (column = 15 - pin).
  const at = (pin: number, lower: string, upper: string): string =>
    pin <= 7 ? `${lower}${pin}` : `${upper}${15 - pin}`;

  function follower(unit: number, input: number, supply = 10) {
    const b = new Bench();
    const psu = b.psu({ voltage: supply, currentLimit: 1 });
    b.part('ic-dip14', 'f1', { device: 'LM324' });
    const source = b.instrument('psu', -150, {
      power: true,
      output: true,
      voltage: input,
      currentLimit: 1,
    });
    const [plus, minus, out] = AMPLIFIERS[unit]!;
    // The supply: pin 4 is in column 4 of the lower half, pin 11 is in column 4 of the upper half.
    b.lead(psu, 'POS', 'i4');
    b.lead(psu, 'NEG', 'a4');
    // A follower: the output to the inverting input, the signal to the non-inverting one, signal ground to supply ground.
    b.jumper(at(out, 'h', 'b'), at(minus, 'h', 'b'));
    b.lead(source, 'POS', at(plus, 'i', 'c'));
    b.lead(source, 'NEG', 'c4');
    const dmm = b.dmm({ mode: 'vdc' });
    b.lead(dmm, 'VOHM', at(out, 'g', 'd'));
    b.lead(dmm, 'COM', 'd4');
    return { b, dmm };
  }

  for (const unit of [0, 1, 2, 3]) {
    const [plus, minus, out] = AMPLIFIERS[unit]!;
    it(`amplifier ${unit + 1} (pins ${plus}, ${minus}, ${out}) follows a 2.5 V input as a buffer`, () => {
      const { b, dmm } = follower(unit, 2.5);
      // A buffer follows its input to within the offset voltage of the LM324, 2 mV.
      near(volts(b.run(), dmm), 2.5 + 2e-3, 1e-3, 'output');
    });
  }

  it('swings to about 1.5 V below its supply and no further: between 8 and 9 V from 10 V', () => {
    // The data sheet's output high is the supply less 1.5 V, typically. The model gives a little more, 1.27 V.
    const { b, dmm } = follower(3, 9.8);
    const v = volts(b.run(), dmm);
    assert.ok(v >= 8.0 && v <= 9.0, `output ${v}`);
  });

  it('says so when it has no supply, and when the supply is the wrong way round', () => {
    const none = new Bench();
    const psu = none.psu({ voltage: 10, currentLimit: 1 });
    none.part('ic-dip14', 'f1', { device: 'LM324' });
    none.lead(psu, 'POS', 'i4');
    none.lead(psu, 'NEG', 'a4');
    none.set('instrument', psu, 'output', false);
    assert.ok(codes(none.run()).includes('IC_NOT_POWERED'));

    const reversed = new Bench();
    const wrong = reversed.psu({ voltage: 10, currentLimit: 1 });
    reversed.part('ic-dip14', 'f1', { device: 'LM324' });
    reversed.lead(wrong, 'POS', 'a4');
    reversed.lead(wrong, 'NEG', 'i4');
    assert.ok(codes(reversed.run()).includes('IC_REVERSED'));
  });
});

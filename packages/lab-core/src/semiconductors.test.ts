import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BenchSolution, DmmDisplay } from './simulate.ts';
import type { ScopeDisplay } from './scope.ts';
import { Bench } from './testBench.ts';

const near = (actual: number, expected: number, relative: number, what = ''): void =>
  assert.ok(
    Math.abs(actual - expected) <= relative * Math.abs(expected),
    `${what}: ${actual} is not ${expected} within ${relative}`,
  );
const codes = (s: BenchSolution): string[] => s.findings.map((f) => f.code);
const dmmOf = (s: BenchSolution, id: string): DmmDisplay => s.displays[id] as DmmDisplay;

describe('an LED on the bench', () => {
  function led(colour: string, ohms: number, volts = 5) {
    const b = new Bench();
    const psu = b.psu({ voltage: volts });
    b.part('resistor', 'e1', { resistance: ohms, tolerance: 0 });
    const id = b.part('led', 'd5', { colour });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a6');
    return { b, id, psu };
  }

  it('lights at its forward voltage: a red LED on 5 V through 220 Ω takes about 14 mA, and its brightness is read from that', () => {
    const { b, id } = led('red', 220);
    const s = b.run();
    const current = s.leds[id]!;
    assert.ok(current > 0.012 && current < 0.016, `current ${current}`);
    assert.equal(s.verified, true);
    assert.deepEqual(codes(s), []);
  });

  it('the colours differ by their forward voltage: blue needs more than red, and does not light on 2.5 V', () => {
    const red = led('red', 220, 3).b.run();
    const blue = led('blue', 220, 3);
    const b = blue.b.run();
    assert.ok(Object.values(red.leds)[0]! > 4e-3);
    assert.ok(Object.values(b.leds)[0]! < 1e-3);
  });

  it('turned the wrong way round it carries nothing', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5 });
    b.part('resistor', 'e1', { resistance: 220, tolerance: 0 });
    const id = b.part('led', 'd5', {});
    b.lead(psu, 'POS', 'a6');
    b.lead(psu, 'NEG', 'a1');
    assert.ok(Math.abs(b.run().leds[id]!) < 1e-9);
  });
});

describe('the diode test of the meter', () => {
  function bench(forward: boolean, mode = 'diode') {
    const b = new Bench();
    b.part('diode', 'e1', { model: '1N4148' });
    const dmm = b.dmm({ mode });
    b.lead(dmm, 'VOHM', forward ? 'a1' : 'a5');
    b.lead(dmm, 'COM', forward ? 'a5' : 'a1');
    return { b, dmm };
  }

  it('reads the forward voltage, about 0.6 V at about 1 mA, and shows OL the other way round', () => {
    const forward = bench(true);
    const s = forward.b.run();
    const d = dmmOf(s, forward.dmm);
    assert.equal(d.state, 'ok');
    assert.ok(d.value! > 0.5 && d.value! < 0.7, `reads ${d.value}`);
    near(d.testCurrent!, 1e-3, 0.4, 'test current');
    assert.equal(d.unit, 'V');
    const reversed = bench(false);
    assert.equal(dmmOf(reversed.b.run(), reversed.dmm).state, 'overload');
  });

  it('shows OL with nothing across it, and refuses a circuit with a source switched on', () => {
    const b = new Bench();
    const dmm = b.dmm({ mode: 'diode' });
    b.lead(dmm, 'VOHM', 'a1');
    b.lead(dmm, 'COM', 'a5');
    assert.equal(dmmOf(b.run(), dmm).state, 'overload');
    const psu = b.psu();
    b.lead(psu, 'POS', 'b1');
    b.lead(psu, 'NEG', 'b5');
    const energised = dmmOf(b.run(), dmm);
    assert.equal(energised.state, 'invalid');
    assert.equal(energised.reason, 'energised');
  });
});

describe('the transistors on the bench', () => {
  it('an NPN biased through 930 kΩ: the collector current is the gain times the base current, with the Early effect', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 10 });
    b.part('resistor', 'a11', { resistance: 930e3, tolerance: 0 });
    b.part('resistor', 'a12', { resistance: 1000, tolerance: 0 });
    b.part('transistor-npn', 'e10', { model: '2N3904' });
    b.lead(psu, 'POS', 'b15');
    b.jumper('c15', 'c16');
    b.lead(psu, 'NEG', 'a10');
    const s = b.run();
    assert.equal(s.verified, true);
    const vc = Object.values(s.netVoltage);
    assert.ok(vc.length > 0);
    // The collector sits at 10 V less the drop in 1 kΩ, which is the collector current.
    const collector = vc.find((v) => v > 5 && v < 9);
    assert.ok(collector !== undefined, `collector voltage not found among ${vc}`);
    const ic = (10 - collector) / 1000;
    const ib = (10 - 0.66) / 930e3;
    near(ic / ib, 300 * (1 + collector / 100), 0.06, 'current gain');
  });

  it('an NMOS on a gate voltage of 3 V in 100 Ω: the drain current of the level-1 equation, with channel-length modulation', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 10 });
    const gate = b.instrument('psu', -400, { power: true, output: true, voltage: 3 });
    b.part('resistor', 'a12', { resistance: 100, tolerance: 0 });
    b.part('mosfet-n', 'e10', { model: '2N7000' });
    b.lead(psu, 'POS', 'b16');
    b.lead(psu, 'NEG', 'a10');
    b.lead(gate, 'POS', 'a11');
    b.lead(gate, 'NEG', 'b10');
    const s = b.run();
    assert.equal(s.verified, true);
    // I = K/2 (Vgs - Vt)^2 (1 + lambda Vds), Vds = 10 - 100 I.
    const id = (0.05 * 0.81 * 1.1) / (1 + 0.05 * 0.81 * 0.01 * 100);
    const drain = Object.values(s.netVoltage).find((v) => Math.abs(v - (10 - 100 * id)) < 0.05);
    assert.ok(
      drain !== undefined,
      `drain voltage ${10 - 100 * id} not found among ${Object.values(s.netVoltage)}`,
    );
  });
});

describe('the scope on a rectifier', () => {
  function rectifier(smoothing = false) {
    const b = new Bench();
    const fg = b.fgen({ shape: 'sine', frequency: 1000, amplitude: 5 });
    const scope = b.scope({ timeDiv: 5e-4 });
    b.part('diode', 'e1', { model: '1N4148' });
    b.part('resistor', 'd5', { resistance: 1000, tolerance: 0 });
    if (smoothing) {
      b.part('capacitor', 'c5', { capacitance: 1e-5 });
      b.jumper('e6', 'e9');
    }
    b.lead(fg, 'OUT', 'a1');
    b.lead(fg, 'GND', 'a9');
    b.lead(scope, 'CH1', 'b5');
    b.lead(scope, 'CH1G', 'b9');
    return { b, scope };
  }

  it('a half-wave rectifier shows the positive half less the diode drop, and nothing on the negative half', () => {
    const { b, scope } = rectifier();
    const s = b.run();
    const d = s.displays[scope] as ScopeDisplay;
    assert.equal(d.state, 'ok');
    assert.equal(d.verified, true);
    const m = d.channels[0].measurements!;
    assert.ok(m.max > 4.0 && m.max < 4.5, `peak ${m.max}`);
    assert.ok(m.min > -0.01 && m.min < 0.01, `lowest ${m.min}`);
    near(m.frequency!, 1000, 2e-3, 'frequency');
    assert.deepEqual(
      codes(s).filter((c) => c.startsWith('SOLVE')),
      [],
    );
  });

  it('with a capacitor across the load the output is held up and ripples', () => {
    const { b, scope } = rectifier(true);
    const d = b.run().displays[scope] as ScopeDisplay;
    assert.equal(d.state, 'ok');
    const late = d.channels[0].samples.slice(600).filter((v): v is number => v !== null);
    assert.ok(Math.min(...late) > 2, `lowest ${Math.min(...late)}`);
  });

  it('a slow rectifier with a capacitor is solved on a finer grid than planned, and then verified', () => {
    // At 1 Hz the planned step is 5 ms, which the diode and the capacitor are estimated to need finer than that.
    const b = new Bench();
    const fg = b.fgen({ shape: 'sine', frequency: 1, amplitude: 5 });
    const scope = b.scope({ timeDiv: 0.5 });
    b.part('diode', 'e1', { model: '1N4148' });
    b.part('resistor', 'd5', { resistance: 1000, tolerance: 0 });
    b.part('capacitor', 'c5', { capacitance: 1e-5 });
    b.jumper('e6', 'e9');
    b.lead(fg, 'OUT', 'a1');
    b.lead(fg, 'GND', 'a9');
    b.lead(scope, 'CH1', 'b5');
    b.lead(scope, 'CH1G', 'b9');
    const d = b.run().displays[scope] as ScopeDisplay;
    assert.equal(d.state, 'ok');
    assert.equal(d.verified, true);
    assert.ok(d.grid!.step < 0.005, `step ${d.grid!.step}`);
    assert.equal(d.grid!.steps * d.grid!.step, d.grid!.duration);
    near(d.grid!.duration, 8, 1e-9, 'duration');
  });
});

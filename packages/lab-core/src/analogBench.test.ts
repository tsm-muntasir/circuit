import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { opamp, regulator } from './analog/index.ts';
import { OPAMP_MODELS } from './opamp.ts';
import { REGULATOR_MODELS } from './regulator.ts';
import { frequencyResponse } from './response.ts';
import type { DmmDisplay } from './simulate.ts';
import { apply, Bench } from './testBench.ts';
import { studyBench } from './waveforms.ts';
import type { Trace, WaveformStudy } from './waveforms.ts';

/**
 * The analog circuits of Phase 7 built on the bench and run, against the closed forms of `analog/`, which do not call the
 * engine (docs/ANALOG_LAB.md section 2): the op-amp's practical limits, the circuits made of it, and the regulators.
 */

const near = (a: number, b: number, relative: number, what: string, absolute = 0): void =>
  assert.ok(
    Math.abs(a - b) <= Math.max(absolute, relative * Math.abs(b)),
    `${what}: ${a} is not ${b} within ${relative}`,
  );
const volts = (b: Bench, dmm: string): number => (b.run().displays[dmm] as DmmDisplay).value!;

/** An LM741 in the breadboard at f1, on a supply of plus and minus `rail` volts, with the common on column 20. */
function amplifier(rail = 9) {
  const b = new Bench();
  const plus = b.psu({ voltage: rail });
  const minus = b.psu({ voltage: rail });
  b.part('ic-dip8', 'f1', { device: 'LM741' });
  // Pin 7 is on the upper half of column 2 and pin 4 on the lower half of column 4; the common is column 20, both halves.
  b.lead(plus, 'POS', 'a2');
  b.lead(plus, 'NEG', 'a20');
  b.lead(minus, 'POS', 'b20');
  b.lead(minus, 'NEG', 'g4');
  b.jumper('c20', 'h20');
  return { b, plus, minus };
}

describe('the op-amp practical limits on the bench (LM741, ±9 V)', () => {
  const model = OPAMP_MODELS['LM741']!;
  const errors = {
    vos: model.inputOffset,
    ibp: model.biasCurrent + model.offsetCurrent / 2,
    ibn: model.biasCurrent - model.offsetCurrent / 2,
  };

  it('the input offset and bias currents with the input at zero: an inverting amplifier of gain -100 puts out the closed form', () => {
    const { b } = amplifier();
    // Ri 10 k from pin 2 to the common, Rf 1 M from pin 6 to pin 2, pin 3 to the common.
    b.part('resistor', 'b3', { resistance: 1e6, tolerance: 0 });
    b.part('resistor', 'i2', { resistance: 1e4, tolerance: 0 });
    b.jumper('c7', 'h2');
    b.jumper('j6', 'j20');
    b.jumper('g3', 'g20');
    const dmm = b.dmm();
    b.lead(dmm, 'VOHM', 'd3');
    b.lead(dmm, 'COM', 'e20');
    const expected = opamp.outputOffset(errors, 1e4, 1e6, 0);
    near(volts(b, dmm), expected, 0.02, 'output offset');
    assert.ok(expected > 0.1, 'the figure is in the tenths of a volt');
  });

  it('a resistor from pin 3 to the common that equals Ri || Rf takes the bias current out of the error', () => {
    const { b } = amplifier();
    b.part('resistor', 'b3', { resistance: 1e6, tolerance: 0 });
    b.part('resistor', 'i2', { resistance: 1e4, tolerance: 0 });
    b.part('resistor', 'i3', { resistance: 9900, tolerance: 0 });
    b.jumper('c7', 'h2');
    b.jumper('j6', 'j20');
    b.jumper('j7', 'i20');
    const dmm = b.dmm();
    b.lead(dmm, 'VOHM', 'd3');
    b.lead(dmm, 'COM', 'e20');
    const expected = opamp.outputOffset(errors, 1e4, 1e6, 9900);
    near(volts(b, dmm), expected, 0.03, 'compensated');
    assert.ok(Math.abs(expected) < 0.1);
  });

  it('the output current is limited to 25 mA: a follower of 5 V into 100 ohm gives 2.5 V', () => {
    const { b } = amplifier();
    const input = b.instrument('psu', -300, { power: true, output: true, voltage: 5 });
    b.jumper('c3', 'h2');
    b.lead(input, 'POS', 'g3');
    b.lead(input, 'NEG', 'g20');
    b.part('resistor', 'a6', { resistance: 100, tolerance: 0 });
    b.jumper('b3', 'b6');
    b.jumper('b10', 'd20');
    b.doc = apply(b.doc, { type: 'setSetting', key: 'damage', value: false });
    const dmm = b.dmm();
    b.lead(dmm, 'VOHM', 'd3');
    b.lead(dmm, 'COM', 'e20');
    near(
      volts(b, dmm),
      opamp.currentLimitedOutput(5, 100, model.outputCurrentLimit),
      0.03,
      'limited output',
    );
  });

  it('the slew rate: a follower of an 8 V step rises at 0.5 V per microsecond, to a tenth', () => {
    const { b } = amplifier();
    const generator = b.fgen({ shape: 'square', frequency: 5000, amplitude: 4, offset: 0 });
    b.jumper('c3', 'h2');
    b.lead(generator, 'OUT', 'g3');
    b.lead(generator, 'GND', 'g20');
    b.part('resistor', 'a6', { resistance: 10000, tolerance: 0 });
    b.jumper('b3', 'b6');
    b.jumper('b10', 'd20');
    const study = studyBench(b.doc);
    assert.equal(study.ok, true, JSON.stringify(study));
    const s = study as Extract<WaveformStudy, { ok: true }>;
    const out = s.traces.find((t: Trace) => t.id === 'R1:across')!;
    const step = s.time[1]! - s.time[0]!;
    // The steepest rise over eight samples, which is inside the ramp and clear of the corners.
    let steepest = 0;
    for (let k = 0; k + 8 < out.values.length; k += 1)
      steepest = Math.max(steepest, (out.values[k + 8]! - out.values[k]!) / (8 * step));
    near(steepest, model.slewRate, 0.1, 'slew rate');
    // The swing of the output is the step: the square wave of ±4 V reaches its levels between edges.
    assert.ok(
      out.metrics.max > 3.8 && out.metrics.min < -3.8,
      `${out.metrics.min}…${out.metrics.max}`,
    );
    assert.ok(opamp.slewTime(8, model.slewRate) < 20e-6);
  });
});

describe('the op-amp amplifiers on the bench: frequency response against the closed forms', () => {
  const a = { a0: model().openLoopGain, gbw: model().gainBandwidth };
  function model() {
    return OPAMP_MODELS['LM741']!;
  }

  /** A non-inverting amplifier of gain 1 + Rf/Rg on a generator, the load a 10 k from the output to the common. */
  function nonInverting(rf: number, rg: number) {
    const { b } = amplifier();
    const generator = b.fgen({ shape: 'sine', frequency: 1000, amplitude: 0.1 });
    b.part('resistor', 'b3', { resistance: rf, tolerance: 0 });
    b.part('resistor', 'i2', { resistance: rg, tolerance: 0 });
    b.jumper('c7', 'h2');
    b.jumper('j6', 'j20');
    b.lead(generator, 'OUT', 'g3');
    b.lead(generator, 'GND', 'g20');
    b.part('resistor', 'a10', { resistance: 10000, tolerance: 0 });
    b.jumper('c3', 'c10');
    b.jumper('b14', 'd20');
    return b;
  }

  it('gain 11: the response follows 1 + Rf/Rg with the single pole, the corner is at GBW / 11 and the gain-bandwidth product is the GBW', () => {
    const b = nonInverting(10000, 1000);
    const r = frequencyResponse(b.doc, { input: 'FG1:supply', output: 'R3:across' });
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;
    for (const p of r.points.filter((q) => q.frequency > 100 && q.frequency < 3e5)) {
      near(
        p.gain,
        opamp.nonInvertingAmplifier(1000, 10000, p.frequency, a).gain,
        0.03,
        `gain at ${p.frequency}`,
      );
    }
    near(r.metrics.highCutoff!, opamp.closedLoopBandwidth(a.gbw, 11), 0.05, 'corner');
    near(r.metrics.gainBandwidth!, a.gbw, 0.06, 'gain-bandwidth product');
    near(r.metrics.reference, 11, 0.02, 'passband gain');
    assert.ok(r.metrics.rolloff! < -17 && r.metrics.rolloff! > -23, `slope ${r.metrics.rolloff}`);
  });

  it('a lower gain gives a wider band: gain 2 reaches 500 kHz and the product is the same', () => {
    const r = frequencyResponse(nonInverting(1000, 1000).doc, {
      input: 'FG1:supply',
      output: 'R3:across',
    });
    assert.equal(r.ok, true);
    if (!r.ok) return;
    near(r.metrics.highCutoff!, opamp.closedLoopBandwidth(a.gbw, 2), 0.06, 'corner');
    near(r.metrics.gainBandwidth!, a.gbw, 0.08, 'gain-bandwidth product');
  });
});

describe('the regulators on the bench', () => {
  /** A 7805 or 7812 in the breadboard at e1 (IN column 1, COM column 2, OUT column 3), fed by a supply, with a load. */
  function fixed(model: string, vin: number, load: number) {
    const b = new Bench();
    b.doc = apply(b.doc, { type: 'setSetting', key: 'damage', value: false });
    const supply = b.psu({ voltage: vin, currentLimit: 3 });
    b.part('regulator', 'e1', { model });
    b.part('resistor', 'a10', { resistance: load, tolerance: 0 });
    b.lead(supply, 'POS', 'a1');
    b.lead(supply, 'NEG', 'a2');
    b.jumper('b2', 'b14');
    b.jumper('c3', 'd10');
    const dmm = b.dmm();
    b.lead(dmm, 'VOHM', 'd3');
    b.lead(dmm, 'COM', 'c2');
    return { b, dmm };
  }
  const m7805 = REGULATOR_MODELS['7805']!;
  const figures: regulator.RegulatorFigures = {
    nominal: m7805.outputVoltage,
    referenceInput: m7805.referenceInput,
    lineSensitivity: m7805.lineSensitivity,
    outputResistance: m7805.outputResistance,
    dropout: m7805.dropout,
    currentLimit: m7805.currentLimit,
    quiescentCurrent: m7805.quiescentCurrent,
  };

  it('the 7805: 5.000 V at 10 V in, line regulation 0.17 mV a volt, load regulation 0.02 ohm', () => {
    const at = (vin: number, load: number) => {
      const { b, dmm } = fixed('7805', vin, load);
      return volts(b, dmm);
    };
    near(at(10, 100), regulator.regulatorIntoLoad(10, 100, figures), 2e-3, 'nominal');
    const line = (at(20, 100) - at(8, 100)) / 12;
    near(line, m7805.lineSensitivity, 0.15, 'line sensitivity', 5e-5);
    const light = at(10, 1000);
    // 300 mA: 1.5 W in the part at 10 V in, which free air allows; at 1 A it would shut down.
    const heavy = at(10, 16.7);
    near(
      light - heavy,
      regulator.regulatorIntoLoad(10, 1000, figures) -
        regulator.regulatorIntoLoad(10, 16.7, figures),
      0.2,
      'load regulation',
      1e-3,
    );
  });

  it('the dropout: with 6 V in the output is 4 V, and the finding says so', () => {
    const { b, dmm } = fixed('7805', 6, 100);
    near(volts(b, dmm), regulator.regulatorIntoLoad(6, 100, figures), 0.03, 'in dropout');
    assert.ok(b.run().findings.some((f) => f.code === 'REGULATOR_DROPOUT'));
  });

  it('the current limit and the thermal shutdown: a 0.5 ohm load asks for 10 A, gets 2.2 A, and the part switches itself off', () => {
    const { b, dmm } = fixed('7805', 10, 0.5);
    const s = b.run();
    const shutdown = s.findings.find((f) => f.code === 'REGULATOR_SHUTDOWN');
    assert.ok(shutdown, JSON.stringify(s.findings.map((f) => f.code)));
    near(
      Number(shutdown!.params['power']),
      regulator.regulatorPower(10, 2.2 * 0.5, 2.2, 5e-3),
      0.1,
      'power',
    );
    near(
      Number(shutdown!.params['temperature']),
      regulator.junctionTemperature(Number(shutdown!.params['power']), 65, 25),
      1e-9,
      'junction temperature',
    );
    // Off, the output has nothing.
    assert.ok(Math.abs((s.displays[dmm] as DmmDisplay).value!) < 0.05);
  });

  it('1 A from 8 V in is 3 W in the part: more than free air allows, so it shuts down, and the finding says so', () => {
    const { b } = fixed('7805', 8, 5);
    const s = b.run();
    const hot = s.findings.find(
      (f) => f.code === 'REGULATOR_HOT' || f.code === 'REGULATOR_SHUTDOWN',
    );
    assert.ok(hot, 'three watts in a TO-220 in free air is more than 150 degrees');
    assert.equal(hot!.code, 'REGULATOR_SHUTDOWN');
  });

  it('the LM317: the output is 1.25 (1 + R2 / R1) + Iadj R2', () => {
    const b = new Bench();
    b.doc = apply(b.doc, { type: 'setSetting', key: 'damage', value: false });
    const supply = b.psu({ voltage: 12 });
    // ADJ column 1, OUT column 2, IN column 3.
    b.part('regulator-adj', 'e1', { model: 'LM317' });
    b.part('resistor', 'a6', { resistance: 240, tolerance: 0 });
    b.part('resistor', 'a8', { resistance: 720, tolerance: 0 });
    b.part('resistor', 'a14', { resistance: 1000, tolerance: 0 });
    b.lead(supply, 'POS', 'a3');
    b.lead(supply, 'NEG', 'a20');
    // R1 (240) from OUT to ADJ, R2 (720) from ADJ to the common, the load (1 k) from OUT to the common.
    b.jumper('b2', 'b6');
    b.jumper('b10', 'b1');
    b.jumper('b8', 'c1');
    b.jumper('b12', 'b20');
    b.jumper('b14', 'c2');
    b.jumper('b18', 'c20');
    const dmm = b.dmm();
    b.lead(dmm, 'VOHM', 'd2');
    b.lead(dmm, 'COM', 'd20');
    const expected = regulator.adjustableOutput(1.25, 240, 720, 50e-6);
    near(volts(b, dmm), expected, 0.01, 'LM317 output');
  });
});

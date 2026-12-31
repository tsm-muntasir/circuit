import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { bjt, diode, opamp } from './analog/index.ts';
import { OPAMP_MODELS } from './opamp.ts';
import { BJT_MODELS, DIODE_MODELS, ledModel } from './semiconductors.ts';
import { frequencyResponse } from './response.ts';
import type { ResponsePoint } from './response.ts';
import type { DmmDisplay } from './simulate.ts';
import { Bench } from './testBench.ts';
import { studyBench } from './waveforms.ts';
import type { Trace, WaveformStudy } from './waveforms.ts';

/**
 * The remaining circuits of the analog laboratory built on the bench and run against closed forms that do not call the engine
 * (docs/ANALOG_LAB.md section 5): the op-amp summing and difference amplifiers, the comparator, the active filters; the clipper, the
 * clamper and the LED; the PNP transistor biased from a divider; the common-collector and common-base stages. The circuits of the
 * ten experiments are tested through their experiments; these are the ones that are not.
 */

const near = (a: number, b: number, relative: number, what: string, absolute = 0): void =>
  assert.ok(
    Math.abs(a - b) <= Math.max(absolute, relative * Math.abs(b)),
    `${what}: ${a} is not ${b} within ${relative} (absolute ${absolute})`,
  );
const reading = (b: Bench, dmm: string): number => (b.run().displays[dmm] as DmmDisplay).value!;
const refOf = (b: Bench, id: string): string => b.doc.parts.find((p) => p.id === id)!.ref;

/** An LM741 in the breadboard at f1, on plus and minus 9 V, the common on column 20, a 10 k load on the output (upper column 3). */
function amplifier() {
  const b = new Bench();
  const plus = b.psu({ voltage: 9 });
  const minus = b.psu({ voltage: 9 });
  b.part('ic-dip8', 'f1', { device: 'LM741' });
  b.lead(plus, 'POS', 'a2');
  b.lead(plus, 'NEG', 'a20');
  b.lead(minus, 'POS', 'b20');
  b.lead(minus, 'NEG', 'g4');
  b.jumper('c20', 'h20');
  const load = b.part('resistor', 'a10', { resistance: 10000, tolerance: 0 });
  b.jumper('c3', 'c10');
  b.jumper('b14', 'd20');
  return { b, load: refOf(b, load) };
}

const resistor = (b: Bench, at: string, ohms: number): string =>
  b.part('resistor', at, { resistance: ohms, tolerance: 0 });
const input = (b: Bench, volts: number, positive: string, negative: string): void => {
  const psu = b.psu({ voltage: volts });
  b.lead(psu, 'POS', positive);
  b.lead(psu, 'NEG', negative);
};
const outputMeter = (b: Bench): string => {
  const dmm = b.dmm();
  b.lead(dmm, 'VOHM', 'd3');
  b.lead(dmm, 'COM', 'e20');
  return dmm;
};

describe('the op-amp circuits on the bench: DC', () => {
  it('summing amplifier: Vo = -Rf (V1 / R1 + V2 / R2), from the closed form', () => {
    const { b } = amplifier();
    resistor(b, 'i2', 10000);
    resistor(b, 'b3', 10000);
    b.jumper('c7', 'h2');
    resistor(b, 'j8', 20000);
    b.jumper('g2', 'g8');
    b.jumper('g3', 'f20');
    input(b, 1, 'j6', 'g20');
    input(b, 0.5, 'i12', 'i20');
    const dmm = outputMeter(b);
    const expected = opamp.summing(10000, [
      { v: 1, r: 10000 },
      { v: 0.5, r: 20000 },
    ]);
    near(reading(b, dmm), expected, 0.01, 'summing', 0.015);
    assert.equal(expected, -1.25);
  });

  it('difference amplifier with four equal resistors: Vo = V2 - V1', () => {
    const { b } = amplifier();
    resistor(b, 'i2', 10000);
    resistor(b, 'b3', 10000);
    b.jumper('c7', 'h2');
    resistor(b, 'i3', 10000);
    resistor(b, 'j10', 10000);
    b.jumper('h3', 'h10');
    b.jumper('i14', 'j20');
    input(b, 0.4, 'j6', 'g20');
    input(b, 1, 'j7', 'i20');
    const dmm = outputMeter(b);
    const expected = opamp.difference(10000, 10000, 10000, 10000, 0.4, 1);
    near(reading(b, dmm), expected, 0.01, 'difference', 0.015);
    assert.ok(Math.abs(expected - 0.6) < 1e-12);
  });

  it('the difference amplifier does not respond to a signal common to both inputs', () => {
    const { b } = amplifier();
    resistor(b, 'i2', 10000);
    resistor(b, 'b3', 10000);
    b.jumper('c7', 'h2');
    resistor(b, 'i3', 10000);
    resistor(b, 'j10', 10000);
    b.jumper('h3', 'h10');
    b.jumper('i14', 'j20');
    input(b, 1, 'j6', 'g20');
    b.jumper('h7', 'h6');
    const dmm = outputMeter(b);
    near(reading(b, dmm), 0, 1, 'common mode', 0.015);
  });

  it('comparator: the output goes to the supply less 1.5 V on the side of the larger input', () => {
    const model = OPAMP_MODELS['LM741']!;
    const [low, high] = opamp.outputSwing(9, -9, model.swingMargin);
    for (const vin of [0.1, -0.1]) {
      const { b } = amplifier();
      b.jumper('h2', 'f20');
      input(b, Math.abs(vin), vin > 0 ? 'g3' : 'g20', vin > 0 ? 'i20' : 'g3');
      const dmm = outputMeter(b);
      // The clamp that sets the swing is a diode, so the level moves a tenth of a volt with the drive: the supply less 1.5 V, to 0.25 V.
      near(reading(b, dmm), opamp.comparator(vin, 0, high, low), 0.01, `vin ${vin}`, 0.25);
    }
  });
});

describe('the op-amp active filters on the bench: frequency response against the closed forms', () => {
  const a = {
    a0: OPAMP_MODELS['LM741']!.openLoopGain,
    gbw: OPAMP_MODELS['LM741']!.gainBandwidth,
  };
  const at = (points: ResponsePoint[], f: number): ResponsePoint =>
    points.reduce((best, p) =>
      Math.abs(Math.log(p.frequency / f)) < Math.abs(Math.log(best.frequency / f)) ? p : best,
    );

  it('first-order inverting low-pass (10 k, 10 k, 10 nF): -(Rf/Ri)/(1 + jf/fc), the corner at 1.59 kHz', () => {
    const { b, load } = amplifier();
    resistor(b, 'i2', 10000);
    resistor(b, 'b3', 10000);
    b.jumper('c7', 'h2');
    b.jumper('g3', 'f20');
    const cap = b.loose('capacitor', { capacitance: 1e-8 });
    b.connect(`${cap}.A`, 'd3');
    b.connect(`${cap}.B`, 'd7');
    const generator = b.fgen({ shape: 'sine', frequency: 1000, amplitude: 0.1 });
    b.lead(generator, 'OUT', 'j6');
    b.lead(generator, 'GND', 'g20');
    const response = frequencyResponse(b.doc, {
      input: 'FG1:supply',
      output: `${load}:across`,
      startHz: 10,
      stopHz: 100000,
      pointsPerDecade: 10,
    });
    assert.ok(response.ok, JSON.stringify(response));
    for (const p of response.points) {
      const expected = opamp.lowPassInverting(10000, 10000, 1e-8, p.frequency, a);
      near(p.gain, expected.gain, 0.03, `gain at ${p.frequency}`, 0.001);
    }
    near(response.metrics.highCutoff!, opamp.lowPassCutoff(10000, 1e-8), 0.06, 'cutoff');
    // A decade above the corner the gain has fallen at 20 dB a decade.
    near(at(response.points, 15900).gain, 0.0995, 0.05, 'a decade above');
  });

  it('Sallen-Key low-pass of unity gain (10 k, 10 k, 20 nF, 10 nF): a second-order response with Q = 0.707', () => {
    const { b, load } = amplifier();
    b.jumper('a3', 'h2');
    const r1 = b.loose('resistor', { resistance: 10000, tolerance: 0 });
    const r2 = b.loose('resistor', { resistance: 10000, tolerance: 0 });
    const c1 = b.loose('capacitor', { capacitance: 2e-8 });
    const c2 = b.loose('capacitor', { capacitance: 1e-8 });
    b.connect(`${r1}.A`, 'j5');
    b.connect(`${r1}.B`, 'j9');
    b.connect(`${c1}.A`, 'i9');
    b.connect(`${c1}.B`, 'd3');
    b.connect(`${r2}.A`, 'h9');
    b.connect(`${r2}.B`, 'h3');
    b.connect(`${c2}.A`, 'g3');
    b.connect(`${c2}.B`, 'g20');
    const generator = b.fgen({ shape: 'sine', frequency: 1000, amplitude: 0.1 });
    b.lead(generator, 'OUT', 'i5');
    b.lead(generator, 'GND', 'f20');
    const response = frequencyResponse(b.doc, {
      input: 'FG1:supply',
      output: `${load}:across`,
      startHz: 50,
      stopHz: 20000,
      pointsPerDecade: 10,
    });
    assert.ok(response.ok, JSON.stringify(response));
    for (const p of response.points) {
      const expected = opamp.sallenKeyLowPass(10000, 10000, 2e-8, 1e-8, p.frequency);
      near(p.gain, expected.gain, 0.03, `gain at ${p.frequency}`, 0.002);
    }
    const fc = opamp.sallenKeyCutoff(10000, 10000, 2e-8, 1e-8);
    near(opamp.sallenKeyQ(10000, 10000, 2e-8, 1e-8), Math.SQRT1_2, 1e-9, 'Q');
    // With Q = 0.707 the response is maximally flat: -3 dB at the natural frequency and nothing above 0 dB.
    near(response.metrics.highCutoff!, fc, 0.06, 'cutoff');
    assert.ok(response.metrics.peakingDb < 0.2, `no peaking: ${response.metrics.peakingDb}`);
  });
});

describe('the diode circuits on the bench: clipper, clamper and LED', () => {
  const junction = (model: string): diode.Junction => {
    const m = DIODE_MODELS[model]!;
    return { is: m.saturationCurrent, n: m.emissionCoefficient, rs: m.seriesResistance };
  };
  const trace = (b: Bench, id: string): Trace => {
    const study = studyBench(b.doc);
    assert.equal(study.ok, true, JSON.stringify(study));
    return (study as Extract<WaveformStudy, { ok: true }>).traces.find((t) => t.id === id)!;
  };

  it('the parallel clipper holds the positive peak at the diode drop and leaves the negative peak alone', () => {
    const b = new Bench();
    const generator = b.fgen({ shape: 'sine', frequency: 1000, amplitude: 3 });
    const series = b.loose('resistor', { resistance: 1000, tolerance: 0 });
    const d = b.loose('diode', { model: '1N4148' });
    const load = b.loose('resistor', { resistance: 1e6, tolerance: 0 });
    b.connect(`${series}.B`, `${load}.A`);
    b.connect(`${d}.A`, `${load}.A`);
    b.connect(`${d}.K`, `${load}.B`);
    b.lead(generator, 'OUT', 'a1');
    b.lead(generator, 'GND', 'a2');
    b.connect(`${series}.A`, 'b1');
    b.connect(`${load}.B`, 'b2');
    const out = trace(b, `${load}:across`);
    const j = junction('1N4148');
    near(Math.max(...out.values), diode.clipperOutput(3, 1000, 0, j), 0.02, 'positive peak');
    near(Math.min(...out.values), -3, 0.01, 'negative peak');
  });

  it('the series-diode clamper puts the waveform on a floor at minus one diode drop: the swing is twice the peak', () => {
    const b = new Bench();
    const generator = b.fgen({ shape: 'sine', frequency: 1000, amplitude: 3 });
    const cap = b.loose('capacitor', { capacitance: 1e-6 });
    const d = b.loose('diode', { model: '1N4148' });
    const load = b.loose('resistor', { resistance: 1e6, tolerance: 0 });
    b.connect(`${cap}.B`, `${load}.A`);
    b.connect(`${d}.K`, `${load}.A`);
    b.connect(`${d}.A`, `${load}.B`);
    b.lead(generator, 'OUT', 'a1');
    b.lead(generator, 'GND', 'a2');
    b.connect(`${cap}.A`, 'b1');
    b.connect(`${load}.B`, 'b2');
    const out = trace(b, `${load}:across`);
    const j = junction('1N4148');
    const floor = Math.min(...out.values);
    // The diode conducts in short pulses of a few microamperes to milliamperes: its drop is between those two.
    assert.ok(
      -floor > diode.forwardVoltage(1e-7, j) && -floor < diode.forwardVoltage(3e-3, j),
      `floor ${floor}`,
    );
    near(Math.max(...out.values) - floor, 6, 0.02, 'swing');
    const mean = out.values.reduce((s, v) => s + v, 0) / out.values.length;
    near(mean, diode.clamperLevel(3, 3e-6, j), 0.1, 'level');
  });

  it('a red LED on 5 V through 330 ohm: the current of the loop of the junction and the resistor', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5 });
    const resistorRef = b.loose('resistor', { resistance: 330, tolerance: 0 });
    const led = b.loose('led', { colour: 'red' });
    b.connect(`${resistorRef}.B`, `${led}.A`);
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a2');
    b.connect(`${resistorRef}.A`, 'b1');
    b.connect(`${led}.K`, 'b2');
    const dmm = b.dmm();
    b.lead(dmm, 'VOHM', 'c1');
    b.connect('DMM1.COM', `${led}.A`);
    const m = ledModel('red');
    const loop = diode.diodeLoop(5, 330, {
      is: m.saturationCurrent,
      n: m.emissionCoefficient,
      rs: m.seriesResistance,
    });
    // The meter reads the voltage across the resistor: current times 330.
    near(reading(b, dmm), loop.current * 330, 0.01, 'resistor voltage');
    assert.ok(loop.current > 0.008 && loop.current < 0.011, `${loop.current}`);
  });
});

describe('transistor circuits on the bench', () => {
  const t = (name: string): bjt.Transistor => {
    const m = BJT_MODELS[name]!;
    return bjt.transistorOf({
      saturationCurrent: m.saturationCurrent,
      betaForward: m.betaForward,
      betaReverse: m.betaReverse,
    });
  };

  it('PNP 2N3906 biased from a divider: the mirror of the NPN, from the closed form with the supply turned over', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 12 });
    const q = b.loose('transistor-pnp', { model: '2N3906' });
    const rTop = b.loose('resistor', { resistance: 10000, tolerance: 0 });
    const rBottom = b.loose('resistor', { resistance: 47000, tolerance: 0 });
    const rEmitter = b.loose('resistor', { resistance: 470, tolerance: 0 });
    const rCollector = b.loose('resistor', { resistance: 2200, tolerance: 0 });
    // Column 1 is the supply, column 2 the common, column 5 the base and column 6 the collector.
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a2');
    b.connect(`${rTop}.A`, 'b1');
    b.connect(`${rEmitter}.A`, 'c1');
    b.connect(`${rTop}.B`, 'a5');
    b.connect(`${rBottom}.A`, 'b5');
    b.connect(`${q}.B`, 'c5');
    b.connect(`${rBottom}.B`, 'b2');
    b.connect(`${rEmitter}.B`, `${q}.E`);
    b.connect(`${rCollector}.A`, 'a6');
    b.connect(`${q}.C`, 'b6');
    b.connect(`${rCollector}.B`, 'c2');
    const base = b.dmm();
    b.lead(base, 'VOHM', 'd5');
    b.lead(base, 'COM', 'd2');
    const collector = b.dmm();
    b.lead(collector, 'VOHM', 'c6');
    b.lead(collector, 'COM', 'e2');
    // Turned over, with the supply and the common exchanged, the PNP is an NPN and the divider's two resistors change places.
    const mirror = bjt.dividerBias(12, 47000, 10000, 2200, 470, t('2N3906'));
    const run = b.run();
    near((run.displays[base] as DmmDisplay).value!, 12 - mirror.vb, 0.01, 'base');
    near((run.displays[collector] as DmmDisplay).value!, 12 - mirror.vc, 0.01, 'collector');
    assert.ok(mirror.ic > 0.002 && mirror.ic < 0.004, `${mirror.ic}`);
  });

  /**
   * The 2N3904 on 12 V with the divider 47 k / 10 k and 470 ohm on the emitter: the gain from the base (common collector, output
   * from the emitter) or from the emitter (common base, output from the collector) to a 10 k load, at 10 kHz, and the closed form.
   */
  function stage(kind: 'cc' | 'cb'): { measured: number; expected: number } {
    const b = new Bench();
    const psu = b.psu({ voltage: 12 });
    const q = b.loose('transistor-npn', { model: '2N3904' });
    const r1 = b.loose('resistor', { resistance: 47000, tolerance: 0 });
    const r2 = b.loose('resistor', { resistance: 10000, tolerance: 0 });
    const rc = b.loose('resistor', { resistance: 2200, tolerance: 0 });
    const re = b.loose('resistor', { resistance: 470, tolerance: 0 });
    const rl = b.loose('resistor', { resistance: 10000, tolerance: 0 });
    const cIn = b.loose('capacitor-electrolytic', { capacitance: 1e-5, voltageRating: 25 });
    const cOut = b.loose('capacitor-electrolytic', { capacitance: 1e-5, voltageRating: 25 });
    const cBase = b.loose('capacitor-electrolytic', { capacitance: 1e-4, voltageRating: 25 });
    const generator = b.fgen({ shape: 'sine', frequency: 10000, amplitude: 0.002 });
    // Column 1 is the supply, column 2 the common, column 4 the generator.
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a2');
    b.lead(generator, 'GND', 'e2');
    b.lead(generator, 'OUT', 'a4');
    b.connect(`${r1}.A`, 'b1');
    b.connect(`${r2}.B`, 'b2');
    b.connect(`${r1}.B`, `${q}.B`);
    b.connect(`${r2}.A`, `${q}.B`);
    b.connect(`${re}.A`, `${q}.E`);
    b.connect(`${re}.B`, 'c2');
    b.connect(`${rl}.B`, 'd2');
    b.connect(`${cIn}.-`, 'b4');
    const common = kind === 'cb' ? 2200 : 0;
    if (kind === 'cc') {
      b.connect(`${q}.C`, 'c1');
      b.connect(`${cIn}.+`, `${q}.B`);
      b.connect(`${cOut}.+`, `${q}.E`);
    } else {
      b.connect(`${rc}.A`, 'c1');
      b.connect(`${rc}.B`, `${q}.C`);
      b.connect(`${cIn}.+`, `${q}.E`);
      b.connect(`${cBase}.+`, `${q}.B`);
      b.connect(`${cBase}.-`, `${rl}.B`);
      b.connect(`${cOut}.+`, `${q}.C`);
    }
    b.connect(`${cOut}.-`, `${rl}.A`);
    const device = t('2N3904');
    const beta = BJT_MODELS['2N3904']!.betaForward;
    const point = bjt.dividerBias(12, 47000, 10000, common, 470, device);
    const s = bjt.smallSignal(point.ic, point.vce, beta, device);
    const response = frequencyResponse(b.doc, {
      input: kind === 'cc' ? `${r2}:across` : `${re}:across`,
      output: `${rl}:across`,
      startHz: 9000,
      stopHz: 11000,
      pointsPerDecade: 40,
    });
    assert.ok(response.ok, JSON.stringify(response));
    const measured = response.points.reduce((best, x) =>
      Math.abs(x.frequency - 10000) < Math.abs(best.frequency - 10000) ? x : best,
    ).gain;
    const expected =
      kind === 'cc'
        ? bjt.commonCollectorGain(s, beta, 470, 10000)
        : bjt.commonBaseGain(s, 2200, 10000);
    return { measured, expected };
  }

  it('common collector: the gain is a little under one, (beta + 1) R / (r_pi + (beta + 1) R)', () => {
    const { measured, expected } = stage('cc');
    near(measured, expected, 0.03, 'emitter follower');
    assert.ok(measured > 0.9 && measured < 1);
  });

  it('common base: the gain is g_m (Rc || RL), the same size as the common emitter and not inverted', () => {
    const { measured, expected } = stage('cb');
    near(measured, expected, 0.05, 'common base');
    assert.ok(measured > 50);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DIODE_MODELS, BJT_MODELS, ZENER_FORWARD } from '../semiconductors.ts';
import * as bjt from './bjt.ts';
import * as diode from './diode.ts';
import * as opamp from './opamp.ts';
import * as regulator from './regulator.ts';

const near = (a: number, b: number, relative: number, what: string, absolute = 0): void =>
  assert.ok(
    Math.abs(a - b) <= Math.max(absolute, relative * Math.abs(b)),
    `${what}: ${a} is not ${b} within ${relative}`,
  );

const j1N4007: diode.Junction = {
  is: DIODE_MODELS['1N4007']!.saturationCurrent,
  n: DIODE_MODELS['1N4007']!.emissionCoefficient,
  rs: DIODE_MODELS['1N4007']!.seriesResistance,
};

describe('the diode closed forms', () => {
  it('the Lambert W function: W(0) = 0, W(1) = 0.5671432904, W(e) = 1, and w e^w = x', () => {
    assert.equal(diode.lambertW(0), 0);
    near(diode.lambertW(1), 0.5671432904097838, 1e-12, 'W(1)');
    near(diode.lambertW(Math.E), 1, 1e-12, 'W(e)');
    for (const x of [1e-9, 0.3, 7, 1e5, 1e50]) {
      const w = diode.lambertW(x);
      near(w * Math.exp(w), x, 1e-10, `W(${x})`);
    }
  });

  it('the bisection and the exact Lambert W solution of a diode and a resistor agree, forward and reverse', () => {
    const ideal = { ...j1N4007, rs: 0 };
    for (const [vs, r] of [
      [5, 1000],
      [1, 100],
      [12, 10],
      [0.3, 1000],
      [-5, 1e6],
    ] as const) {
      const bisected = diode.diodeLoop(vs, r, ideal).current;
      const exact = diode.diodeLoopExact(vs, r, ideal.is, ideal.n);
      // The 1 pS of the junction is in the first and not in the second: a difference of vd * 1e-12 at most.
      near(bisected, exact, 1e-6, `vs ${vs} r ${r}`, 2e-11);
    }
  });

  it('a 1N4007 at 1 mA and at 10 mA: the forward voltages are those of the equation, and n comes back from two points', () => {
    const v1 = diode.forwardVoltage(1e-3, j1N4007);
    const v2 = diode.forwardVoltage(1e-2, j1N4007);
    // n Vt ln(I / Is) by hand, and the series resistance.
    near(v1, 1.45 * 0.025852 * Math.log(1e-3 / 7.69e-8) + 1e-3 * 0.0342, 1e-5, 'V at 1 mA');
    near(diode.idealityFromPoints(v1, 1e-3, v2, 1e-2, 0.0342), 1.45, 1e-4, 'n');
    // The loop at 5 V through 1 k is the forward voltage at the current it carries.
    const p = diode.diodeLoop(5, 1000, j1N4007);
    near(p.terminal, diode.forwardVoltage(p.current, j1N4007), 1e-6, 'loop and characteristic');
    near(p.terminal + p.current * 1000, 5, 1e-9, "Kirchhoff's voltage law");
  });

  it('a reverse biased diode takes about its saturation current, and the junction takes nearly all the voltage', () => {
    const p = diode.diodeLoop(-10, 1e6, j1N4007);
    near(-p.current, 7.69e-8, 1e-2, 'reverse current', 1e-10);
    near(p.terminal, -10 + 7.69e-8 * 1e6, 1e-2, 'reverse voltage');
  });

  it('the Zener regulator: KCL, the output is above the Zener voltage by the slope of the knee, and line and load regulation are small', () => {
    const z: diode.Junction = {
      is: ZENER_FORWARD.saturationCurrent,
      n: ZENER_FORWARD.emissionCoefficient,
      rs: ZENER_FORWARD.seriesResistance,
      vz: 5.1,
    };
    const r = diode.zenerRegulator(12, 330, 1000, z);
    near(r.zener + r.load, (12 - r.output) / 330, 1e-6, 'KCL');
    assert.ok(r.output > 5.1 && r.output < 5.5, `${r.output}`);
    // Zener current from the knee equation: Vz + 1.5 Vt ln(Iz / 5 mA) plus the 1 ohm.
    near(
      r.output,
      5.1 + 1.5 * 0.025852 * Math.log(r.zener / 5e-3) + r.zener * 1,
      2e-3,
      'knee equation',
    );
    const line = diode.lineRegulation((v) => diode.zenerRegulator(v, 330, 1000, z).output, 10, 15);
    assert.ok(line > 0 && line < 0.02, `line ${line} V/V`);
    const load = diode.loadRegulation(
      (rl) => diode.zenerRegulator(12, 330, rl, z).output,
      1e6,
      330,
    );
    assert.ok(load > 0 && load < 0.1, `load ${load} V`);
  });

  it('the clipper and the clamper', () => {
    const vref = 2;
    // Far below the clip level the output is the input; far above it, it is the reference and a diode drop.
    near(diode.clipperOutput(1, 1000, vref, j1N4007), 1, 1e-4, 'below the level');
    const high = diode.clipperOutput(10, 1000, vref, j1N4007);
    near(high, vref + diode.forwardVoltage((10 - high) / 1000, j1N4007), 1e-3, 'above the level');
    near(diode.negativeClipperOutput(-10, 1000, -vref, j1N4007), -high, 1e-9, 'the mirror');
    const level = diode.clamperLevel(5, 1e-3, j1N4007);
    near(level, 5 - diode.forwardVoltage(1e-3, j1N4007), 1e-12, 'clamp level');
  });
});

describe('the transistor closed forms', () => {
  const q = bjt.transistorOf(BJT_MODELS['2N3904']!);

  it('Kirchhoff holds at the bias point of a divider-biased stage, and the textbook estimate is near it', () => {
    const p = bjt.dividerBias(12, 47000, 10000, 2200, 470, q);
    const vth = (12 * 10000) / 57000;
    const rth = (47000 * 10000) / 57000;
    near(vth - p.ib * rth - p.vbe - p.ie * 470, 0, 1, 'base loop', 1e-6);
    near(12 - p.ic * 2200 - p.vce - p.ie * 470, 0, 1, 'collector loop', 1e-6);
    // The textbook estimate: Ve = Vth - 0.65, Ic = Ve / Re.
    // The textbook takes the base current as nothing; it drops 14 microamperes in 8 kilohm, which is a tenth of a volt.
    near(p.ic, (vth - 0.65) / 470, 0.15, 'textbook Ic');
    assert.ok(p.vce > 0.5, 'in the active region');
    near(p.ic / p.ib, 200 * (1 + p.vce / 100), 0.05, 'dc beta, with the Early effect', 0);
  });

  it('the output characteristic rises with the Early effect and falls to saturation at a small vce', () => {
    const ib = 20e-6;
    const a = bjt.collectorCurrent(ib, 2, q);
    const b = bjt.collectorCurrent(ib, 10, q);
    near(b / a, (1 + 10 / 100) / (1 + 2 / 100), 2e-2, 'Early slope');
    near(a, 200 * ib * 1.02, 2e-2, 'ic = beta ib in the active region');
    assert.ok(bjt.collectorCurrent(ib, 0.05, q) < 0.5 * a, 'saturation');
  });

  it('the input characteristic: the base-emitter voltage at a base current is Vt ln(beta Ib / Is)', () => {
    const vbe = bjt.baseEmitterVoltage(50e-6, 5, q);
    near(vbe, 0.025852 * Math.log((200 * 50e-6) / 6.7e-15), 5e-3, 'Vbe');
  });

  it('the small-signal gains: common emitter -gm Rc, common collector just under 1, common base gm Rc', () => {
    const s = bjt.smallSignal(2e-3, 6, 200, q);
    near(s.gm, 2e-3 / 0.025852, 1e-12, 'gm');
    near(
      bjt.commonEmitterGain(s, 2200, Infinity),
      -s.gm * (1 / (1 / 2200 + 1 / s.ro)),
      1e-12,
      'CE',
    );
    const cc = bjt.commonCollectorGain(s, 200, 1000, Infinity);
    assert.ok(cc > 0.95 && cc < 1);
    near(bjt.commonBaseGain(s, 2200, Infinity), s.gm * 2200, 1e-12, 'CB');
    // With an unbypassed emitter resistor the gain is near -Rc / Re.
    near(
      bjt.commonEmitterGainWithEmitter(s, 200, 2200, Infinity, 220),
      -2200 / 220,
      0.1,
      'swamped',
    );
  });
});

describe('the op-amp closed forms', () => {
  const a = { a0: 2e5, gbw: 1e6 };

  it('the closed-loop gain at DC and the bandwidth: GBW over the noise gain', () => {
    near(opamp.invertingGainDc(1000, 10000, a.a0), -10 / (1 + 11 / 2e5), 1e-12, 'inverting');
    near(opamp.nonInvertingGainDc(1000, 10000, a.a0), 11 / (1 + 11 / 2e5), 1e-12, 'non-inverting');
    const dc = opamp.nonInvertingAmplifier(1000, 10000, 1, a).gain;
    const fc = opamp.closedLoopBandwidth(a.gbw, 11);
    near(
      opamp.nonInvertingAmplifier(1000, 10000, fc, a).gain,
      dc / Math.SQRT2,
      2e-3,
      'the -3 dB point',
    );
    near(
      opamp.invertingAmplifier(1000, 10000, fc, a).gain,
      10 / Math.SQRT2,
      2e-3,
      'inverting -3 dB',
    );
    // The follower has a bandwidth of GBW.
    near(opamp.voltageFollower(a.gbw, a).gain, 1 / Math.SQRT2, 2e-3, 'follower');
  });

  it('the DC errors: offset and bias currents with the signal at zero', () => {
    const e = { vos: 1e-3, ibp: 80e-9, ibn: 80e-9 };
    // Inverting, 10 k and 100 k, with the non-inverting input grounded through 0 ohm: (1 + 10) 1 mV + 80 nA 100 k.
    near(opamp.outputOffset(e, 10000, 100000, 0), 11e-3 + 8e-3, 1e-12, 'bias on the feedback');
    // With a compensating resistor equal to the parallel of the two, the bias currents cancel.
    near(
      opamp.outputOffset({ ...e, vos: 0 }, 10000, 100000, 1 / (1 / 10000 + 1 / 100000)),
      0,
      1,
      'compensated',
      1e-9,
    );
  });

  it('integrator, differentiator, summing, difference and the thresholds', () => {
    near(
      opamp.idealIntegrator(10000, 1e-8, 1000, { a0: 1e9, gbw: 1e12 }).gain,
      1 / (2 * Math.PI * 1000 * 1e-4),
      1e-4,
      'integrator gain',
    );
    near(
      opamp.idealIntegrator(10000, 1e-8, 1000, { a0: 1e9, gbw: 1e12 }).phase,
      90,
      1e-3,
      'integrator phase',
      0.01,
    );
    near(
      opamp.integratorTrianglePeakToPeak(2, 1000, 10000, 1e-8),
      2 / (2 * 1000 * 1e-4),
      1e-12,
      'triangle',
    );
    near(
      opamp.differentiator(1e-8, 10000, 0, 1000, { a0: 1e9, gbw: 1e12 }).gain,
      2 * Math.PI * 1000 * 1e-4,
      1e-4,
      'differentiator gain',
    );
    near(
      opamp.summing(10000, [
        { v: 1, r: 10000 },
        { v: 2, r: 20000 },
      ]),
      -2,
      1e-12,
      'summing',
    );
    near(opamp.difference(1000, 10000, 1000, 10000, 1, 1.2), 10 * 0.2, 1e-12, 'difference');
    const [low, high] = opamp.schmittInverting(1000, 10000, 13.5, -13.5);
    near(high, 13.5 / 11, 1e-12, 'upper threshold');
    near(low, -13.5 / 11, 1e-12, 'lower threshold');
    near(opamp.fullPowerBandwidth(0.5e6, 10), 7957.7, 1e-4, 'full power bandwidth');
  });

  it('the active filters: the first-order low-pass has its corner at 1 / (2 pi Rf Cf), the Sallen-Key at f0 with the gain Q there', () => {
    const fc = opamp.lowPassCutoff(10000, 1e-8);
    near(
      opamp.lowPassInverting(1000, 10000, 1e-8, fc, { a0: 1e9, gbw: 1e12 }).gain,
      10 / Math.SQRT2,
      1e-4,
      'corner',
    );
    near(
      opamp.lowPassInverting(1000, 10000, 1e-8, fc, { a0: 1e9, gbw: 1e12 }).phase,
      180 - 45,
      1e-3,
      'phase',
      0.1,
    );
    const f0 = opamp.sallenKeyCutoff(10000, 10000, 1e-8, 1e-8);
    near(f0, 1591.549, 1e-6, 'f0');
    near(opamp.sallenKeyQ(10000, 10000, 1e-8, 1e-8), 0.5, 1e-12, 'Q');
    near(opamp.sallenKeyLowPass(10000, 10000, 1e-8, 1e-8, f0).gain, 0.5, 1e-9, 'gain at f0');
    // The Butterworth response: Q = 0.7071 with C1 = 2 C2 and equal resistors.
    near(opamp.sallenKeyQ(10000, 10000, 2e-8, 1e-8), Math.SQRT1_2, 1e-12, 'Butterworth Q');
  });
});

describe('the regulator closed forms', () => {
  const r7805: regulator.RegulatorFigures = {
    nominal: 5,
    referenceInput: 10,
    lineSensitivity: 1.7e-4,
    outputResistance: 0.02,
    dropout: 2,
    currentLimit: 2.2,
    quiescentCurrent: 5e-3,
  };

  it('line and load regulation, dropout, and the current limit', () => {
    near(regulator.regulatorOutput(10, 0, r7805), 5, 1e-12, 'nominal');
    near(
      regulator.lineRegulation((v) => regulator.regulatorOutput(v, 0, r7805), 8, 18),
      1.7e-4,
      1e-9,
      'line',
    );
    near(regulator.regulatorOutput(10, 1.5, r7805), 5 - 0.03, 1e-12, 'load');
    // In dropout the output follows the input less the dropout.
    near(regulator.regulatorOutput(6, 0, r7805), 4, 1e-12, 'dropout');
    // A short: the output into 1 ohm is limited to 2.2 A, and so 2.2 V at most.
    near(regulator.regulatorIntoLoad(10, 1, r7805), 2.2, 1e-12, 'a short is held at the limit');
    near(regulator.regulatorIntoLoad(10, 10, r7805), (5 * 10) / 10.02, 1e-9, 'into 10 ohm');
  });

  it('the adjustable regulator, the dissipation and the temperature', () => {
    near(regulator.adjustableOutput(1.25, 240, 720, 50e-6), 1.25 * 4 + 50e-6 * 720, 1e-12, 'LM317');
    const p = regulator.regulatorPower(12, 5, 1, 5e-3);
    near(p, 7.06, 1e-12, 'power');
    near(regulator.junctionTemperature(p, 65, 25), 25 + 7.06 * 65, 1e-12, 'temperature');
    near(regulator.maxDissipation(150, 25, 65), 125 / 65, 1e-12, 'limit');
    near(regulator.rippleRejectionDb(1, 1e-4), 80, 1e-12, 'ripple rejection');
  });
});

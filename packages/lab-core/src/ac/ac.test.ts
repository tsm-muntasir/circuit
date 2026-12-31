import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  TAU,
  acPower,
  branchPower,
  capacitiveReactance,
  correctionCapacitance,
  inductiveReactance,
  parallelResonance,
  phaseFromDelay,
  rcCutoff,
  rcHighPass,
  rcLowPass,
  rcParallel,
  rcSeries,
  rlHighPass,
  rlLowPass,
  rlParallel,
  rlSeries,
  rlcParallel,
  rlcAcrossC,
  rlcAcrossR,
  rlcSeries,
  seriesResonance,
  waveAt,
  waveStats,
} from './formulas.ts';
import type { Shape, Wave } from './formulas.ts';
import {
  capacitorFilter,
  pivWithFilter,
  rcFilter,
  rcFilterDc,
  rectifier,
  rippleApproximation,
  sawtoothThroughRc,
  transformerOutput,
} from './rectifier.ts';
import {
  crossingFrequency,
  fundamental,
  lastPeriods,
  peakInverse,
  phaseDifference,
  power,
  ripple,
  stats,
} from './measure.ts';

const near = (actual: number, expected: number, relative: number, what = ''): void => {
  assert.ok(
    Math.abs(actual - expected) <= relative * Math.abs(expected) + 1e-12,
    `${what}: ${actual} is not ${expected} within ${relative}`,
  );
};

/** A signal sampled finely, for the tests of what is measured from a record. */
const sample = (f: number, periods: number, perPeriod: number, v: (t: number) => number) => {
  const n = periods * perPeriod;
  const time = Array.from({ length: n + 1 }, (_, k) => k / (f * perPeriod));
  return { time, values: time.map(v) };
};

describe('waveforms: peak, peak to peak, RMS, mean', () => {
  it('a sine of 2 V peak: 4 V peak to peak, 1.414 V RMS, form factor 1.1107, crest factor 1.4142', () => {
    const s = waveStats({ shape: 'sine', amplitude: 2 });
    near(s.peakToPeak, 4, 1e-12);
    near(s.rms, Math.SQRT2, 1e-12);
    near(s.meanAbs, 4 / Math.PI, 1e-12);
    near(s.formFactor, Math.PI / (2 * Math.SQRT2), 1e-12);
    near(s.formFactor, 1.1107, 1e-4);
    near(s.crestFactor, Math.SQRT2, 1e-12);
    assert.equal(s.mean, 0);
  });

  it('a square wave has its peak for its RMS; a triangle and a sawtooth have the peak over the square root of three', () => {
    near(waveStats({ shape: 'square', amplitude: 3 }).rms, 3, 1e-12);
    near(waveStats({ shape: 'triangle', amplitude: 3 }).rms, 3 / Math.sqrt(3), 1e-12);
    near(waveStats({ shape: 'sawtooth', amplitude: 3 }).rms, 3 / Math.sqrt(3), 1e-12);
    near(waveStats({ shape: 'triangle', amplitude: 3 }).formFactor, 2 / Math.sqrt(3), 1e-12);
    near(waveStats({ shape: 'triangle', amplitude: 3 }).crestFactor, Math.sqrt(3), 1e-12);
  });

  it('a square wave at 25 % duty has a mean of -A/2 and an AC RMS of A sqrt(3)/2; a pulse has mean A D and RMS A sqrt(D)', () => {
    const square = waveStats({ shape: 'square', amplitude: 4, duty: 0.25 });
    near(square.mean, -2, 1e-12);
    near(square.acRms, (4 * Math.sqrt(3)) / 2, 1e-12);
    near(square.rms, 4, 1e-12);
    const pulse = waveStats({ shape: 'pulse', amplitude: 5, duty: 0.2 });
    near(pulse.mean, 1, 1e-12);
    near(pulse.rms, 5 * Math.sqrt(0.2), 1e-12);
    near(pulse.acRms, 5 * Math.sqrt(0.2 * 0.8), 1e-12);
    assert.equal(pulse.min, 0);
    assert.equal(pulse.max, 5);
  });

  it('an offset adds to the mean and to the RMS as the root of the sum of squares', () => {
    const s = waveStats({ shape: 'sine', amplitude: 1, offset: 2 });
    near(s.mean, 2, 1e-12);
    near(s.rms, Math.sqrt(4 + 0.5), 1e-12);
    near(s.acRms, Math.SQRT1_2, 1e-12);
    near(s.max, 3, 1e-12);
    near(s.min, 1, 1e-12);
  });

  it('agrees with the brute-force mean and mean square of the wave for every shape, offset and duty', () => {
    const shapes: Shape[] = ['sine', 'square', 'triangle', 'sawtooth', 'pulse'];
    for (const shape of shapes)
      for (const offset of [0, 0.7, -1.3])
        for (const duty of [0.5, 0.3, 0.8]) {
          const wave: Wave = { shape, amplitude: 1.7, offset, duty };
          const n = 200_000;
          let sum = 0;
          let square = 0;
          let abs = 0;
          for (let i = 0; i < n; i += 1) {
            const v = waveAt(wave, (i + 0.5) / n);
            sum += v;
            square += v * v;
            abs += Math.abs(v);
          }
          const s = waveStats(wave);
          near(s.mean, sum / n, 1e-4, `${shape} mean`);
          near(s.rms, Math.sqrt(square / n), 1e-4, `${shape} rms`);
          near(s.meanAbs, abs / n, 1e-3, `${shape} mean abs`);
        }
  });

  it('frequency, period, angular frequency, and phase from a delay', () => {
    near(TAU * 50, 314.159265, 1e-8);
    // A signal that is a quarter of a period late is 90 degrees behind.
    near(phaseFromDelay(0.25e-3, 1000), -90, 1e-12);
    near(phaseFromDelay(-1e-3 / 8, 1000), 45, 1e-12);
  });
});

describe('reactance and impedance', () => {
  it('10 mH is j62.83 ohm and 100 nF is -j1591.5 ohm at 1 kHz', () => {
    near(inductiveReactance(1000, 0.01), 62.8319, 1e-6);
    near(capacitiveReactance(1000, 1e-7), 1591.549, 1e-6);
  });

  it('series RC, RL: the impedance is the root of the squares and the angle is the arctangent of X over R', () => {
    const rc = rcSeries(1000, 1e-7, 1000);
    near(rc.magnitude, Math.hypot(1000, 1591.549), 1e-6);
    near(rc.phase, -(Math.atan(1.591549) * 180) / Math.PI, 1e-6);
    const rl = rlSeries(1000, 0.1, 1000);
    near(rl.magnitude, Math.hypot(1000, 628.3185), 1e-6);
    near(rl.phase, (Math.atan(0.6283185) * 180) / Math.PI, 1e-6);
  });

  it('parallel RC and RL by Z = R X / sqrt(R^2 + X^2): the current of each branch adds at right angles', () => {
    const rc = rcParallel(1000, 1e-7, 1000);
    near(rc.magnitude, (1000 * 1591.549) / Math.hypot(1000, 1591.549), 1e-6);
    assert.ok(rc.phase < 0);
    const rl = rlParallel(1000, 0.1, 1000);
    near(rl.magnitude, (1000 * 628.3185) / Math.hypot(1000, 628.3185), 1e-6);
    assert.ok(rl.phase > 0);
  });

  it('series RLC: below resonance it is capacitive, above it is inductive, at it the impedance is R', () => {
    const r = 47;
    const l = 0.01;
    const c = 1e-7;
    const f0 = 1 / (TAU * Math.sqrt(l * c));
    near(rlcSeries(r, l, c, f0).magnitude, r, 1e-9);
    assert.ok(Math.abs(rlcSeries(r, l, c, f0).phase) < 1e-9);
    assert.ok(rlcSeries(r, l, c, f0 / 2).phase < -60);
    assert.ok(rlcSeries(r, l, c, f0 * 2).phase > 60);
  });

  it('parallel RLC: at resonance the impedance is R, and it is the largest it gets', () => {
    const r = 2000;
    const l = 0.01;
    const c = 1e-7;
    const f0 = 1 / (TAU * Math.sqrt(l * c));
    near(rlcParallel(r, l, c, f0).magnitude, r, 1e-9);
    assert.ok(rlcParallel(r, l, c, f0 * 0.9).magnitude < r);
    assert.ok(rlcParallel(r, l, c, f0 * 1.1).magnitude < r);
  });

  it('the cut-off of an RC of 1 kohm and 100 nF is 1591.5 Hz, where the gain is 0.7071 and the phase is -45 degrees', () => {
    const fc = rcCutoff(1000, 1e-7);
    near(fc, 1591.549, 1e-6);
    const low = rcLowPass(1000, 1e-7, fc);
    near(low.gain, Math.SQRT1_2, 1e-9);
    near(low.phase, -45, 1e-9);
    const high = rcHighPass(1000, 1e-7, fc);
    near(high.gain, Math.SQRT1_2, 1e-9);
    near(high.phase, 45, 1e-9);
    const rlHigh = rlHighPass(100, 0.01, 100 / (TAU * 0.01));
    near(rlHigh.gain, Math.SQRT1_2, 1e-9);
    near(rlHigh.phase, 45, 1e-9);
    const rlLow = rlLowPass(100, 0.01, 100 / (TAU * 0.01));
    near(rlLow.phase, -45, 1e-9);
  });

  it('the source resistance of the generator is in series with the resistor: 50 ohm more in the divider', () => {
    near(rcLowPass(1000, 1e-7, 1000, 50).gain, 1 / Math.hypot(1050 / 1591.549, 1), 1e-6);
  });
});

describe('resonance', () => {
  it('10 mH and 100 nF resonate at 5.033 kHz; with 97 ohm Q = 3.26 and the bandwidth is f0 / Q', () => {
    const s = seriesResonance(97, 0.01, 1e-7);
    near(s.frequency, 5032.92, 1e-5);
    near(s.q, 316.2278 / 97, 1e-6);
    near(s.bandwidth, s.frequency / s.q, 1e-12);
    // The half-power frequencies differ by the bandwidth, and their geometric mean is f0.
    near(s.upper - s.lower, s.bandwidth, 1e-9);
    near(Math.sqrt(s.upper * s.lower), s.frequency, 1e-9);
  });

  it('at the half-power frequencies of a series RLC the current is 1 / sqrt 2 of its peak', () => {
    const r = 97;
    const l = 0.01;
    const c = 1e-7;
    const s = seriesResonance(r, l, c);
    const peak = 1 / rlcSeries(r, l, c, s.frequency).magnitude;
    near(1 / rlcSeries(r, l, c, s.lower).magnitude, peak * Math.SQRT1_2, 1e-9);
    near(1 / rlcSeries(r, l, c, s.upper).magnitude, peak * Math.SQRT1_2, 1e-9);
  });

  it('the voltage across the capacitor at resonance is Q times the source: the magnification', () => {
    const r = 97;
    const l = 0.01;
    const c = 1e-7;
    const f0 = seriesResonance(r, l, c).frequency;
    const q = seriesResonance(r, l, c).q;
    // The capacitor sees the current times its reactance: (1 / R) X_C.
    near(capacitiveReactance(f0, c) / r, q, 1e-9);
  });

  it('parallel resonance has Q = R sqrt(C / L)', () => {
    near(parallelResonance(2000, 0.01, 1e-7).q, 2000 * Math.sqrt(1e-7 / 0.01), 1e-12);
  });
});

describe('power', () => {
  it('230 V and 2 A at 36.87 degrees: 368 W, 276 var, 460 VA, power factor 0.8', () => {
    const p = acPower(230, 2, (Math.acos(0.8) * 180) / Math.PI);
    near(p.real, 368, 1e-9);
    near(p.reactive, 276, 1e-9);
    near(p.apparent, 460, 1e-12);
    near(p.powerFactor, 0.8, 1e-12);
    near(Math.hypot(p.real, p.reactive), p.apparent, 1e-12);
  });

  it('a resistor and a coil in series: P = I^2 R, and the power factor is R / |Z|', () => {
    const z = rlSeries(100, 0.1, 50);
    const p = branchPower(z, 12);
    const i = 12 / z.magnitude;
    near(p.real, i * i * 100, 1e-9);
    near(p.powerFactor, 100 / z.magnitude, 1e-9);
  });

  it('a capacitor of 41.6 microfarad takes the power factor of 1 kW at 230 V, 50 Hz from 0.7 to 0.95', () => {
    near(correctionCapacitance(1000, 0.7, 0.95, 230, 50), 41.6e-6, 2e-3);
  });
});

describe('rectifiers', () => {
  it('half-wave with an ideal diode: Vdc = Vm/pi, Vrms = Vm/2, ripple factor 1.211, efficiency 40.5 %', () => {
    const r = rectifier('half-wave', 10, 0);
    near(r.dc, 10 / Math.PI, 1e-12);
    near(r.rms, 5, 1e-12);
    near(r.ripple, Math.sqrt(Math.PI ** 2 / 4 - 1), 1e-12);
    near(r.ripple, 1.2114, 1e-4);
    near(r.efficiency, 4 / Math.PI ** 2, 1e-12);
    near(r.efficiency, 0.4053, 1e-3);
    near(r.piv, 10, 1e-12);
    assert.equal(r.pulsesPerCycle, 1);
  });

  it('full-wave with an ideal diode: Vdc = 2Vm/pi, Vrms = Vm/sqrt 2, ripple factor 0.483, efficiency 81.1 %', () => {
    const r = rectifier('full-wave', 10, 0);
    near(r.dc, 20 / Math.PI, 1e-12);
    near(r.rms, 10 / Math.SQRT2, 1e-12);
    near(r.ripple, Math.sqrt(Math.PI ** 2 / 8 - 1), 1e-12);
    near(r.ripple, 0.4834, 1e-3);
    near(r.efficiency, 8 / Math.PI ** 2, 1e-12);
    near(r.piv, 20, 1e-12);
    const bridge = rectifier('bridge', 10, 0);
    near(bridge.dc, r.dc, 1e-12);
    near(bridge.piv, 10, 1e-12);
  });

  it('agrees with the numerical integral of the output wave when the diode drops 0.7 V', () => {
    for (const kind of ['half-wave', 'full-wave', 'bridge'] as const) {
      const vm = 17;
      const vd = 0.7;
      const drop = kind === 'bridge' ? 2 * vd : vd;
      const n = 400_000;
      let sum = 0;
      let square = 0;
      for (let i = 0; i < n; i += 1) {
        const s = vm * Math.sin((TAU * (i + 0.5)) / n);
        const v = kind === 'half-wave' ? Math.max(0, s - drop) : Math.max(0, Math.abs(s) - drop);
        sum += v;
        square += v * v;
      }
      const out = rectifier(kind, vm, vd);
      near(out.dc, sum / n, 1e-4, `${kind} dc`);
      near(out.rms, Math.sqrt(square / n), 1e-4, `${kind} rms`);
      near(out.peak, vm - drop, 1e-12);
    }
  });

  it('a drop of 0.65 V costs the mean of a half-wave rectifier of 16.9 V peak 0.15 V more than the peak gives', () => {
    // (1/2pi) [2 Vm cos(a) - Vd (pi - 2a)] with a = asin(0.65 / 16.9): 5.058 V, a little under Vm / pi less the drop.
    near(rectifier('half-wave', 16.9, 0.65).dc, 5.058, 1e-3);
  });

  it('a capacitor behind a half-wave diode doubles the PIV to 2Vm less the drop, and does not change the bridge', () => {
    near(pivWithFilter('half-wave', 17, 0.7), 33.3, 1e-12);
    near(pivWithFilter('bridge', 17, 0.7), 16.3, 1e-12);
    near(pivWithFilter('full-wave', 17, 0.7), 33.3, 1e-12);
  });

  it('a capacitor filter holds the output near the peak, with a ripple near I / (f C)', () => {
    // 470 uF across 1 kohm from a full-wave rectifier of 100 Hz pulses, peak 15.6 V.
    const f = capacitorFilter(15.6, 1000, 470e-6, 100, 2);
    const rule = rippleApproximation(15.6 / 1000, 100, 470e-6);
    near(rule, 0.3319, 1e-3);
    near(f.ripple, rule, 0.1);
    assert.ok(f.ripple < rule);
    near(f.dc, 15.6 - f.ripple / 2, 1e-12);
    near(f.acRms, f.ripple / (2 * Math.sqrt(3)), 1e-12);
    assert.ok(f.conduction > 0 && f.conduction < 0.25);
  });

  it('agrees with a time-stepped capacitor charged by an ideal diode and discharged through the load', () => {
    for (const [peak, r, c, f] of [
      [15.6, 1000, 470e-6, 100],
      [16.2, 470, 470e-6, 50],
      [8, 220, 1000e-6, 100],
    ] as const) {
      // The capacitor follows the pulse while the pulse is above it, and otherwise decays: nothing but the diode as a switch.
      const dt = 1 / (f * 20000);
      let vc = 0;
      const record: number[] = [];
      const periods = 40;
      const steps = periods * 20000;
      for (let k = 0; k < steps; k += 1) {
        const t = k * dt;
        const pulse = peak * Math.abs(Math.sin(Math.PI * f * t));
        vc = pulse >= vc ? pulse : vc * Math.exp(-dt / (r * c));
        if (k >= steps - 5 * 20000) record.push(vc);
      }
      const ripplePp = Math.max(...record) - Math.min(...record);
      const mean = record.reduce((a, b) => a + b, 0) / record.length;
      const formula = capacitorFilter(peak, r, c, f, 2);
      near(formula.ripple, ripplePp, 0.04, `ripple ${peak} ${r} ${c}`);
      near(formula.dc, mean, 0.01, `dc ${peak} ${r} ${c}`);
    }
  });

  it('an RC section after the capacitor divides the ripple by |Zc // RL| / |R + Zc // RL| and drops I R of the DC', () => {
    const rcf = rcFilter(100, 470e-6, 1000, 100, 15.4);
    // At 100 Hz: Xc = 3.386 ohm, so 1 kohm in parallel with -j3.386 is nearly -j3.386, over 100 - j3.386.
    near(rcf.attenuation, 3.386 / Math.hypot(100, 3.386), 1e-3);
    near(rcFilterDc(15.4, 100, 1000), 15.4 * (1000 / 1100), 1e-12);
    near(rcf.dcDrop, 15.4 * (100 / 1100), 1e-9);
  });

  it('a transformer of 19.2 : 1 on 230 V gives 11.98 V open and drops 3.16 ohm of winding with a load', () => {
    const t = transformerOutput(230, 19.2, 1, 60, 3);
    near(t.open, 11.979, 1e-4);
    near(t.winding, 3 + 60 / 19.2 ** 2, 1e-12);
    const loaded = transformerOutput(230, 19.2, 1, 60, 3, 0.5);
    near(loaded.loaded, t.open - 0.5 * t.winding, 1e-12);
    near(loaded.regulation, (0.5 * t.winding) / loaded.loaded, 1e-12);
    // The coupling takes the same share from the secondary as it does from the flux.
    near(transformerOutput(230, 19.2, 0.995, 60, 3).open, t.open * 0.995, 1e-12);
  });
});

describe('what is measured from a record', () => {
  const f = 50;

  it('the mean, RMS and AC RMS of a sine with an offset, over whole periods', () => {
    const record = sample(f, 6, 400, (t) => 2 + 3 * Math.sin(TAU * f * t));
    const s = stats(record);
    near(s.mean, 2, 1e-4);
    near(s.rms, Math.sqrt(4 + 4.5), 1e-4);
    near(s.acRms, 3 / Math.SQRT2, 1e-4);
    near(s.peakToPeak, 6, 1e-3);
    near(s.max, 5, 1e-3);
    // |2 + 3 sin|: the part below zero (sin < -2/3, from pi + a to 2 pi - a with a = asin(2/3)) counts twice over in the mean of the size.
    const a = Math.asin(2 / 3);
    near(s.meanAbs, 2 + (6 * Math.cos(a) - 2 * (Math.PI - 2 * a)) / Math.PI, 1e-3);
  });

  it('a window of the last whole periods', () => {
    const record = sample(f, 6, 400, (t) => Math.sin(TAU * f * t));
    const w = lastPeriods(record, f, 4);
    near(w.to - w.from, 4 / f, 1e-9);
    assert.equal(w.to, record.time[record.time.length - 1]);
  });

  it('the component at a frequency has the amplitude and the phase of the cosine that makes it', () => {
    const record = sample(f, 8, 500, (t) => 0.4 + 3 * Math.cos(TAU * f * t + (30 * Math.PI) / 180));
    const c = fundamental(record, f);
    near(c.amplitude, 3, 1e-4);
    near(c.phase, 30, 1e-3);
  });

  it('the phase of one sine ahead of another, and the gain between them', () => {
    const a = sample(f, 8, 500, (t) => Math.cos(TAU * f * t));
    const b = sample(f, 8, 500, (t) => 0.5 * Math.cos(TAU * f * t - (57.86 * Math.PI) / 180));
    const d = phaseDifference(a, b, f);
    near(d.phase, -57.86, 1e-3);
    near(d.gain, 0.5, 1e-4);
    const lead = phaseDifference(b, a, f);
    near(lead.phase, 57.86, 1e-3);
  });

  it('the frequency from the crossings of the middle of the range', () => {
    const record = sample(f, 8, 500, (t) => 2 + Math.sin(TAU * f * t));
    near(crossingFrequency(record)!, f, 1e-4);
  });

  it('the ripple factor of a signal with a mean of 10 V and a triangle of 1 V peak to peak', () => {
    const record = sample(f, 8, 4000, (t) => {
      const u = (t * f) % 1;
      return 10 + (u < 0.5 ? u : 1 - u) * 2 - 0.5;
    });
    const r = ripple(record);
    near(r.dc, 10, 1e-4);
    near(r.peakToPeak, 1, 1e-3);
    near(r.acRms, 1 / (2 * Math.sqrt(3)), 1e-3);
    near(r.factor, 1 / (2 * Math.sqrt(3) * 10), 1e-3);
  });

  it('the power of a voltage and a current 60 degrees apart is half the product of the peaks, and the power factor is 0.5', () => {
    const time = sample(f, 8, 800, () => 0).time;
    const v = time.map((t) => 10 * Math.cos(TAU * f * t));
    const i = time.map((t) => 2 * Math.cos(TAU * f * t - (60 * Math.PI) / 180));
    const p = power(time, v, i);
    near(p.real, 0.5 * 10 * 2 * 0.5, 1e-4);
    near(p.apparent, (10 * 2) / 2, 1e-4);
    near(p.powerFactor, 0.5, 1e-3);
    near(p.reactive, (10 * 2 * Math.sin(Math.PI / 3)) / 2, 1e-3);
  });

  it('the peak inverse voltage is the most the voltage goes below zero', () => {
    const record = sample(
      f,
      4,
      400,
      (t) => 5 * Math.sin(TAU * f * t) - 12 * (Math.sin(TAU * f * t) < 0 ? 1 : 0),
    );
    near(peakInverse(record), 17, 1e-3);
  });
});

describe('a series RLC as a divider', () => {
  it('across the capacitor: the gain is Q at resonance and the phase is -90 degrees', () => {
    const r = 47;
    const l = 0.01;
    const c = 1e-7;
    const s = seriesResonance(r, l, c);
    const h = rlcAcrossC(r, l, c, s.frequency);
    near(h.gain, s.q, 1e-9);
    near(h.phase, -90, 1e-9);
    // Far below, the capacitor has the source's voltage; far above, almost none, in antiphase.
    near(rlcAcrossC(r, l, c, s.frequency / 100).gain, 1, 1e-3);
    assert.ok(rlcAcrossC(r, l, c, s.frequency * 10).phase < -170);
  });

  it('across the resistor: unity gain and no phase at resonance without a source resistance, the current in phase with the voltage', () => {
    const h = rlcAcrossR(47, 0.01, 1e-7, seriesResonance(47, 0.01, 1e-7).frequency);
    near(h.gain, 1, 1e-9);
    assert.ok(Math.abs(h.phase) < 1e-9);
  });
});

describe('a saw-tooth through an RC section', () => {
  it('is the integral of the ramp when the time constant is long: V T / (8 tau), times the gain of the divider', () => {
    // 1 MΩ and 10 mF into a 1 MΩ load: tau = 5000 s against a period of 10 ms. The load halves the DC gain.
    const { pp } = sawtoothThroughRc(1, 100, 1e6, 1e-2, 1e6);
    const tau = 5e5 * 1e-2;
    near(pp, (0.5 * 1 * 0.01) / (8 * tau), 1e-3, 'integrator');
  });

  it('follows the input when the time constant is short: g V', () => {
    const { pp } = sawtoothThroughRc(1, 100, 100, 1e-9, 1000);
    near(pp, 1000 / 1100, 2e-3, 'follows');
  });

  it('has an RMS between the one of a triangle and of the ramp it came from', () => {
    const { acRms, pp } = sawtoothThroughRc(1, 100, 100, 1e-4, 1000);
    assert.ok(acRms > (pp / (2 * Math.sqrt(3))) * 0.8 && acRms < pp / 2);
  });
});

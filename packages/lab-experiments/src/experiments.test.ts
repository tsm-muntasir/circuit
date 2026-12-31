import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BenchDocument } from '@eee/lab-core';
import { applySteps, startBench } from './script.ts';
import { EXPERIMENTS, findExperiment } from './registry.ts';

/** What each experiment gives, against closed forms worked out here and not by the engine. */

const NOW = '2026-12-16T00:00:00.000Z';

function finished(slug: string): BenchDocument {
  const experiment = findExperiment(slug)!;
  return applySteps(experiment, startBench(experiment, 'test', NOW), experiment.solution);
}
const value = (doc: BenchDocument, task: string): number =>
  doc.experiment!.records.find((r) => r.task === task)!.value;
const near = (a: number, b: number, relative: number, absolute = 0): void =>
  assert.ok(Math.abs(a - b) <= Math.max(absolute, relative * Math.abs(b)), `${a} is not ${b}`);

describe('the results of the experiments', () => {
  it('has twenty-four, each found by its slug', () => {
    assert.equal(EXPERIMENTS.length, 24);
    for (const e of EXPERIMENTS) assert.equal(findExperiment(e.slug), e);
    assert.equal(findExperiment('nope'), undefined);
  });

  it("Ohm's law: the readings are the ones of 1 kΩ with the meters in, and V / I is the resistance of R1 plus the ammeter's 1 Ω", () => {
    const doc = finished('ohms-law');
    for (const volts of [3, 6, 9]) {
      // 1 kΩ in series with the 1 Ω shunt and the 10 mΩ of the supply, the voltmeter across the 1 kΩ.
      const current = volts / (1000 + 1 + 0.01);
      near(value(doc, `i${volts}`), current, 2e-3);
      near(value(doc, `v${volts}`), current * 1000, 2e-3);
      near(value(doc, `v${volts}`) / value(doc, `i${volts}`), 1000, 5e-3);
    }
  });

  it('colour code: each part is off its marked value, inside its tolerance, and the same on each run', () => {
    const doc = finished('colour-code');
    const marked = [220, 4700, 100000];
    const measured = [1, 2, 3].map((n) => value(doc, `r${n}`));
    measured.forEach((m, i) => {
      assert.ok(Math.abs(m - marked[i]!) / marked[i]! <= 0.055);
    });
    assert.ok(
      measured.some((m, i) => m !== marked[i]),
      'sampled values are not all exactly nominal',
    );
    assert.deepEqual(
      measured,
      [1, 2, 3].map((n) => value(finished('colour-code'), `r${n}`)),
    );
  });

  it('series: the drops are in the ratio of the resistances, and add up to the supply', () => {
    const doc = finished('series-kvl');
    const sum = value(doc, 'v1') + value(doc, 'v2') + value(doc, 'v3');
    near(sum, value(doc, 'vs'), 5e-3);
    near(value(doc, 'v2') / value(doc, 'v1'), 2.2, 5e-3);
    near(value(doc, 'v3') / value(doc, 'v1'), 4.7, 5e-3);
    // 10 V over 1 + 2.2 + 4.7 kΩ and the shunt.
    near(value(doc, 'i'), 10 / (7900 + 1.01), 2e-3);
  });

  it('parallel: the ohmmeter and V / I give the one resistance, below the smallest part', () => {
    const doc = finished('parallel-circuit');
    const exact = 1 / (1 / 330 + 1 / 470 + 1 / 1000);
    near(value(doc, 'req'), exact, 2e-3);
    near(value(doc, 'v') / value(doc, 'i'), exact, 1e-2);
    assert.ok(value(doc, 'req') < 330);
    near(value(doc, 'i'), 5 / (exact + 1.01), 2e-3);
  });

  it('dividers: 5.00 V from the 1 kΩ pair, and 4.76 V from the 1 MΩ pair, because 10 MΩ is across half of it', () => {
    const doc = finished('divider-loading');
    near(value(doc, 'low'), 5, 1e-3);
    const lower = (1e6 * 1e7) / (1e6 + 1e7);
    near(value(doc, 'high'), (10 * lower) / (1e6 + lower), 1e-3);
    assert.ok(value(doc, 'high') < 4.77 && value(doc, 'high') > 4.75);
  });

  it('node: the currents found from the voltages obey the current law', () => {
    const doc = finished('kcl-node');
    const i1 = value(doc, 'v1') / 1000;
    const i2 = value(doc, 'v2') / 2200;
    const i3 = value(doc, 'v3') / 3300;
    near(i1 - (i2 + i3), 0, 1, 1e-3 * i1);
    // 2.2 kΩ with 3.3 kΩ is 1.32 kΩ, and the node is at 10 × 1.32 / 2.32 V.
    near(value(doc, 'v2'), (10 * 1320) / 2320, 2e-3);
    near(value(doc, 'v2'), value(doc, 'v3'), 1e-9);
  });

  it('bridge: zero when the ratios are equal, and (V_L - V_R) when they are not', () => {
    const doc = finished('wheatstone-bridge');
    assert.ok(Math.abs(value(doc, 'balanced')) < 1e-3);
    const left = (5 * 2200) / 3200;
    const right = (5 * 3300) / 4300;
    near(Math.abs(value(doc, 'unbalanced')), Math.abs(left - right), 5e-3);
  });
});

/**
 * The AC experiments, against arithmetic done here with Math and nothing of `acFns` or of the engine: the textbook equation for each
 * reading, written out with the values of the parts.
 */
describe('the results of the AC experiments', () => {
  const deg = (x: number): number => (x * 180) / Math.PI;
  const tau = 2 * Math.PI;

  it('a sine wave of 2 V on the scope: peak, peak to peak and RMS in the ratios of a sine, of a square wave and of a triangle', () => {
    const doc = finished('ac-voltage-measurement');
    // The generator is set to 2 V peak with 50 ohm of its own in front of a 100 kohm scope input and the other loads, so a little under.
    const peak = value(doc, 'peak-sine');
    near(peak, 2, 6e-2);
    near(value(doc, 'vpp-sine'), 2 * peak, 1e-2);
    near(value(doc, 'rms-sine'), peak / Math.SQRT2, 1e-2);
    near(value(doc, 'rms-dmm'), peak / Math.SQRT2, 1e-2);
    near(value(doc, 'rms-square'), peak, 2e-2);
    near(value(doc, 'rms-triangle'), peak / Math.sqrt(3), 2e-2);
    near(value(doc, 'frequency'), 1000, 1e-3);
    near(value(doc, 'period'), 1e-3, 1e-3);
  });

  it('RC low pass, 1 kΩ and 100 nF: gain 1 / sqrt(1 + (f / fc)^2) and phase -atan(f / fc)', () => {
    const doc = finished('rc-circuit');
    const fc = 1 / (tau * 1000 * 1e-7);
    for (const f of [500, 1500, 5000]) {
      near(value(doc, `gain-${f}`), 1 / Math.sqrt(1 + (f / fc) ** 2), 6e-3);
      near(value(doc, `phase-${f}`), -deg(Math.atan(f / fc)), 2e-2, 0.3);
    }
  });

  it('RL high pass, 1 kΩ and 100 mH: gain (f / fc) / sqrt(1 + (f / fc)^2) and phase atan(fc / f)', () => {
    const doc = finished('rl-circuit');
    const fc = 1000 / (tau * 0.1);
    for (const f of [300, 1600, 5000]) {
      near(value(doc, `gain-${f}`), f / fc / Math.sqrt(1 + (f / fc) ** 2), 1e-2);
      near(value(doc, `phase-${f}`), deg(Math.atan(fc / f)), 2e-2, 0.3);
    }
  });

  it('series RLC: the frequency found is 1 / (2π sqrt(LC)), and the gain across C there is about Q = sqrt(L / C) / R', () => {
    const doc = finished('rlc-resonance');
    const f0 = 1 / (tau * Math.sqrt(0.01 * 1e-7));
    near(value(doc, 'f-res'), f0, 5e-3);
    const q = Math.sqrt(0.01 / 1e-7) / 47;
    // The gain across the capacitor at f0 is Q exactly in the series circuit; the 1 MΩ of the probe lowers it a little.
    near(value(doc, 'gain-res'), q, 2e-2);
    // Below resonance the gain across C is near 1 / (1 - (f/f0)^2) and the phase small and negative.
    const low = value(doc, 'gain-2516');
    near(low, 1 / Math.hypot(1 - (2516 / f0) ** 2, 2516 / f0 / q), 1e-2);
    assert.ok(value(doc, 'phase-2516') < 0 && value(doc, 'phase-2516') > -10);
    assert.ok(value(doc, 'phase-10066') < -170);
  });

  // The secondary of the mains transformer: 230 V times the coupling over the turns ratio, with the small drop of a 1 kΩ load.
  const vm = Math.SQRT2 * ((230 * 0.995) / 19.2);

  it('half-wave: the peak is Vm less a diode drop, the DC value about a third of that, the ripple factor above 1, 50 Hz', () => {
    const doc = finished('half-wave-rectifier');
    near(value(doc, 'sec-peak'), vm, 2e-2);
    const peak = value(doc, 'out-peak');
    assert.ok(peak < vm && peak > vm - 0.8, `${peak}`);
    near(value(doc, 'out-dc'), peak / Math.PI, 8e-2);
    near(value(doc, 'out-rms'), peak / 2, 5e-2);
    const ripple = value(doc, 'out-ac') / value(doc, 'out-dc');
    near(ripple, Math.sqrt((value(doc, 'out-rms') / value(doc, 'out-dc')) ** 2 - 1), 5e-2);
    assert.ok(ripple > 1.1 && ripple < 1.3, `${ripple}`);
    near(value(doc, 'out-frequency'), 50, 1e-3);
  });

  it('full-wave and bridge: DC is 2 Vp / π, RMS is Vp / sqrt 2, ripple factor 0.48 less the drop, 100 Hz', () => {
    for (const slug of ['full-wave-rectifier', 'bridge-rectifier']) {
      const doc = finished(slug);
      const peak = value(doc, 'out-peak');
      near(value(doc, 'out-dc'), (2 * peak) / Math.PI, 6e-2);
      near(value(doc, 'out-rms'), peak / Math.SQRT2, 4e-2);
      near(value(doc, 'out-frequency'), 100, 1e-3);
      const ripple = value(doc, 'out-ac') / value(doc, 'out-dc');
      assert.ok(ripple > 0.45 && ripple < 0.58, `${slug}: ${ripple}`);
    }
    const full = finished('full-wave-rectifier');
    // A half of the secondary swings Vm each way, and a diode that is off has the other half and the output peak across it.
    near(Math.abs(value(full, 'sec-min')), vm, 2e-2);
    near(value(full, 'out-peak'), vm - 0.5, 4e-2);
    const bridge = finished('bridge-rectifier');
    near(value(bridge, 'sec-rms') * Math.SQRT2, vm, 2e-2);
    // The bridge has two drops in the path, and a diode that is off has the peak less one drop across it.
    near(value(bridge, 'out-peak'), vm - 1, 2e-2);
    near(value(bridge, 'piv'), vm - 0.5, 2e-2);
    // The two instruments that read the mean of the output agree.
    near(value(bridge, 'out-meter'), value(bridge, 'out-dc'), 2e-2);
  });

  it('capacitor filter: ripple is of the order I / (f C), and falls by the RC section as the divider says', () => {
    const doc = finished('capacitor-filter');
    const dc = value(doc, 'c1-dc');
    const load = 1100;
    const rule = dc / load / (100 * 470e-6);
    const vpp = value(doc, 'c1-vpp');
    // The rule is for a constant current and no conduction time, so it is above what is read, by a fifth at most.
    assert.ok(vpp < rule && vpp > 0.75 * rule, `${vpp} against ${rule}`);
    // The DC value is the peak less half the ripple, less what the windings drop.
    assert.ok(value(doc, 'c1-peak') - vpp / 2 >= dc - 0.2);
    assert.ok(value(doc, 'bare-ac') / value(doc, 'bare-dc') > 0.45);
    assert.ok(value(doc, 'c1-ac') / dc < 0.01);
    // 100 ohm into 100 µF is 10 ms, one period of the ripple: the section acts nearly as an integrator on the saw-tooth, which
    // turns a ramp of height V into a parabola of height V T / (8 R C) = V / 8.
    near(value(doc, 'c2-vpp') / vpp, 1 / 8, 0.15);
    // The DC value drops across the 100 ohm by the current of the 1 kΩ load: dc * 1000 / 1100.
    near(value(doc, 'c2-dc'), (dc * 1000) / 1100, 1e-2);
  });
});

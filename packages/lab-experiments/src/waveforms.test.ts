import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ac, powerOfTraces, relateTraces, studyBench, waveformProbes } from '@eee/lab-core';
import type { BenchDocument, Trace, WaveformStudy } from '@eee/lab-core';
import { findExperiment } from './registry.ts';
import { applySteps, startBench } from './script.ts';

/**
 * The waveform study of the bench, on the finished benches of the AC experiments (docs/AC_LAB.md). What it reports is held to the
 * closed forms of `ac/`, and to laws that no model has to know: the voltages round a loop add up at every sample, the current into
 * a capacitor has no mean, the charge it gives the load is the ripple it shows.
 */
const NOW = '2026-12-16T00:00:00.000Z';

function benchOf(slug: string): BenchDocument {
  const experiment = findExperiment(slug)!;
  return applySteps(experiment, startBench(experiment, 'test', NOW), experiment.solution);
}

type Ok = Extract<WaveformStudy, { ok: true }>;
function studied(slug: string): Ok {
  const study = studyBench(benchOf(slug));
  assert.equal(study.ok, true, `${slug}: ${JSON.stringify(study)}`);
  return study as Ok;
}
const trace = (study: Ok, id: string): Trace => {
  const found = study.traces.find((t) => t.id === id);
  assert.ok(found, `${id} is not a trace: ${study.traces.map((t) => t.id).join(', ')}`);
  return found!;
};
const near = (a: number, b: number, relative: number, what: string, absolute = 0): void =>
  assert.ok(
    Math.abs(a - b) <= Math.max(absolute, relative * Math.abs(b)),
    `${what}: ${a} is not ${b} within ${relative}`,
  );

describe('the waveform study', () => {
  it('lists the probes of a bench before it is solved, and only those with both ends wired', () => {
    const doc = benchOf('half-wave-rectifier');
    const ids = waveformProbes(doc).map((p) => p.id);
    assert.deepEqual(ids, [
      'AC1:supply',
      'AC1:supplyCurrent',
      'T1:primary',
      'T1:secondary',
      'D1:across',
      'D1:through',
      'R1:across',
      'R1:through',
    ]);
    // Nothing is wired at the start: nothing to probe.
    const experiment = findExperiment('half-wave-rectifier')!;
    assert.deepEqual(waveformProbes(startBench(experiment, 't', NOW)), []);
    assert.deepEqual(studyBench(startBench(experiment, 't', NOW)), {
      ok: false,
      reason: 'no-probes',
    });
  });

  it('says there is nothing to show when no source varies', () => {
    const experiment = findExperiment('ohms-law')!;
    const doc = applySteps(experiment, startBench(experiment, 't', NOW), experiment.solution);
    const study = studyBench(doc);
    assert.equal(study.ok, false);
  });

  it('RC: the capacitor’s voltage against the generator’s is the gain and the phase of 1 / (1 + jωRC)', () => {
    const study = studied('rc-circuit');
    const gen = trace(study, 'FG1:supply');
    const cap = trace(study, 'C1:across');
    const { gain, phase } = relateTraces(study, gen, cap);
    const f = study.frequency;
    const omega = 2 * Math.PI * f;
    const expectedGain = 1 / Math.hypot(1, omega * 1000 * 1e-7);
    const expectedPhase = (-Math.atan(omega * 1000 * 1e-7) * 180) / Math.PI;
    // The scope's 1 MΩ across the capacitor is the difference.
    near(gain, expectedGain, 6e-3, 'gain');
    near(phase, expectedPhase, 5e-3, 'phase', 0.3);
    // The current through the capacitor leads its voltage by a quarter of a cycle, and through the resistor it is in step with the source.
    const quarter = relateTraces(study, cap, trace(study, 'C1:through'));
    near(quarter.phase, 90, 1e-2, 'the current leads the voltage by 90°', 1);
    // The real power is all in the resistor: P = I²R, and the capacitor takes none.
    const p = powerOfTraces(study, cap, trace(study, 'C1:through'));
    assert.ok(Math.abs(p.real) < 1e-3 * p.apparent, `${p.real} W in a capacitor`);
    const pr = powerOfTraces(study, trace(study, 'R1:across'), trace(study, 'R1:through'));
    near(pr.real, trace(study, 'R1:through').metrics.rms ** 2 * 1000, 1e-3, 'P = I²R');
    near(pr.powerFactor, 1, 1e-3, 'a resistor has a power factor of one');
  });

  it('half-wave: the output’s DC, RMS and ripple are those of a diode with a drop, and the voltages round the loop add up', () => {
    const study = studied('half-wave-rectifier');
    const out = trace(study, 'R1:across');
    const sec = trace(study, 'T1:secondary');
    const vm = sec.metrics.max;
    const expected = ac.rectifier('half-wave', vm, 0.5);
    near(out.metrics.mean, expected.dc, 3e-2, 'dc');
    near(out.metrics.rms, expected.rms, 3e-2, 'rms');
    near(out.metrics.rippleFactor!, expected.ripple, 4e-2, 'ripple factor');
    near(out.metrics.frequency!, 50, 1e-3, 'frequency');
    // The secondary is the diode and the load in series: Kirchhoff's voltage law, at every sample.
    const d = trace(study, 'D1:across');
    let worst = 0;
    for (let k = 0; k < study.time.length; k += 1)
      worst = Math.max(worst, Math.abs(sec.values[k]! - d.values[k]! - out.values[k]!));
    assert.ok(worst < 5e-3, `the voltages round the loop differ by ${worst} V`);
    // The diode's peak inverse voltage is the peak of the secondary, and the current in the diode is the current in the load.
    near(d.metrics.peakInverse!, vm, 1e-2, 'PIV');
    near(
      trace(study, 'D1:through').metrics.mean,
      trace(study, 'R1:through').metrics.mean,
      1e-3,
      'the current law',
    );
    // Energy: what the mains delivers goes to the load, the diode, and the copper of the two windings, which are 60 Ω and 3 Ω.
    const supplied = powerOfTraces(
      study,
      trace(study, 'AC1:supply'),
      trace(study, 'AC1:supplyCurrent'),
    );
    const load = powerOfTraces(study, out, trace(study, 'R1:through'));
    const diode = powerOfTraces(study, d, trace(study, 'D1:through'));
    const primaryCopper = 60 * trace(study, 'AC1:supplyCurrent').metrics.rms ** 2;
    const secondaryCopper = 3 * trace(study, 'D1:through').metrics.rms ** 2;
    near(
      supplied.real,
      load.real + diode.real + primaryCopper + secondaryCopper,
      2e-2,
      'power in and power out',
    );
  });

  it('bridge: twice the frequency, the bridge output is the load, and two diodes are in the path', () => {
    const study = studied('bridge-rectifier');
    const out = trace(study, 'BR1:output');
    const load = trace(study, 'R1:across');
    near(out.metrics.mean, load.metrics.mean, 1e-6, 'one node');
    near(out.metrics.frequency!, 100, 2e-3, 'ripple frequency');
    const sec = trace(study, 'BR1:input');
    const expected = ac.rectifier('bridge', sec.metrics.max, 0.5);
    near(out.metrics.mean, expected.dc, 3e-2, 'dc');
    near(out.metrics.rippleFactor!, expected.ripple, 6e-2, 'ripple factor');
    // The secondary is a sine wave: the bridge changes what the load sees and not what the winding makes.
    near(sec.metrics.rms, sec.metrics.max / Math.SQRT2, 3e-3, 'a sine wave');
  });

  it('centre tap: the two halves of the secondary are 180° apart and equal', () => {
    const study = studied('full-wave-rectifier');
    const a = trace(study, 'T2:half1');
    const b = trace(study, 'T2:half2');
    const { phase, gain } = relateTraces(study, a, b);
    near(Math.abs(phase), 180, 1e-2, 'phase between the halves', 0.5);
    near(gain, 1, 1e-2, 'amplitude ratio');
    near(
      trace(study, 'T2:secondary').metrics.max,
      2 * a.metrics.max,
      2e-2,
      'the whole secondary is two halves',
    );
    const out = trace(study, 'R1:across');
    near(out.metrics.frequency!, 100, 2e-3, 'ripple frequency');
    // One diode conducts while the other is blocked: each has the output peak and the other half against it.
    const pivs = ['D1:across', 'D2:across'].map((id) => trace(study, id).metrics.peakInverse!);
    for (const piv of pivs) near(piv, 2 * a.metrics.max - 0.5, 3e-2, 'PIV');
  });

  it('capacitor filter: no mean current in the capacitor, and the charge it gives the load is the ripple', () => {
    const study = studied('capacitor-filter');
    const c1 = trace(study, 'C1:across');
    const i1 = trace(study, 'C1:through');
    // Charge balance: over whole periods what goes in comes out.
    near(i1.metrics.mean, 0, 1, 'mean current', 2e-3 * trace(study, 'R2:through').metrics.mean);
    // The charge taken from the capacitor between the pulses: the ripple is that charge over C.
    const time = study.time;
    const values = i1.values;
    let q = 0;
    for (let k = 1; k < time.length; k += 1) {
      const dt = time[k]! - time[k - 1]!;
      const a = Math.min(0, values[k - 1]!);
      const b = Math.min(0, values[k]!);
      q += (-(a + b) / 2) * dt;
    }
    const perCycle = q / (study.periods * 2); // two ripple periods in each cycle of the supply
    near(c1.metrics.peakToPeak, perCycle / 470e-6, 6e-2, 'ripple from the charge');
    // The reservoir is above the load: the ripple factor is small, and the filter's output smaller.
    assert.ok(c1.metrics.rippleFactor! < 0.01);
    const out = trace(study, 'R1:across');
    assert.ok(out.metrics.peakToPeak < c1.metrics.peakToPeak / 5);
    // The diodes carry the charge in a short burst: the current in the capacitor peaks at many times the load's.
    assert.ok(i1.metrics.max > 5 * trace(study, 'R2:through').metrics.mean);
    // The resistor's drop is the load current: Ohm's law on the means.
    near(
      trace(study, 'R2:across').metrics.mean,
      trace(study, 'R2:through').metrics.mean * 100,
      1e-3,
      "Ohm's law",
    );
  });
});

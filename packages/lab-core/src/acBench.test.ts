import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { acPower, rlcParallel, rlSeries, resonantFrequency } from './ac/formulas.ts';
import { fundamental, phaseDifference } from './ac/measure.ts';
import { Bench } from './testBench.ts';
import { powerOfTraces, studyBench } from './waveforms.ts';
import type { Trace, WaveformStudy } from './waveforms.ts';

/**
 * AC circuits built on the bench and run in time, against the textbook (docs/AC_LAB.md): impedance, phase, real, reactive and apparent
 * power, the power factor and parallel resonance. The expected values are the closed forms of `ac/formulas.ts`, which do not call
 * the engine; the traces are the transient solution of the bench, measured over whole periods.
 */

type Ok = Extract<WaveformStudy, { ok: true }>;
const near = (a: number, b: number, relative: number, what: string, absolute = 0): void =>
  assert.ok(
    Math.abs(a - b) <= Math.max(absolute, relative * Math.abs(b)),
    `${what}: ${a} is not ${b} within ${relative}`,
  );

function study(b: Bench): Ok {
  const s = studyBench(b.doc);
  assert.equal(s.ok, true, JSON.stringify(s));
  return s as Ok;
}
const find = (s: Ok, id: string): Trace => {
  const t = s.traces.find((x) => x.id === id);
  assert.ok(t, `${id}: ${s.traces.map((x) => x.id).join(', ')}`);
  return t!;
};

/** A generator of 2 V peak at `f` into R and L in series, between column 1 and column 9. */
function seriesRl(f: number, r: number, l: number): Bench {
  const b = new Bench();
  const fg = b.fgen({ shape: 'sine', frequency: f, amplitude: 2, outputImpedance: '50' });
  b.part('resistor', 'e1', { resistance: r, tolerance: 0 });
  b.part('inductor', 'd5', { inductance: l });
  b.lead(fg, 'OUT', 'a1');
  b.lead(fg, 'GND', 'a9');
  return b;
}

/** R, L and C in parallel between column 1 and column 5 (the capacitor reaches column 4 by a jumper). */
function parallelRlc(f: number, r: number, l: number, c: number): Bench {
  const b = new Bench();
  const fg = b.fgen({ shape: 'sine', frequency: f, amplitude: 2, outputImpedance: '50' });
  b.part('resistor', 'e1', { resistance: r, tolerance: 0 });
  b.part('inductor', 'd1', { inductance: l });
  b.part('capacitor', 'c4', { capacitance: c });
  b.jumper('a1', 'a4');
  b.lead(fg, 'OUT', 'b1');
  b.lead(fg, 'GND', 'a5');
  return b;
}

describe('a series RL circuit on the bench', () => {
  const R = 100;
  const L = 0.01;
  for (const f of [300, 1000, 5000]) {
    it(`${f} Hz: the current, the angle of the voltage ahead of it and the power are those of Z = R + jωL`, () => {
      const s = study(seriesRl(f, R, L));
      const v = find(s, 'FG1:supply');
      const i = find(s, 'R1:through');
      const z = rlSeries(R, L, f);
      // The generator gives 2 V peak open-circuit with 50 ohm of its own: the network sees what is left of it.
      const vrms = v.metrics.fundamental.amplitude / Math.SQRT2;
      near(i.metrics.rms, vrms / z.magnitude, 5e-3, 'I = V / |Z|');
      // The current lags the voltage by the angle of Z: phase of the current ahead of the voltage is minus that.
      const { phase } = phaseDifference(
        { time: s.time, values: v.values },
        { time: s.time, values: i.values },
        f,
        s.from,
        s.to,
      );
      near(phase, -z.phase, 5e-3, 'phase', 0.2);
      const p = powerOfTraces(s, v, i);
      const expected = acPower(vrms, vrms / z.magnitude, z.phase);
      near(p.real, expected.real, 1e-2, 'real power');
      near(p.reactive, expected.reactive, 2e-2, 'reactive power');
      near(p.apparent, expected.apparent, 5e-3, 'apparent power');
      near(p.powerFactor, expected.powerFactor, 5e-3, 'power factor');
      // All the real power is in the resistor: P = I²R.
      near(p.real, i.metrics.rms ** 2 * R, 1e-2, 'P = I²R');
    });
  }
});

describe('a parallel RLC circuit on the bench', () => {
  const R = 1000;
  const L = 0.01;
  const C = 1e-7;
  const f0 = resonantFrequency(L, C);

  /** The total current: the three branches, which all have their first lead on the supply side. */
  const amplitude = (s: Ok, t: Trace): number =>
    fundamental({ time: s.time, values: t.values }, s.frequency, s.from, s.to).amplitude;

  const total = (s: Ok): Trace => {
    const [r, l, c] = ['R1:through', 'L1:through', 'C1:through'].map((id) => find(s, id));
    return { ...r!, values: r!.values.map((x, k) => x + l!.values[k]! + c!.values[k]!) };
  };

  for (const f of [f0 / 2, f0, 2 * f0]) {
    it(`${f.toFixed(0)} Hz: the total current and its phase are those of 1/Z = 1/R + 1/jωL + jωC`, () => {
      const s = study(parallelRlc(f, R, L, C));
      const v = find(s, 'R1:across');
      const i = total(s);
      const z = rlcParallel(R, L, C, f);
      const vrms = v.metrics.fundamental.amplitude / Math.SQRT2;
      near(amplitude(s, i) / Math.SQRT2, vrms / z.magnitude, 1e-2, '|I|');
      const { phase } = phaseDifference(
        { time: s.time, values: v.values },
        { time: s.time, values: i.values },
        f,
        s.from,
        s.to,
      );
      near(phase, -z.phase, 2e-2, 'phase', 0.5);
      const p = powerOfTraces(s, v, i);
      const expected = acPower(vrms, vrms / z.magnitude, z.phase);
      near(p.real, expected.real, 1e-2, 'real power');
      near(p.powerFactor, expected.powerFactor, 1e-2, 'power factor', 5e-3);
    });
  }

  it('at the resonant frequency the current is least, in phase with the voltage, and all in the resistor', () => {
    const at = (f: number) => {
      const s = study(parallelRlc(f, R, L, C));
      return { s, v: find(s, 'R1:across'), i: total(s) };
    };
    const below = at(f0 * 0.8);
    const on = at(f0);
    const above = at(f0 * 1.25);
    const ratio = (x: { s: Ok; v: Trace; i: Trace }): number =>
      amplitude(x.s, x.i) / amplitude(x.s, x.v);
    assert.ok(ratio(on) < ratio(below) && ratio(on) < ratio(above), 'the current is least at f0');
    // At f0 the admittance is 1/R: the lines of L and C cancel.
    near(ratio(on), 1 / R, 1.5e-2, 'admittance at resonance');
    const p = powerOfTraces(on.s, on.v, on.i);
    assert.ok(p.powerFactor > 0.999, `${p.powerFactor}`);
    // Below it the circuit is inductive, above it capacitive: the current lags, then leads, the voltage.
    const lag = phaseDifference(
      { time: below.s.time, values: below.v.values },
      { time: below.s.time, values: below.i.values },
      f0 * 0.8,
      below.s.from,
      below.s.to,
    ).phase;
    const lead = phaseDifference(
      { time: above.s.time, values: above.v.values },
      { time: above.s.time, values: above.i.values },
      f0 * 1.25,
      above.s.from,
      above.s.to,
    ).phase;
    assert.ok(lag < -10 && lead > 10, `lag ${lag}, lead ${lead}`);
  });
});

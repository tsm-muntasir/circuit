import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { solveAC } from '@eee/circuit-engine';
import type { BenchDocument } from '@eee/lab-core';
import { contextOf } from './checks.ts';
import { evaluateProgress, expectedValue } from './progress.ts';
import { referenceOf } from './reference.ts';
import { EXPERIMENTS } from './registry.ts';
import { applySteps, startBench } from './script.ts';
import type { Check, Experiment, SolutionStep } from './types.ts';

/**
 * The two ways of getting an AC expected value, set against each other (docs/AC_LAB.md). The expected values of these experiments
 * are closed forms in `acFns.ts`, which call no solver. Here the circuit that is drawn in the experiment is solved by the engine's
 * phasor analysis, and the gain and the phase it gives are compared with those closed forms. The two share no code: one is
 * a complex linear solve of the netlist, the other is the textbook equation.
 */
const NOW = '2026-12-16T00:00:00.000Z';

const frequencyOf = (checks: readonly Check[] | undefined): number | undefined => {
  const at = checks?.find((c) => c.kind === 'setting' && c.key === 'frequency');
  return at?.kind === 'setting' ? (at.within[0] + at.within[1]) / 2 : undefined;
};

describe('the closed forms of the AC experiments against the engine’s phasor solve of their circuits', () => {
  for (const slug of ['rc-circuit', 'rl-circuit', 'rlc-resonance']) {
    const experiment = EXPERIMENTS.find((e) => e.slug === slug)!;
    const reference = referenceOf(experiment);
    const transfers = experiment.tasks.filter((t) => t.measure.kind === 'transfer');

    it(`${slug} has gains and phases to compare`, () => {
      assert.ok(transfers.length >= 4, `${slug}: ${transfers.length}`);
    });

    for (const task of transfers) {
      const m = task.measure;
      if (m.kind !== 'transfer') continue;
      it(`${slug}: ${task.id} is what the engine solves`, () => {
        // The gain at resonance is read at the frequency that is found in the experiment: its expected value, which is f0.
        const found = experiment.tasks.find((t) => t.id === 'f-res');
        const f =
          frequencyOf(task.requires) ??
          (found !== undefined ? expectedValue(experiment, found) : undefined);
        assert.ok(f !== undefined, `${task.id} sets no frequency`);
        const circuit = {
          ...reference.circuit,
          elements: reference.circuit.elements.map((e) =>
            e.type === 'ac_voltage' ? { ...e, params: { ...e.params, frequency: f } } : e,
          ),
        };
        const solved = solveAC(circuit, { frequencyHz: f });
        assert.equal(solved.status, 'ok');
        if (solved.status !== 'ok') return;
        assert.equal(solved.verification.verified, true);
        const at = (name: string) => {
          const node = reference.node.get(name);
          assert.ok(node !== undefined, `${name} is not in the circuit`);
          return solved.nodeVoltages[node!] ?? { re: 0, im: 0 };
        };
        const ground = at(m.ground);
        const input = { re: at(m.input).re - ground.re, im: at(m.input).im - ground.im };
        const output = { re: at(m.output).re - ground.re, im: at(m.output).im - ground.im };
        const gain = Math.hypot(output.re, output.im) / Math.hypot(input.re, input.im);
        const phase =
          ((Math.atan2(output.im, output.re) - Math.atan2(input.im, input.re)) * 180) / Math.PI;
        const expected = expectedValue(experiment, task);
        if (m.quantity === 'gain') {
          assert.ok(
            Math.abs(gain - expected) <= 1e-6 * Math.max(1, expected),
            `${task.id}: the engine says ${gain}, the closed form ${expected}`,
          );
        } else {
          const difference = ((((phase - expected + 180) % 360) + 360) % 360) - 180;
          assert.ok(
            Math.abs(difference) <= 1e-4,
            `${task.id}: the engine says ${phase}°, the closed form ${expected}°`,
          );
        }
      });
    }
  }
});

describe('a rectifier built wrongly', () => {
  const find = (slug: string): Experiment => EXPERIMENTS.find((e) => e.slug === slug)!;
  const build = (experiment: Experiment, steps: readonly SolutionStep[]): BenchDocument =>
    applySteps(experiment, startBench(experiment, 't', NOW), steps);
  const outOfTolerance = (experiment: Experiment, doc: BenchDocument): string[] =>
    evaluateProgress(experiment, contextOf(doc))
      .tasks.filter((t) => t.record !== undefined && t.outcome?.within === false)
      .map((t) => t.task.id);

  it('a half-wave rectifier with its diode bypassed by a lead is named, and has no DC value to read', () => {
    const half = find('half-wave-rectifier');
    const wrong: SolutionStep[] = [
      ...half.solution.map((s) => (s.do === 'seat' && s.ref === 'D1' ? { ...s, at: 'e20' } : s)),
    ];
    // The lead from the secondary straight to the load, where the diode was, comes before the readings.
    const at = wrong.findIndex((s) => s.do === 'set' && s.ref === 'AC1');
    wrong.splice(at, 0, { do: 'lead', from: 'c1', to: 'c5' });
    const doc = build(half, wrong);
    const progress = evaluateProgress(half, contextOf(doc));
    assert.ok(progress.findings.some((f) => f.code === 'MISSING_CONNECTION'));
    const off = outOfTolerance(half, doc);
    assert.ok(off.includes('out-dc'), `out of tolerance: ${off.join(', ')}`);
    assert.ok(off.includes('out-rms'));
  });

  it('a full-wave rectifier with one diode missing has half the pulses: the frequency and the DC value say so', () => {
    const full = find('full-wave-rectifier');
    const wrong = full.solution.filter(
      (s) => !(s.do === 'lead' && (s.from === 'T2.S2' || s.from === 'D2.K')),
    );
    const doc = build(full, wrong);
    const progress = evaluateProgress(full, contextOf(doc));
    assert.ok(progress.findings.some((f) => f.code === 'MISSING_CONNECTION'));
    const off = outOfTolerance(full, doc);
    assert.ok(off.includes('out-frequency'), `out of tolerance: ${off.join(', ')}`);
    assert.ok(off.includes('out-dc'));
  });

  it('a bridge with the secondary on one AC pin only has no output at all', () => {
    const bridge = find('bridge-rectifier');
    const wrong = bridge.solution.map((s) =>
      s.do === 'lead' && s.from === 'T1.S2' ? { ...s, to: 'c1' } : s,
    );
    const doc = build(bridge, wrong);
    const progress = evaluateProgress(bridge, contextOf(doc));
    assert.ok(progress.findings.some((f) => f.code === 'MISSING_CONNECTION'));
    assert.ok(outOfTolerance(bridge, doc).includes('out-dc'));
  });

  it('a filter capacitor of the wrong size gives a ripple that is not the one that is expected', () => {
    const filter = find('capacitor-filter');
    const small = filter.start.map((s) =>
      s.do === 'part' && s.ref === 'C1' ? { ...s, set: { ...s.set, capacitance: 4.7e-5 } } : s,
    );
    const doc = applySteps(
      { ...filter, start: small },
      startBench({ ...filter, start: small }, 't', NOW),
      filter.solution,
    );
    const off = outOfTolerance(filter, doc);
    assert.ok(off.includes('c1-vpp'), `out of tolerance: ${off.join(', ')}`);
  });

  it('a mains supply that is left off gives readings that cannot be taken', () => {
    const half = find('half-wave-rectifier');
    const wrong = half.solution.filter(
      (s) => !(s.do === 'set' && s.ref === 'AC1' && s.key === 'output'),
    );
    assert.throws(() => build(half, wrong), /cannot be read|no-reading/);
  });
});

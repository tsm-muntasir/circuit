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
  it('has fourteen, each found by its slug', () => {
    assert.equal(EXPERIMENTS.length, 14);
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

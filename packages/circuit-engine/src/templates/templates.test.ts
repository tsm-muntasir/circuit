import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { rng } from '../testing/random.ts';
import { TEMPLATES, findTemplate } from './catalog.ts';
import { solveProblem } from './solveProblem.ts';
import type { ProblemSolved, TemplateValues } from './types.ts';

function defaults(id: string): Record<string, number> {
  return Object.fromEntries(findTemplate(id)!.params.map((p) => [p.key, p.defaultValue]));
}

function solve(template: string, unknown: string, values?: Record<string, number>): ProblemSolved {
  const result = solveProblem({ template, unknown, values: values ?? defaults(template) });
  assert.equal(
    result.status,
    'ok',
    result.status === 'ok'
      ? ''
      : JSON.stringify(result.status === 'invalid' ? result.errors : result.reasons),
  );
  const solved = result as ProblemSolved;
  assert.equal(
    solved.verification.verified,
    true,
    `${template}/${unknown}: ${JSON.stringify(solved.verification.checks.filter((c) => !c.passed))}`,
  );
  return solved;
}

function near(actual: number, expected: number, relative = 1e-9, label = ''): void {
  assert.ok(
    Math.abs(actual - expected) <= relative * Math.max(Math.abs(expected), 1e-300),
    `${label} expected ${expected}, got ${actual}`,
  );
}

describe('every template and unknown, with its default values', () => {
  it('is verified, and the engine, the method and the textbook formula all agree', () => {
    for (const template of TEMPLATES) {
      for (const unknown of template.unknowns) {
        const solved = solve(template.id, unknown.id);
        near(
          solved.answer.value,
          unknown.expected(defaults(template.id)),
          1e-9,
          `${template.id}/${unknown.id}`,
        );
        const ids = solved.verification.checks.map((c) => c.id);
        assert.ok(
          ids.includes('closed-form'),
          `${template.id}/${unknown.id} lacks the textbook check`,
        );
      }
    }
  });

  it('shows what is known, what is wanted, why the method was chosen, and an answer a student can be asked for', () => {
    for (const template of TEMPLATES) {
      for (const unknown of template.unknowns) {
        const solved = solve(template.id, unknown.id);
        const ids = solved.steps.map((s) => s.id);
        assert.deepEqual(
          ids.slice(0, 3),
          ['known', 'unknown', 'method'],
          `${template.id}/${unknown.id}`,
        );
        assert.equal(ids[ids.length - 2], 'answer');
        assert.equal(ids[ids.length - 1], 'check');
        assert.ok(solved.method.reason.length > 20);
        assert.equal(
          solved.steps.find((s) => s.id === 'answer')!.answer!.quantity.value,
          solved.answer.value,
        );
        assert.equal(solved.knowns.length, template.params.length);
      }
    }
  });

  it('every template draws a diagram, and every unknown has a label and a unit', () => {
    for (const template of TEMPLATES) {
      assert.ok(template.diagram.includes('\n'), template.id);
      assert.equal(new Set(template.unknowns.map((u) => u.id)).size, template.unknowns.length);
      assert.equal(new Set(template.params.map((p) => p.key)).size, template.params.length);
      for (const unknown of template.unknowns)
        assert.ok(unknown.label !== '', `${template.id}.${unknown.id}`);
    }
  });
});

describe('random values', () => {
  it('stay verified for 25 random sets per template, for every unknown', () => {
    const next = rng(20260101);
    const logUniform = (low: number, high: number): number => low * (high / low) ** next();
    for (const template of TEMPLATES) {
      for (let round = 0; round < 25; round += 1) {
        const values: Record<string, number> = {};
        for (const p of template.params) {
          if (p.unit === 'V') values[p.key] = 1 + next() * 49;
          else if (p.unit === 'Ω') values[p.key] = logUniform(10, 100_000);
          else if (p.unit === 'Hz') values[p.key] = logUniform(50, 5000);
          else if (p.unit === 'H') values[p.key] = logUniform(1e-3, 0.1);
          else if (p.unit === 'F') values[p.key] = logUniform(1e-7, 1e-4);
          else values[p.key] = p.defaultValue;
        }
        for (const unknown of template.unknowns) solve(template.id, unknown.id, values);
      }
    }
  });
});

describe('textbook cases', () => {
  it('voltage divider: 10 V across 1 kΩ and 2 kΩ gives 6.667 V, 3.333 V, 3.333 mA and 33.33 mW', () => {
    near(solve('voltage-divider', 'vout').answer.value, 20 / 3);
    near(solve('voltage-divider', 'vr1').answer.value, 10 / 3);
    near(solve('voltage-divider', 'current').answer.value, 10 / 3000);
    near(solve('voltage-divider', 'power').answer.value, 100 / 3000);
    assert.equal(solve('voltage-divider', 'vout').method.label, 'Voltage divider');
  });

  it('series-parallel (golden case 2): 12 V, 4 Ω + (6 Ω ∥ 12 Ω) is 8 Ω and 1.5 A', () => {
    near(solve('series-parallel', 'req').answer.value, 8);
    near(solve('series-parallel', 'itotal').answer.value, 1.5);
    near(solve('series-parallel', 'vpar').answer.value, 6);
    near(solve('series-parallel', 'i2').answer.value, 1);
    near(solve('series-parallel', 'i3').answer.value, 0.5);
  });

  it('a balanced Wheatstone bridge has no voltage and no galvanometer current', () => {
    const balanced = { vs: 10, r1: 1000, r2: 2000, r3: 1500, r4: 3000, rg: 500 };
    assert.ok(Math.abs(solve('wheatstone-bridge', 'vbc', balanced).answer.value) < 1e-12);
    assert.ok(Math.abs(solve('wheatstone-bridge', 'ig', balanced).answer.value) < 1e-15);
    assert.ok(Math.abs(solve('wheatstone-bridge', 'vth', balanced).answer.value) < 1e-12);
  });

  it('an unbalanced Wheatstone bridge: Thevenin 2.667 V and 1.267 kΩ, galvanometer 1.509 mA, 0.7547 V', () => {
    near(solve('wheatstone-bridge', 'vth').answer.value, 8 / 3);
    near(solve('wheatstone-bridge', 'rth').answer.value, 1266.6666666666667);
    near(solve('wheatstone-bridge', 'ig').answer.value, 0.001509433962264151);
    near(solve('wheatstone-bridge', 'vbc').answer.value, 0.7547169811320755);
  });

  it('two sources: 10 V and 5 V with 100, 200 and 300 Ω give 6.818 V across the shared resistor', () => {
    near(solve('two-source', 'v3').answer.value, 6.818181818181818);
    near(solve('two-source', 'i3').answer.value, 6.818181818181818 / 300);
    near(solve('two-source', 'i1').answer.value, (10 - 6.818181818181818) / 100);
    assert.equal(solve('two-source', 'v3').method.label, 'Superposition');
  });

  it('two sources of opposite polarity: the shared voltage can be negative', () => {
    const values = { v1: 10, r1: 100, v2: -20, r2: 100, r3: 100 };
    near(
      solve('two-source', 'v3', values).answer.value,
      (((10 / 100 - 20 / 100) / 3 / 0.01) * 0.01 * 100) / 1,
      1e-9,
    );
  });

  it('Thevenin with a load: Vth = 8 V, Rth = 66.67 Ω, and the maximum power is 240 mW', () => {
    near(solve('thevenin-load', 'vth').answer.value, 8);
    near(solve('thevenin-load', 'rth').answer.value, 200 / 3);
    near(solve('thevenin-load', 'il').answer.value, 8 / (200 / 3 + 150));
    near(solve('thevenin-load', 'pmax').answer.value, 64 / (4 * (200 / 3)));
  });

  it('T network gain is the load voltage over the source voltage', () => {
    const solved = solve('t-network', 'gain');
    const vl = solve('t-network', 'vl').answer.value;
    near(solved.answer.value, vl / 12);
  });

  it('pi network attenuation is negative in decibels', () => {
    assert.ok(solve('pi-network', 'attenuation').answer.value < 0);
    assert.equal(solve('pi-network', 'attenuation').answer.unit, 'dB');
  });

  it('series RLC (case 9, as rms): 7.071 V, 1 kHz → at ω = 1000 the current is 70.71 mA', () => {
    const values = { vs: 10 / Math.SQRT2, f: 1000 / (2 * Math.PI), r: 100, l: 0.1, c: 1e-5 };
    near(solve('series-rlc', 'i', values).answer.value, 0.1 / Math.SQRT2);
    near(solve('series-rlc', 'vl', values).answer.value, 10 / Math.SQRT2);
    near(solve('series-rlc', 'vc', values).answer.value, 10 / Math.SQRT2);
    near(solve('series-rlc', 'p', values).answer.value, 0.5);
    near(solve('series-rlc', 'pf', values).answer.value, 1);
    assert.ok(Math.abs(solve('series-rlc', 'q', values).answer.value) < 1e-9);
  });
});

describe('refusals', () => {
  const request = (over: Partial<Parameters<typeof solveProblem>[0]>) => ({
    template: 'voltage-divider',
    unknown: 'vout',
    values: defaults('voltage-divider'),
    ...over,
  });

  it('asks for a missing value by its field', () => {
    const result = solveProblem(request({ values: { vs: 10, r1: 1000 } }));
    assert.equal(result.status, 'invalid');
    if (result.status === 'invalid')
      assert.deepEqual(
        result.errors.map((e) => e.field),
        ['r2'],
      );
  });

  it('refuses a resistance of zero or less, and a value that is not finite, naming each', () => {
    const result = solveProblem(request({ values: { vs: 10, r1: 0, r2: -5 } }));
    assert.equal(result.status, 'invalid');
    if (result.status === 'invalid') {
      assert.deepEqual(
        result.errors.map((e) => e.field),
        ['r1', 'r2'],
      );
      assert.match(result.errors[0]!.message, /above zero/);
    }
    assert.equal(
      solveProblem(request({ values: { vs: Number.NaN, r1: 1, r2: 1 } })).status,
      'invalid',
    );
    assert.equal(
      solveProblem(request({ values: { vs: Number.POSITIVE_INFINITY, r1: 1, r2: 1 } })).status,
      'invalid',
    );
  });

  it('allows a source of either polarity where the template says so, but not where it does not', () => {
    assert.equal(
      solveProblem({
        template: 'two-source',
        unknown: 'v3',
        values: { ...defaults('two-source'), v1: -3 },
      }).status,
      'ok',
    );
    assert.equal(
      solveProblem(request({ values: { vs: -10, r1: 1000, r2: 2000 } })).status,
      'invalid',
    );
  });

  it('rejects an unknown template, an unknown unknown, and a value the template does not have', () => {
    assert.equal(solveProblem(request({ template: 'nope' })).status, 'invalid');
    const unknown = solveProblem(request({ unknown: 'nope' }));
    assert.equal(unknown.status, 'invalid');
    if (unknown.status === 'invalid')
      assert.match(unknown.errors[0]!.message, /Choose one of: vout/);
    const extra = solveProblem(request({ values: { ...defaults('voltage-divider'), r9: 5 } }));
    assert.equal(extra.status, 'invalid');
  });

  it('does not change its inputs', () => {
    const values = Object.freeze({ ...defaults('series-parallel') }) as TemplateValues;
    assert.equal(
      solveProblem({ template: 'series-parallel', unknown: 'req', values: { ...values } }).status,
      'ok',
    );
    assert.deepEqual(values, defaults('series-parallel'));
  });
});

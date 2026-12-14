import {
  compile,
  createRcStepDocument,
  createSeriesParallelDocument,
  createSeriesRlcDocument,
  createVoltageDividerDocument,
  createEmptyDocument,
} from '@eee/circuit-engine';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { jsonReplacer } from '../src/utils/json';
import { buildTestApp } from './helpers';

const divider = createVoltageDividerDocument().doc;
const app = buildTestApp();
const post = (path: string, body: unknown) =>
  request(app)
    .post(`/api/v1/analysis/${path}`)
    .send(body as object);

describe('POST /analysis/validate', () => {
  it('reports a clean circuit', async () => {
    const res = await post('validate', { document: divider });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ compiled: true, nodes: 3, elements: 3 });
    expect(res.body.diagnostics).toEqual([]);
  });

  it('reports a missing ground as a diagnostic, not an HTTP error', async () => {
    const noGround = {
      ...divider,
      components: Object.fromEntries(
        Object.entries(divider.components).filter(([, c]) => c.type !== 'ground'),
      ),
      wires: {},
    };
    const res = await post('validate', { document: noGround });
    expect(res.status).toBe(200);
    expect(res.body.compiled).toBe(false);
    expect(res.body.diagnostics.map((d: { code: string }) => d.code)).toContain('E_NO_GROUND');
  });

  it('rejects a body that is not a circuit document with a field-level 422', async () => {
    const res = await post('validate', { document: { schemaVersion: 99 } });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(res.body.errors.length).toBeGreaterThan(0);
  });
});

describe('POST /analysis/dc', () => {
  it('solves the divider and returns a verified result', async () => {
    const res = await post('dc', { document: divider });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.nodeVoltages.n2).toBeCloseTo(20 / 3, 9);
    expect(res.body.verification.verified).toBe(true);
    expect(res.body.engineVersion).toBeTruthy();
  });

  it('answers 200 with diagnostics when the circuit cannot be solved', async () => {
    const res = await post('dc', { document: createEmptyDocument('empty', 'Empty') });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('failed');
    expect(res.body.diagnostics[0].code).toBe('E_NO_GROUND');
    expect(res.body.nodeVoltages).toBeUndefined();
  });

  it('refuses a circuit larger than the limit with E_LIMIT_EXCEEDED', async () => {
    const small = buildTestApp({ config: { ANALYSIS_MAX_NODES: 1 } });
    const res = await request(small).post('/api/v1/analysis/dc').send({ document: divider });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('failed');
    expect(res.body.diagnostics[0].code).toBe('E_LIMIT_EXCEEDED');
  });
});

const rlc = createSeriesRlcDocument().doc;
const rcStep = createRcStepDocument().doc;

describe('POST /analysis/ac', () => {
  it('solves golden case 9: 0.1 A peak in phase, with equal and opposite reactive voltages', async () => {
    const res = await post('ac', { document: rlc, options: {} });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.omega).toBeCloseTo(1000, 9);
    expect(res.body.elements.R1.current.re).toBeCloseTo(0.1, 12);
    expect(res.body.elements.R1.current.im).toBeCloseTo(0, 12);
    expect(res.body.elements.L1.voltage.im).toBeCloseTo(10, 9);
    expect(res.body.elements.C1.voltage.im).toBeCloseTo(-10, 9);
    expect(res.body.verification.verified).toBe(true);
  });

  it('refuses a frequency that differs from the source, as a normal 200 with a diagnostic', async () => {
    const res = await post('ac', { document: rlc, options: { frequencyHz: 60 } });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('failed');
    expect(res.body.diagnostics[0].code).toBe('E_MIXED_FREQUENCY');
  });

  it('rejects a bad frequency with a 422 that names the field', async () => {
    const res = await post('ac', { document: rlc, options: { frequencyHz: -5 } });
    expect(res.status).toBe(422);
    expect(res.body.errors[0].path).toBe('options.frequencyHz');
  });

  it('answers with diagnostics when the circuit has no AC source', async () => {
    const res = await post('ac', { document: divider, options: {} });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('failed');
    expect(res.body.diagnostics[0].code).toBe('E_INVALID_VALUE');
  });
});

describe('POST /analysis/ac-sweep', () => {
  const capacitorNode = compile(rlc).circuit!.elements.find((e) => e.id === 'C1')!.nodes['A']!;

  it('finds the resonance of the series RLC circuit: the current peaks at 1/(2 pi sqrt(LC)), at 1/R amperes per volt', async () => {
    const res = await post('ac-sweep', {
      document: rlc,
      options: {
        input: 'V1',
        output: { kind: 'current', elementId: 'R1' },
        startHz: 10,
        stopHz: 1000,
        points: 40,
        spacing: 'log',
      },
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.transferUnit).toBe('A/V');
    expect(res.body.points).toHaveLength(40);
    expect(res.body.peak.frequencyHz).toBeCloseTo(1000 / (2 * Math.PI), 4);
    expect(res.body.peak.magnitude).toBeCloseTo(0.01, 9);
    expect(res.body.verification.verified).toBe(true);
    expect(res.body.cutoffs).toHaveLength(2);
  });

  it('accepts a node voltage as the output', async () => {
    const res = await post('ac-sweep', {
      document: rlc,
      options: {
        input: 'V1',
        output: { kind: 'voltage', positive: capacitorNode },
        startHz: 10,
        stopHz: 1000,
        points: 5,
        spacing: 'linear',
      },
    });
    expect(res.body.status).toBe('ok');
    expect(res.body.transferUnit).toBe('V/V');
  });

  it('rejects too many points and a missing input with a 422', async () => {
    const options = {
      input: 'V1',
      output: { kind: 'current', elementId: 'R1' },
      startHz: 10,
      stopHz: 1000,
      points: 40,
      spacing: 'log',
    };
    expect(
      (await post('ac-sweep', { document: rlc, options: { ...options, points: 9999 } })).status,
    ).toBe(422);
    const withoutInput = { ...options, input: undefined };
    expect((await post('ac-sweep', { document: rlc, options: withoutInput })).status).toBe(422);
  });

  it('answers a sweep over a source that is not in the circuit with a diagnostic', async () => {
    const res = await post('ac-sweep', {
      document: rlc,
      options: {
        input: 'V9',
        output: { kind: 'current', elementId: 'R1' },
        startHz: 10,
        stopHz: 1000,
        points: 3,
        spacing: 'log',
      },
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('failed');
    expect(res.body.diagnostics[0].code).toBe('E_INVALID_VALUE');
  });
});

describe('POST /analysis/transient', () => {
  it('solves golden case 11: the capacitor reaches 3.1606 V after 1 ms, verified', async () => {
    const res = await post('transient', {
      document: rcStep,
      options: { stopTime: 1e-3, timeStep: 1e-5, initial: 'zero' },
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    const v = res.body.elementVoltages.C1 as number[];
    expect(v[0]).toBe(0);
    expect(v[v.length - 1]).toBeCloseTo(3.1606, 3);
    expect(res.body.time).toHaveLength(v.length);
    expect(res.body.verification.verified).toBe(true);
  });

  it('limits the output size on request', async () => {
    const res = await post('transient', {
      document: rcStep,
      options: { stopTime: 1e-3, timeStep: 1e-6, initial: 'zero', maxOutputPoints: 50 },
    });
    expect(res.body.status).toBe('ok');
    expect(res.body.time.length).toBeLessThanOrEqual(51);
  });

  it('refuses more steps than the server allows, as a diagnostic', async () => {
    const res = await post('transient', {
      document: rcStep,
      options: { stopTime: 1, timeStep: 1e-6, initial: 'zero' },
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('failed');
    expect(res.body.diagnostics[0].code).toBe('E_LIMIT_EXCEEDED');
  });

  it('rejects an unknown initial mode with a 422', async () => {
    const res = await post('transient', {
      document: rcStep,
      options: { stopTime: 1e-3, timeStep: 1e-5, initial: 'hot' },
    });
    expect(res.status).toBe(422);
    expect(res.body.errors[0].path).toBe('options.initial');
  });
});

describe('POST /analysis/solve', () => {
  const solve = (body: unknown) =>
    request(app)
      .post('/api/v1/analysis/solve')
      .send(body as object);

  it('solves a template for an unknown: the series-parallel network of golden case 2', async () => {
    const res = await solve({
      template: 'series-parallel',
      unknown: 'itotal',
      values: { vs: 12, r1: 4, r2: 6, r3: 12 },
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.answer.value).toBeCloseTo(1.5, 12);
    expect(res.body.answer.unit).toBe('A');
    expect(res.body.method.label).toMatch(/resistance/i);
    expect(res.body.verification.verified).toBe(true);
    expect(res.body.steps.length).toBeGreaterThan(3);
  });

  it('names the field of a missing or impossible value in a 422', async () => {
    const missing = await solve({
      template: 'voltage-divider',
      unknown: 'vout',
      values: { vs: 10, r1: 1000 },
    });
    expect(missing.status).toBe(422);
    expect(missing.body.errors[0].path).toBe('values.r2');
    const negative = await solve({
      template: 'voltage-divider',
      unknown: 'vout',
      values: { vs: 10, r1: -1, r2: 5 },
    });
    expect(negative.status).toBe(422);
    expect(negative.body.errors[0].path).toBe('values.r1');
  });

  it('rejects an unknown template or quantity with a 422', async () => {
    const template = await solve({ template: 'nope', unknown: 'x', values: {} });
    expect(template.status).toBe(422);
    expect(template.body.errors[0].path).toBe('template');
    const unknown = await solve({
      template: 'voltage-divider',
      unknown: 'x',
      values: { vs: 1, r1: 1, r2: 1 },
    });
    expect(unknown.body.errors[0].path).toBe('unknown');
  });

  it('rejects a body of the wrong shape', async () => {
    expect((await solve({ template: 'voltage-divider' })).status).toBe(422);
    expect((await solve({ template: 'a', unknown: 'b', values: { vs: 'ten' } })).status).toBe(422);
  });
});

describe('POST /analysis/theorems/:theorem', () => {
  it("Thevenin of the divider's lower resistor: Vth = 10 V, Rth = 1 kΩ", async () => {
    const res = await post('theorems/thevenin', {
      document: divider,
      options: { positive: 'n2', negative: '0', loadElementId: 'R2' },
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.answer.Vth.value).toBeCloseTo(10, 9);
    expect(res.body.answer.Rth.value).toBeCloseTo(1000, 6);
    expect(res.body.verification.verified).toBe(true);
    expect(res.body.steps.length).toBeGreaterThan(3);
  });

  it('superposition on the series-parallel network', async () => {
    const res = await post('theorems/superposition', {
      document: createSeriesParallelDocument().doc,
      options: { target: { kind: 'current', elementId: 'R2' } },
    });
    expect(res.body.status).toBe('ok');
    expect(res.body.answer.total.value).toBeCloseTo(1, 9);
  });

  it('returns a not-applicable result, with reasons and no numbers, as a normal 200', async () => {
    const res = await post('theorems/thevenin', {
      document: divider,
      options: { positive: 'zz', negative: '0' },
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('not_applicable');
    expect(res.body.reasons[0]).toMatch(/zz/);
    expect(res.body.answer).toBeUndefined();
  });

  it('rejects missing options with a 422 that names the field', async () => {
    const res = await post('theorems/thevenin', { document: divider, options: { positive: 'n2' } });
    expect(res.status).toBe(422);
    expect(res.body.errors.map((e: { path: string }) => e.path).join(' ')).toContain('options');
  });

  it('rejects an unknown theorem name', async () => {
    const res = await post('theorems/magic', { document: divider, options: {} });
    expect(res.status).toBe(422);
  });
});

describe('POST /analysis/methods/:method', () => {
  it('nodal analysis', async () => {
    const res = await post('methods/nodal', { document: divider });
    expect(res.body.status).toBe('ok');
    expect(res.body.nodeVoltages.n2).toBeCloseTo(20 / 3, 9);
    expect(res.body.equations.length).toBeGreaterThan(0);
  });

  it('equivalent resistance needs its terminals', async () => {
    const ok = await post('methods/equivalent-resistance', {
      document: createSeriesParallelDocument().doc,
      options: { positive: 'n1', negative: 'n2' },
    });
    expect(ok.body.status).toBe('ok');
    expect(
      (await post('methods/equivalent-resistance', { document: divider, options: {} })).status,
    ).toBe(422);
  });
});

describe('POST /analysis/fundamentals/:topic', () => {
  it("Ohm's law needs no circuit", async () => {
    const res = await post('fundamentals/ohm', { options: { voltage: 12, current: 2 } });
    expect(res.body.status).toBe('ok');
    expect(res.body.answer.resistance.value).toBe(6);
  });

  it('KCL needs a circuit, and says so when none is given', async () => {
    const without = await post('fundamentals/kcl', { options: { node: 'n2' } });
    expect(without.body.status).toBe('failed');
    const withDoc = await post('fundamentals/kcl', { document: divider, options: { node: 'n2' } });
    expect(withDoc.body.status).toBe('ok');
    expect(withDoc.body.verification.verified).toBe(true);
  });
});

describe('analysis limits and JSON', () => {
  it('rate limits analysis separately from the rest of the API', async () => {
    const limited = buildTestApp({ config: { ANALYSIS_RATE_LIMIT_MAX: 2 } });
    const send = () => request(limited).post('/api/v1/analysis/dc').send({ document: divider });
    await send();
    await send();
    const res = await send();
    expect(res.status).toBe(429);
    expect(res.body.code).toBe('RATE_LIMITED');
    expect((await request(limited).get('/api/v1/health')).status).toBe(200);
  });

  it('sends infinite numbers as strings instead of turning them into null', async () => {
    expect(JSON.stringify({ a: Infinity, b: -Infinity, c: NaN, d: 5 }, jsonReplacer)).toBe(
      '{"a":"Infinity","b":"-Infinity","c":"NaN","d":5}',
    );
    const tiny = express();
    tiny.set('json replacer', jsonReplacer);
    tiny.get('/', (_req, res) => {
      res.json({ resistance: Number.POSITIVE_INFINITY });
    });
    expect((await request(tiny).get('/')).body).toEqual({ resistance: 'Infinity' });
  });
});

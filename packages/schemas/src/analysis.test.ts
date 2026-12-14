import { describe, expect, it } from 'vitest';
import {
  acOptionsSchema,
  acSweepOptionsSchema,
  fundamentalRequestSchema,
  methodRequestSchema,
  problemRequestSchema,
  theoremRequestSchema,
  transientOptionsSchema,
} from './analysis';

describe('theoremRequestSchema', () => {
  it('accepts a Thevenin request with and without a load', () => {
    expect(
      theoremRequestSchema.safeParse({ theorem: 'thevenin', positive: 'n2', negative: '0' })
        .success,
    ).toBe(true);
    expect(
      theoremRequestSchema.safeParse({
        theorem: 'thevenin',
        positive: 'n2',
        negative: '0',
        loadElementId: 'RL',
      }).success,
    ).toBe(true);
  });

  it('accepts every theorem with its own fields', () => {
    const requests = [
      { theorem: 'norton', positive: 'a', negative: '0' },
      { theorem: 'max-power', positive: 'a', negative: '0' },
      { theorem: 'superposition' },
      { theorem: 'superposition', target: { kind: 'node', node: 'n1' } },
      { theorem: 'superposition', target: { kind: 'current', elementId: 'R1' } },
      { theorem: 'source-transformation', sourceId: 'V1' },
      { theorem: 'millman', positive: 'x', negative: '0' },
      { theorem: 'reciprocity', sourceId: 'V1', ammeterId: 'AM' },
      { theorem: 'compensation', resistorId: 'R2', newResistance: 5 },
      { theorem: 'substitution', elementId: 'R2', as: 'voltage' },
    ];
    for (const request of requests)
      expect(theoremRequestSchema.safeParse(request).success, JSON.stringify(request)).toBe(true);
  });

  it('rejects a missing field, a wrong type and an unknown theorem', () => {
    expect(theoremRequestSchema.safeParse({ theorem: 'thevenin', positive: 'a' }).success).toBe(
      false,
    );
    expect(
      theoremRequestSchema.safeParse({
        theorem: 'compensation',
        resistorId: 'R1',
        newResistance: 'big',
      }).success,
    ).toBe(false);
    expect(theoremRequestSchema.safeParse({ theorem: 'magic' }).success).toBe(false);
    expect(
      theoremRequestSchema.safeParse({
        theorem: 'compensation',
        resistorId: 'R1',
        newResistance: Number.POSITIVE_INFINITY,
      }).success,
    ).toBe(false);
  });
});

describe('methodRequestSchema', () => {
  it('accepts the four methods and the equivalent resistance with terminals', () => {
    for (const method of ['nodal', 'mesh', 'loop', 'branch'])
      expect(methodRequestSchema.safeParse({ method }).success).toBe(true);
    expect(
      methodRequestSchema.safeParse({
        method: 'equivalent-resistance',
        positive: 'a',
        negative: '0',
      }).success,
    ).toBe(true);
    expect(methodRequestSchema.safeParse({ method: 'equivalent-resistance' }).success).toBe(false);
  });
});

describe('fundamentalRequestSchema', () => {
  it('accepts each topic', () => {
    const requests = [
      { topic: 'ohm', voltage: 12, current: 2 },
      { topic: 'voltage-divider', voltage: 10, resistances: [1000, 2000], target: 1 },
      { topic: 'current-divider', current: 3, resistances: [6, 12], target: 0 },
      { topic: 'kcl', node: 'n1' },
      { topic: 'kvl', loop: ['a', 'b', '0', 'a'] },
      { topic: 'power' },
      { topic: 'energy', power: 100, seconds: 60 },
      { topic: 'energy', stored: true },
    ];
    for (const request of requests)
      expect(fundamentalRequestSchema.safeParse(request).success, JSON.stringify(request)).toBe(
        true,
      );
  });

  it('rejects a divider with one resistor and a loop that is too short', () => {
    expect(
      fundamentalRequestSchema.safeParse({
        topic: 'voltage-divider',
        voltage: 1,
        resistances: [1],
        target: 0,
      }).success,
    ).toBe(false);
    expect(fundamentalRequestSchema.safeParse({ topic: 'kvl', loop: ['a', 'b'] }).success).toBe(
      false,
    );
  });
});

describe('acOptionsSchema', () => {
  it('accepts no frequency or a positive one, and rejects zero, negative and non-numbers', () => {
    expect(acOptionsSchema.safeParse({}).success).toBe(true);
    expect(acOptionsSchema.safeParse({ frequencyHz: 60 }).success).toBe(true);
    expect(acOptionsSchema.safeParse({ frequencyHz: 0 }).success).toBe(false);
    expect(acOptionsSchema.safeParse({ frequencyHz: -5 }).success).toBe(false);
    expect(acOptionsSchema.safeParse({ frequencyHz: '60' }).success).toBe(false);
  });
});

describe('acSweepOptionsSchema', () => {
  const valid = {
    input: 'V1',
    output: { kind: 'voltage', positive: 'n2' },
    startHz: 1,
    stopHz: 1e5,
    points: 100,
    spacing: 'log',
  };

  it('accepts a voltage or a current output', () => {
    expect(acSweepOptionsSchema.safeParse(valid).success).toBe(true);
    expect(
      acSweepOptionsSchema.safeParse({ ...valid, output: { kind: 'current', elementId: 'R1' } })
        .success,
    ).toBe(true);
    expect(
      acSweepOptionsSchema.safeParse({
        ...valid,
        output: { kind: 'voltage', positive: 'n2', negative: 'n1' },
      }).success,
    ).toBe(true);
  });

  it('rejects a missing field, a bad spacing, too many points and a non-positive frequency', () => {
    expect(acSweepOptionsSchema.safeParse({ ...valid, input: undefined }).success).toBe(false);
    expect(acSweepOptionsSchema.safeParse({ ...valid, spacing: 'octave' }).success).toBe(false);
    expect(acSweepOptionsSchema.safeParse({ ...valid, points: 5000 }).success).toBe(false);
    expect(acSweepOptionsSchema.safeParse({ ...valid, points: 2.5 }).success).toBe(false);
    expect(acSweepOptionsSchema.safeParse({ ...valid, startHz: 0 }).success).toBe(false);
    expect(acSweepOptionsSchema.safeParse({ ...valid, output: { kind: 'power' } }).success).toBe(
      false,
    );
  });
});

describe('transientOptionsSchema', () => {
  const valid = { stopTime: 1e-3, timeStep: 1e-5, initial: 'zero' };

  it('accepts the three initial conditions and an optional output size', () => {
    for (const initial of ['dc', 'zero', 'specified']) {
      expect(transientOptionsSchema.safeParse({ ...valid, initial }).success).toBe(true);
    }
    expect(transientOptionsSchema.safeParse({ ...valid, maxOutputPoints: 500 }).success).toBe(true);
  });

  it('rejects non-positive times, an unknown initial mode and a bad output size', () => {
    expect(transientOptionsSchema.safeParse({ ...valid, stopTime: 0 }).success).toBe(false);
    expect(transientOptionsSchema.safeParse({ ...valid, timeStep: -1 }).success).toBe(false);
    expect(transientOptionsSchema.safeParse({ ...valid, initial: 'hot' }).success).toBe(false);
    expect(transientOptionsSchema.safeParse({ ...valid, maxOutputPoints: 1 }).success).toBe(false);
    expect(transientOptionsSchema.safeParse({ ...valid, maxOutputPoints: 99999 }).success).toBe(
      false,
    );
  });
});

describe('problemRequestSchema', () => {
  it('accepts a template, an unknown and numeric values', () => {
    expect(
      problemRequestSchema.safeParse({
        template: 'voltage-divider',
        unknown: 'vout',
        values: { vs: 10, r1: 1000, r2: 2000 },
      }).success,
    ).toBe(true);
  });

  it('rejects a missing field, text where a number belongs, and a value that is not finite', () => {
    const base = { template: 'voltage-divider', unknown: 'vout', values: { vs: 10 } };
    expect(problemRequestSchema.safeParse({ ...base, unknown: undefined }).success).toBe(false);
    expect(problemRequestSchema.safeParse({ ...base, values: { vs: '10' } }).success).toBe(false);
    expect(problemRequestSchema.safeParse({ ...base, values: { vs: Number.NaN } }).success).toBe(
      false,
    );
    expect(problemRequestSchema.safeParse({ ...base, template: '' }).success).toBe(false);
  });
});

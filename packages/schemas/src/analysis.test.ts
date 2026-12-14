import { describe, expect, it } from 'vitest';
import { fundamentalRequestSchema, methodRequestSchema, theoremRequestSchema } from './analysis';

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

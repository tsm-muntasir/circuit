import { TEMPLATES, findTemplate } from '@eee/circuit-engine';
import { describe, expect, it } from 'vitest';
import { buildProblemRequest, defaultTexts } from './form';

const divider = findTemplate('voltage-divider')!;

describe('the solver form', () => {
  it('starts every template with its default values, as text', () => {
    for (const template of TEMPLATES) {
      const texts = defaultTexts(template);
      expect(Object.keys(texts).sort()).toEqual(template.params.map((p) => p.key).sort());
      const built = buildProblemRequest(template, template.unknowns[0]!.id, texts);
      expect(built.ok, template.id).toBe(true);
    }
  });

  it('reads engineering notation, with or without the unit', () => {
    const built = buildProblemRequest(divider, 'vout', { vs: '12 V', r1: '4.7k', r2: '10 kΩ' });
    expect(built).toEqual({
      ok: true,
      request: {
        template: 'voltage-divider',
        unknown: 'vout',
        values: { vs: 12, r1: 4700, r2: 10000 },
      },
    });
  });

  it('names every field that cannot be read, and what to do about it', () => {
    const built = buildProblemRequest(divider, 'vout', { vs: '', r1: 'lots', r2: '10k' });
    expect(built.ok).toBe(false);
    if (!built.ok) {
      expect(built.errors.map((e) => e.field)).toEqual(['vs', 'r1']);
      expect(built.errors[0]!.message).toBe('Enter Source voltage.');
      expect(built.errors[1]!.message).toMatch(/R1: /);
    }
  });

  it('asks for something to find', () => {
    const built = buildProblemRequest(divider, '', defaultTexts(divider));
    expect(built.ok).toBe(false);
  });
});

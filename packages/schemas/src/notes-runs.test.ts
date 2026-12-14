import { describe, expect, it } from 'vitest';
import {
  NOTE_BODY_MAX,
  componentTypeSchema,
  createNoteSchema,
  createRunSchema,
  forgotPasswordSchema,
  listNotesQuerySchema,
  resetPasswordSchema,
  toolIdSchema,
  updateNoteSchema,
  verifyEmailSchema,
} from './index';

const ID = '7d444840-9dc0-41b2-a5b4-6c1f7a1e2f3a';
const TOKEN = 'a'.repeat(43);

describe('note requests', () => {
  it('accepts a note on a lesson, on a project, or on neither', () => {
    expect(
      createNoteSchema.safeParse({ title: 'T', body: 'B', lessonSlug: 'thevenin' }).success,
    ).toBe(true);
    expect(createNoteSchema.safeParse({ title: 'T', body: 'B', projectId: ID }).success).toBe(true);
    expect(createNoteSchema.safeParse({ title: 'T', body: '' }).success).toBe(true);
    expect(
      createNoteSchema.safeParse({ title: 'T', body: 'B', projectId: null, lessonSlug: null })
        .success,
    ).toBe(true);
  });

  it('refuses a note on both, naming the field to fix', () => {
    const result = createNoteSchema.safeParse({
      title: 'T',
      body: 'B',
      projectId: ID,
      lessonSlug: 'thevenin',
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['lessonSlug']);
  });

  it('trims and bounds the title and the body', () => {
    expect(createNoteSchema.parse({ title: '  Hi  ', body: 'B' }).title).toBe('Hi');
    expect(createNoteSchema.safeParse({ title: '   ', body: 'B' }).success).toBe(false);
    expect(createNoteSchema.safeParse({ title: 'x'.repeat(121), body: 'B' }).success).toBe(false);
    expect(
      createNoteSchema.safeParse({ title: 'T', body: 'x'.repeat(NOTE_BODY_MAX) }).success,
    ).toBe(true);
    expect(
      createNoteSchema.safeParse({ title: 'T', body: 'x'.repeat(NOTE_BODY_MAX + 1) }).success,
    ).toBe(false);
  });

  it('needs a change in an update, and a valid filter in a list', () => {
    expect(updateNoteSchema.safeParse({}).success).toBe(false);
    expect(updateNoteSchema.safeParse({ body: '' }).success).toBe(true);
    expect(listNotesQuerySchema.safeParse({ lessonSlug: 'Not A Slug' }).success).toBe(false);
    expect(listNotesQuerySchema.safeParse({ projectId: ID }).success).toBe(true);
  });
});

describe('run requests', () => {
  it('defaults the options to none, and accepts every kind', () => {
    expect(createRunSchema.parse({ kind: 'dc' })).toEqual({ kind: 'dc', options: {} });
    for (const kind of ['dc', 'ac', 'ac-sweep', 'transient', 'theorem', 'method'])
      expect(createRunSchema.safeParse({ kind }).success).toBe(true);
    expect(createRunSchema.safeParse({ kind: 'spice' }).success).toBe(false);
  });

  it('takes a theorem name, a version, and refuses unknown fields', () => {
    expect(
      createRunSchema.safeParse({ kind: 'theorem', name: 'max-power', versionId: ID }).success,
    ).toBe(true);
    expect(createRunSchema.safeParse({ kind: 'theorem', name: 'Max Power' }).success).toBe(false);
    expect(createRunSchema.safeParse({ kind: 'dc', versionId: 'nope' }).success).toBe(false);
    expect(createRunSchema.safeParse({ kind: 'dc', document: {} }).success).toBe(false);
  });
});

describe('ids and account links', () => {
  it('accepts tool ids and component types in their own spelling only', () => {
    expect(toolIdSchema.safeParse('calc.ohm').success).toBe(true);
    expect(toolIdSchema.safeParse('theorem.max-power').success).toBe(true);
    expect(toolIdSchema.safeParse('Calc.Ohm').success).toBe(false);
    expect(toolIdSchema.safeParse('calc..ohm').success).toBe(false);
    expect(componentTypeSchema.safeParse('ac_voltage').success).toBe(true);
    expect(componentTypeSchema.safeParse('ac-voltage').success).toBe(false);
  });

  it('checks the new password in a reset like any new password, and the token only for size', () => {
    expect(
      resetPasswordSchema.safeParse({ token: TOKEN, password: 'long enough password' }).success,
    ).toBe(true);
    expect(resetPasswordSchema.safeParse({ token: TOKEN, password: 'short' }).success).toBe(false);
    expect(
      resetPasswordSchema.safeParse({ token: 'tiny', password: 'long enough password' }).success,
    ).toBe(false);
    expect(verifyEmailSchema.safeParse({ token: TOKEN }).success).toBe(true);
    expect(verifyEmailSchema.safeParse({ token: TOKEN, extra: 1 }).success).toBe(false);
  });

  it('normalises the address in a reset request', () => {
    expect(forgotPasswordSchema.parse({ email: ' Ann@Example.COM ' }).email).toBe(
      'ann@example.com',
    );
    expect(forgotPasswordSchema.safeParse({ email: 'nope' }).success).toBe(false);
  });
});

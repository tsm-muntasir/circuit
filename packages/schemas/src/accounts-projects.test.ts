import { describe, expect, it } from 'vitest';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  changePasswordSchema,
  deleteQuerySchema,
  lessonSlugParamsSchema,
  listProjectsQuerySchema,
  practiceAttemptSchema,
  registerRequestSchema,
  updateFolderSchema,
  updateProfileSchema,
  updateProgressSchema,
  updateProjectSchema,
} from './index';

const ID = '7d444840-9dc0-41b2-a5b4-6c1f7a1e2f3a';

describe('account requests', () => {
  it('normalises the e-mail address, so one person has one account', () => {
    const parsed = registerRequestSchema.parse({
      email: '  Ann@Example.COM ',
      password: 'x'.repeat(PASSWORD_MIN_LENGTH),
      displayName: ' Ann ',
    });
    expect(parsed.email).toBe('ann@example.com');
    expect(parsed.displayName).toBe('Ann');
  });

  it('holds a new password to the length limits', () => {
    const register = (password: string) =>
      registerRequestSchema.safeParse({ email: 'a@b.co', password, displayName: 'A' }).success;
    expect(register('x'.repeat(PASSWORD_MIN_LENGTH - 1))).toBe(false);
    expect(register('x'.repeat(PASSWORD_MAX_LENGTH))).toBe(true);
    expect(register('x'.repeat(PASSWORD_MAX_LENGTH + 1))).toBe(false);
  });

  it('refuses unknown fields, so a client typo is an error rather than ignored', () => {
    expect(
      registerRequestSchema.safeParse({
        email: 'a@b.co',
        password: 'x'.repeat(PASSWORD_MIN_LENGTH),
        displayName: 'A',
        role: 'admin',
      }).success,
    ).toBe(false);
  });

  it('needs at least one change in a profile update', () => {
    expect(updateProfileSchema.safeParse({}).success).toBe(false);
    expect(updateProfileSchema.safeParse({ theme: 'dark' }).success).toBe(true);
    expect(updateProfileSchema.safeParse({ theme: 'sepia' }).success).toBe(false);
  });

  it('checks a changed password as a new one, and the current one only for presence', () => {
    expect(
      changePasswordSchema.safeParse({ currentPassword: 'short', newPassword: 'long-enough-1' })
        .success,
    ).toBe(true);
    expect(
      changePasswordSchema.safeParse({ currentPassword: '', newPassword: 'long-enough-1' }).success,
    ).toBe(false);
    expect(
      changePasswordSchema.safeParse({ currentPassword: 'anything', newPassword: 'short' }).success,
    ).toBe(false);
  });
});

describe('project and folder requests', () => {
  it('needs at least one change in a project or folder update', () => {
    expect(updateProjectSchema.safeParse({}).success).toBe(false);
    expect(updateProjectSchema.safeParse({ isFavorite: true }).success).toBe(true);
    expect(updateFolderSchema.safeParse({}).success).toBe(false);
    expect(updateFolderSchema.safeParse({ parentId: null }).success).toBe(true);
  });

  it('reads query-string booleans strictly', () => {
    expect(deleteQuerySchema.parse({ permanent: 'true', cascade: 'false' })).toEqual({
      permanent: true,
      cascade: false,
    });
    expect(deleteQuerySchema.safeParse({ permanent: 'yes' }).success).toBe(false);
  });

  it('fills in list defaults and accepts root or an id as the folder', () => {
    expect(listProjectsQuerySchema.parse({})).toMatchObject({
      sort: 'updatedAt',
      page: 1,
      pageSize: 20,
    });
    expect(listProjectsQuerySchema.safeParse({ folderId: 'root' }).success).toBe(true);
    expect(listProjectsQuerySchema.safeParse({ folderId: ID }).success).toBe(true);
    expect(listProjectsQuerySchema.safeParse({ folderId: 'elsewhere' }).success).toBe(false);
    expect(listProjectsQuerySchema.safeParse({ pageSize: '101' }).success).toBe(false);
  });
});

describe('learning requests', () => {
  it('accepts lesson ids made of lower-case words and hyphens only', () => {
    expect(lessonSlugParamsSchema.safeParse({ slug: 'thevenin' }).success).toBe(true);
    expect(lessonSlugParamsSchema.safeParse({ slug: 'series-parallel-dividers' }).success).toBe(
      true,
    );
    for (const slug of ['Thevenin', '-lead', 'trail-', 'double--hyphen', '../etc'])
      expect(lessonSlugParamsSchema.safeParse({ slug }).success).toBe(false);
  });

  it('defaults the step of a progress update to the first one', () => {
    expect(updateProgressSchema.parse({ status: 'in_progress' })).toEqual({
      status: 'in_progress',
      lastStepIndex: 0,
    });
  });

  it('keeps a practice seed within a 32-bit signed integer', () => {
    const attempt = (seed: number) =>
      practiceAttemptSchema.safeParse({ template: 'ohms-law', unknown: 'i', seed, answer: '2' })
        .success;
    expect(attempt(2 ** 31 - 1)).toBe(true);
    expect(attempt(2 ** 31)).toBe(false);
    expect(attempt(-1)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import {
  diagnosticSchema,
  healthResponseSchema,
  paginationQuerySchema,
  problemDetailsSchema,
} from './index';

describe('diagnosticSchema', () => {
  it('accepts a valid diagnostic', () => {
    const parsed = diagnosticSchema.safeParse({
      code: 'E_NO_GROUND',
      severity: 'error',
      message: 'The circuit has no ground.',
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects an unknown code', () => {
    const parsed = diagnosticSchema.safeParse({
      code: 'E_MADE_UP',
      severity: 'error',
      message: 'x',
    });
    expect(parsed.success).toBe(false);
  });
});

describe('paginationQuerySchema', () => {
  it('applies defaults', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
  });

  it('coerces strings from the query string', () => {
    expect(paginationQuerySchema.parse({ page: '3', pageSize: '50' })).toEqual({
      page: 3,
      pageSize: 50,
    });
  });

  it('rejects out-of-range values', () => {
    expect(paginationQuerySchema.safeParse({ page: '0' }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ pageSize: '101' }).success).toBe(false);
  });
});

describe('problemDetailsSchema', () => {
  it('accepts a validation problem with field errors', () => {
    const parsed = problemDetailsSchema.safeParse({
      type: 'https://example.test/errors/validation',
      title: 'Validation failed',
      status: 422,
      code: 'VALIDATION_FAILED',
      errors: [{ path: 'name', message: 'Required' }],
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects non-error status codes', () => {
    const parsed = problemDetailsSchema.safeParse({
      type: 't',
      title: 't',
      status: 200,
      code: 'X',
    });
    expect(parsed.success).toBe(false);
  });
});

describe('healthResponseSchema', () => {
  it('requires status "ok"', () => {
    expect(healthResponseSchema.safeParse({ status: 'ok', uptimeSeconds: 1.5 }).success).toBe(true);
    expect(healthResponseSchema.safeParse({ status: 'down', uptimeSeconds: 1 }).success).toBe(
      false,
    );
  });
});

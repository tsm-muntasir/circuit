import { paginationQuerySchema } from '@eee/schemas';
import express from 'express';
import type { Express } from 'express';
import { pino } from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createErrorHandler } from '../src/middleware/error-handler';
import { getValidated, validate } from '../src/middleware/validate';
import { formatPath } from '../src/utils/zod';

const bodySchema = z.object({
  name: z.string().min(1),
  elements: z.array(z.object({ resistance: z.number().positive() })),
});

function buildApp(): Express {
  const app = express();
  app.use(express.json());
  app.post('/projects', validate('body', bodySchema), (_req, res) => {
    res.status(201).json(getValidated(res, 'body'));
  });
  app.get('/list', validate('query', paginationQuerySchema), (_req, res) => {
    res.json(getValidated(res, 'query'));
  });
  app.use(createErrorHandler(pino({ level: 'silent' })));
  return app;
}

describe('validate middleware', () => {
  it('passes valid input through', async () => {
    const body = { name: 'RC filter', elements: [{ resistance: 100 }] };
    const res = await request(buildApp()).post('/projects').send(body);
    expect(res.status).toBe(201);
    expect(res.body).toEqual(body);
  });

  it('returns 422 with field paths in the documented format', async () => {
    const res = await request(buildApp())
      .post('/projects')
      .send({ name: '', elements: [{ resistance: 1 }, { resistance: -5 }] });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    const paths = (res.body.errors as { path: string }[]).map((e) => e.path);
    expect(paths).toContain('name');
    expect(paths).toContain('elements[1].resistance');
  });

  it('coerces and defaults query parameters', async () => {
    const res = await request(buildApp()).get('/list?page=2');
    expect(res.body).toEqual({ page: 2, pageSize: 20 });
  });

  it('rejects bad query parameters', async () => {
    const res = await request(buildApp()).get('/list?pageSize=500');
    expect(res.status).toBe(422);
  });
});

describe('formatPath', () => {
  it('joins keys with dots and indexes with brackets', () => {
    expect(formatPath(['elements', 2, 'params', 'resistance'])).toBe(
      'elements[2].params.resistance',
    );
    expect(formatPath([0, 'a'])).toBe('[0].a');
    expect(formatPath([])).toBe('');
  });
});

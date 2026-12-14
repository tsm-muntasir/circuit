import { ENGINE_VERSION } from '@eee/circuit-engine';
import { healthResponseSchema, problemDetailsSchema, versionResponseSchema } from '@eee/schemas';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildTestApp } from './helpers';

describe('GET /api/v1/health', () => {
  it('returns 200 with a valid body and a request id', async () => {
    const res = await request(buildTestApp()).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(healthResponseSchema.safeParse(res.body).success).toBe(true);
    expect(res.headers['x-request-id']).toBeTruthy();
  });
});

describe('GET /api/v1/ready', () => {
  it('returns 200 when the database answers', async () => {
    const res = await request(buildTestApp()).get('/api/v1/ready');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ready' });
  });

  it('returns 503 problem+json when the database is down, without leaking the cause', async () => {
    const app = buildTestApp({
      repository: {
        ping: async () => {
          throw new Error('connect ECONNREFUSED 10.0.0.5:5432');
        },
      },
    });
    const res = await request(app).get('/api/v1/ready');
    expect(res.status).toBe(503);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(problemDetailsSchema.safeParse(res.body).success).toBe(true);
    expect(res.body.code).toBe('NOT_READY');
    expect(JSON.stringify(res.body)).not.toContain('ECONNREFUSED');
  });
});

describe('GET /api/v1/version', () => {
  it('reports the app and engine versions', async () => {
    const res = await request(buildTestApp()).get('/api/v1/version');
    expect(res.status).toBe(200);
    expect(versionResponseSchema.parse(res.body).engine).toBe(ENGINE_VERSION);
  });
});

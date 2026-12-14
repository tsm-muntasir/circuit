import { createVoltageDividerDocument } from '@eee/circuit-engine';
import { pino } from 'pino';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { AnalysisRunner } from '../src/analysis/pool';
import {
  type ErrorReport,
  type ErrorReporter,
  createWebhookReporter,
} from '../src/observability/errorReporter';
import { buildTestApp } from './helpers';

type Reported = Omit<ErrorReport, 'release' | 'occurredAt'>;

function recorder(): ErrorReporter & { reports: Reported[] } {
  const reports: Reported[] = [];
  return { reports, report: (r) => void reports.push(r) };
}

const report = { name: 'TypeError', message: 'x is undefined', page: '/designer' };

describe('POST /client-errors', () => {
  it('accepts a browser error, answers 204 and passes it to the reporter with the request id', async () => {
    const reporter = recorder();
    const app = buildTestApp({ errorReporter: reporter });
    const res = await request(app)
      .post('/api/v1/client-errors')
      .send({ ...report, stack: 'TypeError: x is undefined\n    at f (app.js:1:1)' });
    expect(res.status).toBe(204);
    expect(reporter.reports).toEqual([
      expect.objectContaining({
        source: 'web',
        ...report,
        requestId: res.headers['x-request-id'],
      }),
    ]);
  });

  it('refuses a page with a query string or fragment, which could carry personal data', async () => {
    const reporter = recorder();
    const app = buildTestApp({ errorReporter: reporter });
    for (const page of ['/designer?project=123', '/learning#step-2', 'designer']) {
      const res = await request(app)
        .post('/api/v1/client-errors')
        .send({ ...report, page });
      expect(res.status, page).toBe(422);
    }
    expect(reporter.reports).toEqual([]);
  });

  it('refuses unknown fields and oversized text', async () => {
    const app = buildTestApp({ errorReporter: recorder() });
    const extra = await request(app)
      .post('/api/v1/client-errors')
      .send({ ...report, email: 'a@b.co' });
    expect(extra.status).toBe(422);
    const long = await request(app)
      .post('/api/v1/client-errors')
      .send({ ...report, message: 'x'.repeat(2001) });
    expect(long.status).toBe(422);
  });

  it('limits each address to 10 reports a minute', async () => {
    const app = buildTestApp({ errorReporter: recorder() });
    for (let i = 0; i < 10; i += 1) {
      const res = await request(app).post('/api/v1/client-errors').send(report);
      expect(res.status).toBe(204);
    }
    const res = await request(app).post('/api/v1/client-errors').send(report);
    expect(res.status).toBe(429);
  });
});

describe('server errors and the reporter', () => {
  const divider = createVoltageDividerDocument().doc;
  const broken: AnalysisRunner = {
    run: () => Promise.reject(new Error('solver exploded')),
    close: async () => undefined,
  };

  it('reports an unexpected error with the route pattern, and tells the client nothing about it', async () => {
    const reporter = recorder();
    const app = buildTestApp({ errorReporter: reporter, analysis: broken });
    const res = await request(app).post('/api/v1/analysis/dc').send({ document: divider });
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('exploded');
    expect(reporter.reports).toHaveLength(1);
    expect(reporter.reports[0]).toMatchObject({
      source: 'api',
      name: 'Error',
      message: 'solver exploded',
      route: 'POST /api/v1/analysis/dc',
      requestId: res.body.requestId,
    });
  });

  it('does not report expected failures such as a database that is not ready', async () => {
    const reporter = recorder();
    const app = buildTestApp({
      errorReporter: reporter,
      repository: {
        ping: async () => {
          throw new Error('connection refused');
        },
      },
    });
    const res = await request(app).get('/api/v1/ready');
    expect(res.status).toBe(503);
    expect(reporter.reports).toEqual([]);
  });
});

describe('webhook reporter', () => {
  const logger = pino({ level: 'silent' });
  const now = () => new Date('2026-12-14T10:00:00.000Z');

  it('POSTs the report as JSON with the release and the time', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 202 }));
    const reporter = createWebhookReporter({
      url: 'https://errors.example.com/hook',
      logger,
      fetchImpl,
      now,
    });
    reporter.report({ source: 'api', name: 'Error', message: 'boom', route: 'GET /x' });
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledOnce());
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://errors.example.com/hook');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({
      source: 'api',
      name: 'Error',
      message: 'boom',
      route: 'GET /x',
      release: expect.any(String),
      occurredAt: '2026-12-14T10:00:00.000Z',
    });
  });

  it('drops reports over the per-minute limit', () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 202 }));
    const reporter = createWebhookReporter({
      url: 'https://errors.example.com/hook',
      logger,
      fetchImpl,
      now,
      maxPerMinute: 3,
    });
    for (let i = 0; i < 5; i += 1) reporter.report({ source: 'web', name: 'E', message: `${i}` });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('never throws, even when the tracker is down', async () => {
    const warn = vi.fn();
    const fetchImpl = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    });
    const reporter = createWebhookReporter({
      url: 'https://errors.example.com/hook',
      logger: { ...logger, warn } as unknown as typeof logger,
      fetchImpl,
      now,
    });
    expect(() => reporter.report({ source: 'api', name: 'E', message: 'm' })).not.toThrow();
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
  });
});

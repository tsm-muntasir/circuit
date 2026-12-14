import { createRcStepDocument, createVoltageDividerDocument } from '@eee/circuit-engine';
import { transientOptionsSchema } from '@eee/schemas';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import type { AnalysisJob, JobOf } from '../src/analysis/jobs';
import {
  AnalysisBusyError,
  AnalysisTimeoutError,
  createInlineRunner,
  createWorkerPool,
  type AnalysisRunner,
} from '../src/analysis/pool';
import { buildTestApp } from './helpers';

const limits = { maxNodes: 200 };
const divider = createVoltageDividerDocument().doc;
const stubWorker = new URL('./fixtures/stub.worker.mjs', import.meta.url);

const pools: AnalysisRunner[] = [];
function pool(options: Partial<Parameters<typeof createWorkerPool>[0]> = {}): AnalysisRunner {
  const created = createWorkerPool({ limits, size: 1, timeoutMs: 5000, maxQueue: 8, ...options });
  pools.push(created);
  return created;
}
afterEach(async () => {
  await Promise.all(pools.splice(0).map((p) => p.close()));
});

/** A job for the stub worker, which reads the extra flags. */
const stubJob = (flags: { hang?: true; crash?: true; throw?: true; tag?: string } = {}) =>
  ({ kind: 'dc', document: divider, ...flags }) as unknown as JobOf<'dc'>;

describe('analysis worker pool, with the real worker', () => {
  it('gives exactly the answer the engine gives in-process', async () => {
    const jobs: AnalysisJob[] = [
      { kind: 'validate', document: divider },
      { kind: 'dc', document: divider },
      {
        kind: 'transient',
        document: createRcStepDocument().doc,
        options: transientOptionsSchema.parse({ stopTime: 5e-3, timeStep: 1e-5, initial: 'zero' }),
      },
      {
        kind: 'solve',
        request: {
          template: 'series-parallel',
          unknown: 'itotal',
          values: { vs: 12, r1: 4, r2: 6, r3: 12 },
        },
      } as JobOf<'solve'>,
    ];
    const workers = pool({ size: 2 });
    const inline = createInlineRunner(limits);
    for (const job of jobs) {
      expect(await workers.run(job as JobOf<'dc'>)).toEqual(await inline.run(job as JobOf<'dc'>));
    }
  });

  it('runs several jobs at once on several workers', async () => {
    const workers = pool({ size: 3 });
    const results = await Promise.all(
      Array.from({ length: 6 }, () => workers.run({ kind: 'dc', document: divider })),
    );
    for (const result of results) expect(result.status).toBe('ok');
  });
});

describe('analysis worker pool: limits and failures', () => {
  it('stops a job that runs past the time limit, and the next job still runs', async () => {
    const workers = pool({ timeoutMs: 150, workerUrl: stubWorker });
    const started = Date.now();
    await expect(workers.run(stubJob({ hang: true }))).rejects.toBeInstanceOf(AnalysisTimeoutError);
    expect(Date.now() - started).toBeGreaterThanOrEqual(140);
    await expect(workers.run(stubJob({ tag: 'after' }))).resolves.toMatchObject({
      echo: { tag: 'after' },
    });
  });

  it('refuses a job when every worker is busy and the queue is full', async () => {
    const workers = pool({ size: 1, maxQueue: 1, timeoutMs: 2000, workerUrl: stubWorker });
    const running = workers.run(stubJob({ hang: true }));
    const queued = workers.run(stubJob({ tag: 'queued' }));
    await expect(workers.run(stubJob())).rejects.toBeInstanceOf(AnalysisBusyError);
    // Closing ends both: the running job and the queued one.
    const outcomes = Promise.allSettled([running, queued]);
    await workers.close();
    for (const outcome of await outcomes) {
      expect(outcome.status).toBe('rejected');
      expect(String((outcome as PromiseRejectedResult).reason)).toContain('closed');
    }
  });

  it('reports a worker that exits mid-job, then replaces it', async () => {
    const workers = pool({ workerUrl: stubWorker });
    await expect(workers.run(stubJob({ crash: true }))).rejects.toThrow('stopped unexpectedly');
    await expect(workers.run(stubJob({ tag: 'next' }))).resolves.toMatchObject({
      echo: { tag: 'next' },
    });
  });

  it('reports an uncaught error in a worker, then replaces it', async () => {
    const workers = pool({ workerUrl: stubWorker });
    await expect(workers.run(stubJob({ throw: true }))).rejects.toThrow('stub worker failed');
    await expect(workers.run(stubJob({ tag: 'next' }))).resolves.toMatchObject({
      echo: { tag: 'next' },
    });
  });

  it('refuses work once closed', async () => {
    const workers = pool();
    await workers.close();
    await expect(workers.run({ kind: 'dc', document: divider })).rejects.toThrow('closed');
  });
});

describe('analysis endpoints with a runner that fails', () => {
  const failing = (error: Error): AnalysisRunner => ({
    run: () => Promise.reject(error),
    close: async () => undefined,
  });

  it('answers a timed-out analysis with an E_TIMEOUT diagnostic, as a normal response', async () => {
    const app = buildTestApp({ analysis: failing(new AnalysisTimeoutError(10_000)) });
    const res = await request(app).post('/api/v1/analysis/dc').send({ document: divider });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('failed');
    expect(res.body.diagnostics[0]).toMatchObject({ code: 'E_TIMEOUT', severity: 'error' });
    expect(res.body.diagnostics[0].message).toContain('10 s');
  });

  it('answers 503 ANALYSIS_BUSY when the queue is full', async () => {
    const app = buildTestApp({ analysis: failing(new AnalysisBusyError()) });
    const res = await request(app).post('/api/v1/analysis/dc').send({ document: divider });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('ANALYSIS_BUSY');
  });

  it('answers 503 ANALYSIS_TIMEOUT for the problem solver, whose answer has no diagnostics', async () => {
    const app = buildTestApp({ analysis: failing(new AnalysisTimeoutError(10_000)) });
    const res = await request(app)
      .post('/api/v1/analysis/solve')
      .send({
        template: 'series-parallel',
        unknown: 'itotal',
        values: { vs: 12, r1: 4, r2: 6, r3: 12 },
      });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('ANALYSIS_TIMEOUT');
  });

  it('still answers a bad option with a 422 before any engine work', async () => {
    const app = buildTestApp({ analysis: failing(new Error('must not be called')) });
    const res = await request(app)
      .post('/api/v1/analysis/transient')
      .send({ document: divider, options: { stopTime: -1, timeStep: 1e-3 } });
    expect(res.status).toBe(422);
  });

  it('serves the analysis endpoints through a real worker pool', async () => {
    const app = buildTestApp({ analysis: pool({ size: 1 }) });
    const res = await request(app).post('/api/v1/analysis/dc').send({ document: divider });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.verification.verified).toBe(true);
  });
});

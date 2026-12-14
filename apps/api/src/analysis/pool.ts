import { Worker } from 'node:worker_threads';
import type { ReplyMessage } from './analysis.worker';
import { type AnalysisJob, type JobLimits, type JobOf, type JobResults, runJob } from './jobs';

/**
 * Runs analysis jobs. Two implementations:
 *
 * - The worker pool keeps the engine off the request thread, so one large circuit cannot stall every other
 *   request, and stops a job that runs past its time limit by terminating its worker (synchronous code cannot be
 *   interrupted any other way). The worker is replaced on the next job.
 * - The inline runner calls the engine directly. It has no time limit; it is for tests and for
 *   ANALYSIS_WORKERS=0.
 */
export interface AnalysisRunner {
  run<K extends AnalysisJob['kind']>(job: JobOf<K>): Promise<JobResults[K]>;
  close(): Promise<void>;
}

/** The job ran past its time limit and was stopped. */
export class AnalysisTimeoutError extends Error {
  readonly timeoutMs: number;

  constructor(timeoutMs: number) {
    super(`The analysis did not finish within ${timeoutMs} ms.`);
    this.timeoutMs = timeoutMs;
    this.name = 'AnalysisTimeoutError';
  }
}

/** Every worker is busy and the queue is full. */
export class AnalysisBusyError extends Error {
  constructor() {
    super('Every analysis worker is busy and the queue is full.');
    this.name = 'AnalysisBusyError';
  }
}

export function createInlineRunner(limits: JobLimits): AnalysisRunner {
  return {
    run<K extends AnalysisJob['kind']>(job: JobOf<K>): Promise<JobResults[K]> {
      // Through a promise, so that an engine exception rejects rather than throws, as it does from a worker.
      return Promise.resolve().then(() => runJob<K>(job, limits));
    },
    close: async () => undefined,
  };
}

export interface WorkerPoolOptions {
  limits: JobLimits;
  /** Workers to run at most. They start on first use. */
  size: number;
  /** How long one job may run, from when a worker picks it up. */
  timeoutMs: number;
  /** Jobs that may wait for a worker. One more is refused with AnalysisBusyError. */
  maxQueue: number;
  /** The worker script. By default, the one beside this module (source or build). */
  workerUrl?: URL;
}

interface Pending {
  job: AnalysisJob;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

interface Slot {
  worker: Worker;
  current?: Pending & { id: number; timer: NodeJS.Timeout };
}

function defaultWorkerUrl(): URL {
  // From source (tests, tsx) this module is pool.ts beside analysis.worker.ts. In the build, it is bundled into
  // dist/server.js, and tsup writes the worker to dist/analysis.worker.js.
  const fromSource = import.meta.url.endsWith('.ts');
  return new URL(fromSource ? './analysis.worker.ts' : './analysis.worker.js', import.meta.url);
}

export function createWorkerPool(options: WorkerPoolOptions): AnalysisRunner {
  const { limits, size, timeoutMs, maxQueue } = options;
  if (size < 1) throw new RangeError('A worker pool needs at least one worker.');
  const workerUrl = options.workerUrl ?? defaultWorkerUrl();
  const slots: Slot[] = [];
  const queue: Pending[] = [];
  let nextId = 1;
  let closed = false;

  const retire = (slot: Slot): void => {
    const index = slots.indexOf(slot);
    if (index >= 0) slots.splice(index, 1);
    void slot.worker.terminate();
  };

  const settle = (slot: Slot, outcome: { value: unknown } | { error: Error }): void => {
    const current = slot.current;
    if (current === undefined) return;
    clearTimeout(current.timer);
    slot.current = undefined;
    if ('error' in outcome) current.reject(outcome.error);
    else current.resolve(outcome.value);
  };

  const spawn = (): Slot => {
    const worker = new Worker(workerUrl, { workerData: limits });
    // An idle worker must not keep the process alive. While a job runs, its timer does.
    worker.unref();
    const slot: Slot = { worker };
    worker.on('message', (reply: ReplyMessage) => {
      if (slot.current?.id !== reply.id) return;
      settle(slot, reply.ok ? { value: reply.value } : { error: new Error(reply.message) });
      dispatch();
    });
    worker.on('error', (error: unknown) => {
      settle(slot, { error: error instanceof Error ? error : new Error(String(error)) });
      retire(slot);
      dispatch();
    });
    worker.on('exit', () => {
      settle(slot, { error: new Error('The analysis worker stopped unexpectedly.') });
      retire(slot);
      dispatch();
    });
    slots.push(slot);
    return slot;
  };

  function dispatch(): void {
    while (!closed && queue.length > 0) {
      const slot =
        slots.find((s) => s.current === undefined) ?? (slots.length < size ? spawn() : undefined);
      if (slot === undefined) return;
      const pending = queue.shift()!;
      const id = nextId++;
      const timer = setTimeout(() => {
        settle(slot, { error: new AnalysisTimeoutError(timeoutMs) });
        retire(slot);
        dispatch();
      }, timeoutMs);
      slot.current = { ...pending, id, timer };
      slot.worker.postMessage({ id, job: pending.job });
    }
  }

  return {
    run<K extends AnalysisJob['kind']>(job: JobOf<K>): Promise<JobResults[K]> {
      if (closed) return Promise.reject(new Error('The analysis pool is closed.'));
      // The queue holds only jobs that no worker could take, so its length is the number waiting.
      if (queue.length >= maxQueue) return Promise.reject(new AnalysisBusyError());
      return new Promise<JobResults[K]>((resolve, reject) => {
        queue.push({ job, resolve: resolve as (value: unknown) => void, reject });
        dispatch();
      });
    },
    async close(): Promise<void> {
      closed = true;
      for (const pending of queue.splice(0))
        pending.reject(new Error('The analysis pool is closed.'));
      await Promise.all(
        slots.splice(0).map((slot) => {
          settle(slot, { error: new Error('The analysis pool is closed.') });
          return slot.worker.terminate();
        }),
      );
    },
  };
}

import { simulate } from '@eee/lab-core';
import type { BenchDocument, BenchSolution } from '@eee/lab-core';
import type { SolveReply, SolveRequest } from './solver.worker';

/**
 * Talks to the solver worker. The latest request wins: an answer to an older one is thrown away. A request that has
 * not been answered in `stuckMs` while a newer one is waiting is cancelled for real, by stopping the worker and
 * starting another, so a bench that takes long never makes the next edit wait behind it. A worker that does not answer
 * at all in `timeoutMs`, or that fails, is stopped and the request is solved here instead.
 */

export interface SolverWorkerLike {
  postMessage: (message: SolveRequest) => void;
  terminate: () => void;
  onmessage: ((event: { data: SolveReply }) => void) | null;
  onerror: (() => void) | null;
}

export interface Solver<T = BenchSolution> {
  /** Whether answers come later. Without a worker the answer is the return value, so a caller can use it at once. */
  readonly async: boolean;
  /** Where the answer that was given last was worked out. */
  readonly lastBy: 'worker' | 'page';
  solveNow: (doc: BenchDocument) => T;
  request: (doc: BenchDocument) => Promise<T>;
  dispose: () => void;
}

export class Cancelled extends Error {
  constructor() {
    super('The request was overtaken by a newer one.');
  }
}

export interface SolverOptions<T = BenchSolution> {
  /** Makes a worker, or returns undefined where there are none (tests, old browsers). */
  make?: () => SolverWorkerLike | undefined;
  solve?: (doc: BenchDocument) => T;
  stuckMs?: number;
  timeoutMs?: number;
  now?: () => number;
}

export const SOLVER_STUCK_MS = 200;
export const SOLVER_TIMEOUT_MS = 20_000;

const defaultMake = (): SolverWorkerLike | undefined =>
  typeof Worker === 'undefined'
    ? undefined
    : (new Worker(new URL('./solver.worker.ts', import.meta.url), {
        type: 'module',
      }) as unknown as SolverWorkerLike);

export function createSolver<T = BenchSolution>(options: SolverOptions<T> = {}): Solver<T> {
  const make = options.make ?? defaultMake;
  const solve = options.solve ?? (simulate as unknown as (doc: BenchDocument) => T);
  const stuckMs = options.stuckMs ?? SOLVER_STUCK_MS;
  const timeoutMs = options.timeoutMs ?? SOLVER_TIMEOUT_MS;
  const now = options.now ?? (() => Date.now());

  let worker: SolverWorkerLike | undefined;
  let usable = true;
  let lastBy: 'worker' | 'page' = 'page';
  let nextId = 1;
  const pending = new Map<
    number,
    {
      doc: BenchDocument;
      since: number;
      resolve: (s: T) => void;
      reject: (e: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();

  const stop = (): void => {
    worker?.terminate();
    worker = undefined;
  };

  /** Everything waiting is answered here, on this thread: the worker is not to be trusted. */
  const fallBack = (): void => {
    stop();
    usable = false;
    for (const [id, entry] of [...pending]) {
      clearTimeout(entry.timer);
      pending.delete(id);
      lastBy = 'page';
      try {
        entry.resolve(solve(entry.doc));
      } catch (error) {
        entry.reject(error instanceof Error ? error : new Error(String(error)));
      }
    }
  };

  const start = (): SolverWorkerLike | undefined => {
    if (!usable) return undefined;
    let created: SolverWorkerLike | undefined;
    try {
      created = make();
    } catch {
      created = undefined;
    }
    if (created === undefined) {
      usable = false;
      return undefined;
    }
    created.onmessage = (event) => {
      const entry = pending.get(event.data.id);
      if (entry === undefined) return;
      clearTimeout(entry.timer);
      pending.delete(event.data.id);
      if (event.data.ok) {
        lastBy = 'worker';
        entry.resolve(event.data.solution as T);
      } else {
        lastBy = 'page';
        try {
          entry.resolve(solve(entry.doc));
        } catch (error) {
          entry.reject(error instanceof Error ? error : new Error(String(error)));
        }
      }
    };
    created.onerror = fallBack;
    return created;
  };

  const probe = options.make !== undefined || typeof Worker !== 'undefined';

  return {
    async: probe,
    get lastBy() {
      return lastBy;
    },
    solveNow: (doc) => {
      lastBy = 'page';
      return solve(doc);
    },
    request: (doc) => {
      worker ??= start();
      if (worker === undefined) {
        lastBy = 'page';
        return Promise.resolve().then(() => solve(doc));
      }
      const id = nextId++;
      // Everything older is overtaken. If one of them has been running a long time, the worker is stopped, which is the
      // only way to cancel work that is already running, and the new request goes to a fresh one.
      let overdue = false;
      for (const [olderId, older] of [...pending]) {
        clearTimeout(older.timer);
        pending.delete(olderId);
        older.reject(new Cancelled());
        if (now() - older.since > stuckMs) overdue = true;
      }
      if (overdue) {
        stop();
        worker = start();
        if (worker === undefined) return Promise.resolve().then(() => solve(doc));
      }
      return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(fallBack, timeoutMs);
        pending.set(id, { doc, since: now(), resolve, reject, timer });
        worker!.postMessage({ id, doc });
      });
    },
    dispose: () => {
      for (const [id, entry] of [...pending]) {
        clearTimeout(entry.timer);
        pending.delete(id);
        entry.reject(new Cancelled());
      }
      stop();
    },
  };
}

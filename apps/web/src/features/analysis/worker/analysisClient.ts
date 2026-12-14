import type { Circuit } from '@eee/circuit-engine';
import type { AnalysisRequest } from '../logic/catalog';
import { runAnalysis } from '../logic/run';
import type { AnalysisOutcome } from '../logic/run';
import type { WorkerReply, WorkerRequest } from './engine.worker';

export interface AnalysisClient {
  run: (circuit: Circuit, request: AnalysisRequest) => Promise<AnalysisOutcome>;
  dispose: () => void;
}

export const ANALYSIS_TIMEOUT_MS = 20_000;

/**
 * Talks to the engine in a Web Worker. Where workers are not available (tests, very old
 * browsers) it runs the analysis directly instead. If the worker does not answer in time it is
 * stopped and the request fails with a message, so the page never waits forever.
 */
export function createAnalysisClient(timeoutMs = ANALYSIS_TIMEOUT_MS): AnalysisClient {
  let worker: Worker | undefined;
  let nextId = 1;
  const pending = new Map<
    number,
    {
      resolve: (o: AnalysisOutcome) => void;
      reject: (e: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();

  const stop = (reason: string): void => {
    worker?.terminate();
    worker = undefined;
    for (const [id, entry] of pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
      pending.delete(id);
    }
  };

  const start = (): Worker => {
    const created = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
    created.onmessage = (event: MessageEvent<WorkerReply>) => {
      const entry = pending.get(event.data.id);
      if (entry === undefined) return;
      clearTimeout(entry.timer);
      pending.delete(event.data.id);
      if (event.data.ok) entry.resolve(event.data.outcome);
      else entry.reject(new Error(event.data.error));
    };
    created.onerror = () => stop('The analysis stopped unexpectedly.');
    return created;
  };

  return {
    run: (circuit, request) => {
      if (typeof Worker === 'undefined') {
        return Promise.resolve().then(() => runAnalysis(circuit, request));
      }
      worker ??= start();
      const id = nextId++;
      return new Promise<AnalysisOutcome>((resolve, reject) => {
        const timer = setTimeout(
          () => stop('The analysis took too long and was stopped. Try a smaller circuit.'),
          timeoutMs,
        );
        pending.set(id, { resolve, reject, timer });
        const message: WorkerRequest = { id, circuit, request };
        worker!.postMessage(message);
      });
    },
    dispose: () => stop('The analysis was cancelled.'),
  };
}

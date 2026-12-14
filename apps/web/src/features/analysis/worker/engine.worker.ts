import type { Circuit } from '@eee/circuit-engine';
import type { AnalysisRequest } from '../logic/catalog';
import { runAnalysis } from '../logic/run';
import type { AnalysisOutcome } from '../logic/run';

/**
 * Runs analyses off the main thread, so a large circuit never freezes the editor (NFR-6).
 * One request in, one reply out. The reply carries the id of the request it answers.
 */
export interface WorkerRequest {
  id: number;
  circuit: Circuit;
  request: AnalysisRequest;
}

export type WorkerReply =
  { id: number; ok: true; outcome: AnalysisOutcome } | { id: number; ok: false; error: string };

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { id, circuit, request } = event.data;
  try {
    const reply: WorkerReply = { id, ok: true, outcome: runAnalysis(circuit, request) };
    self.postMessage(reply);
  } catch (error) {
    const reply: WorkerReply = {
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
    self.postMessage(reply);
  }
};

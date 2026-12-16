import { simulate } from '@eee/lab-core';
import type { BenchDocument, BenchSolution } from '@eee/lab-core';

/**
 * Settles the bench off the main thread (docs/virtual-lab/04 section 11). One request in, one reply out, and the reply
 * carries the id of the request it answers, so a reply to a request that has been overtaken can be thrown away.
 */
export interface SolveRequest {
  id: number;
  doc: BenchDocument;
}

export type SolveReply =
  { id: number; ok: true; solution: BenchSolution } | { id: number; ok: false; error: string };

self.onmessage = (event: MessageEvent<SolveRequest>) => {
  const { id, doc } = event.data;
  try {
    const reply: SolveReply = { id, ok: true, solution: simulate(doc) };
    self.postMessage(reply);
  } catch (error) {
    const reply: SolveReply = {
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
    self.postMessage(reply);
  }
};

import { studyBench } from '@eee/lab-core';
import type { BenchDocument } from '@eee/lab-core';

/**
 * Works out the waveform study of the bench off the main thread, as `solver.worker.ts` settles it. The reply has the same
 * shape as a solve's, with the study in the place of the solution, so that one client talks to either.
 */
interface StudyRequest {
  id: number;
  doc: BenchDocument;
}

self.onmessage = (event: MessageEvent<StudyRequest>) => {
  const { id, doc } = event.data;
  try {
    self.postMessage({ id, ok: true, solution: studyBench(doc) });
  } catch (error) {
    self.postMessage({
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

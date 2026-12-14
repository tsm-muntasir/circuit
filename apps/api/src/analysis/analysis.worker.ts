/**
 * A worker thread that runs analysis jobs one at a time (see pool.ts). Loaded directly by Node, so its relative
 * imports carry the `.ts` extension (the build bundles it as dist/analysis.worker.js).
 */
import { parentPort, workerData } from 'node:worker_threads';
import { type AnalysisJob, type JobLimits, runJob } from './jobs.ts';

export interface JobMessage {
  id: number;
  job: AnalysisJob;
}

export type ReplyMessage =
  { id: number; ok: true; value: unknown } | { id: number; ok: false; message: string };

const port = parentPort;
if (port === null) throw new Error('analysis.worker must run in a worker thread');
const limits = workerData as JobLimits;

port.on('message', ({ id, job }: JobMessage) => {
  let reply: ReplyMessage;
  try {
    reply = { id, ok: true, value: runJob(job, limits) };
  } catch (error) {
    reply = {
      id,
      ok: false,
      message: error instanceof Error ? (error.stack ?? error.message) : String(error),
    };
  }
  port.postMessage(reply);
});

// A stand-in analysis worker for the pool tests. It answers each job by echoing it, unless the job asks it to
// hang (never answer), crash (exit the thread) or throw (an uncaught error in the thread).
import process from 'node:process';
import { parentPort } from 'node:worker_threads';

parentPort.on('message', ({ id, job }) => {
  if (job.hang) return;
  if (job.crash) process.exit(3);
  if (job.throw) throw new Error('stub worker failed');
  parentPort.postMessage({ id, ok: true, value: { echo: job } });
});

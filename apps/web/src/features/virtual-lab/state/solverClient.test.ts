import { createBench } from '@eee/lab-core';
import type { BenchSolution } from '@eee/lab-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Cancelled, createSolver } from './solverClient';
import type { SolverWorkerLike } from './solverClient';

const doc = (name: string) => createBench(name, name, '2026-12-15T00:00:00.000Z');
const solution = (passes: number): BenchSolution => ({ passes }) as unknown as BenchSolution;

class FakeWorker implements SolverWorkerLike {
  sent: { id: number; name: string }[] = [];
  terminated = false;
  onmessage: SolverWorkerLike['onmessage'] = null;
  onerror: SolverWorkerLike['onerror'] = null;
  postMessage(message: { id: number; doc: { id: string } }) {
    this.sent.push({ id: message.id, name: message.doc.id });
  }
  terminate() {
    this.terminated = true;
  }
  reply(id: number, passes: number) {
    this.onmessage?.({ data: { id, ok: true, solution: solution(passes) } });
  }
}

describe('the solver client', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('without a worker the answer is found at once, on this thread', async () => {
    const solver = createSolver({ make: () => undefined, solve: () => solution(7) });
    expect(solver.async).toBe(true);
    await expect(solver.request(doc('a'))).resolves.toEqual(solution(7));
    expect(solver.solveNow(doc('a'))).toEqual(solution(7));
  });

  it('says it is not asynchronous when there is no Worker in the browser', () => {
    expect(createSolver().async).toBe(typeof Worker !== 'undefined');
  });

  it('sends a request to the worker and resolves with its reply', async () => {
    const worker = new FakeWorker();
    const solver = createSolver({ make: () => worker, solve: () => solution(-1) });
    const answer = solver.request(doc('a'));
    expect(worker.sent).toEqual([{ id: 1, name: 'a' }]);
    worker.reply(1, 3);
    await expect(answer).resolves.toEqual(solution(3));
    expect(solver.lastBy).toBe('worker');
  });

  it('a newer request overtakes an older one, whose reply is thrown away', async () => {
    const worker = new FakeWorker();
    const solver = createSolver({ make: () => worker, solve: () => solution(-1) });
    const older = solver.request(doc('a'));
    older.catch(() => undefined);
    const newer = solver.request(doc('b'));
    await expect(older).rejects.toBeInstanceOf(Cancelled);
    worker.reply(1, 10);
    worker.reply(2, 20);
    await expect(newer).resolves.toEqual(solution(20));
    expect(worker.terminated).toBe(false);
  });

  it('a request that has been running a long time is cancelled for real, by stopping the worker', async () => {
    const workers: FakeWorker[] = [];
    let clock = 0;
    const solver = createSolver({
      make: () => {
        const w = new FakeWorker();
        workers.push(w);
        return w;
      },
      solve: () => solution(-1),
      now: () => clock,
      stuckMs: 100,
    });
    const older = solver.request(doc('a'));
    older.catch(() => undefined);
    clock = 500;
    const newer = solver.request(doc('b'));
    await expect(older).rejects.toBeInstanceOf(Cancelled);
    expect(workers).toHaveLength(2);
    expect(workers[0]!.terminated).toBe(true);
    workers[1]!.reply(2, 5);
    await expect(newer).resolves.toEqual(solution(5));
  });

  it('a worker that does not answer in time is stopped and the bench is solved here', async () => {
    const worker = new FakeWorker();
    const solver = createSolver({ make: () => worker, solve: () => solution(42), timeoutMs: 1000 });
    const answer = solver.request(doc('a'));
    vi.advanceTimersByTime(1001);
    await expect(answer).resolves.toEqual(solution(42));
    expect(solver.lastBy).toBe('page');
    expect(worker.terminated).toBe(true);
    // From then on it does not try a worker again.
    await expect(solver.request(doc('b'))).resolves.toEqual(solution(42));
  });

  it('a worker that fails is stopped and the bench is solved here', async () => {
    const worker = new FakeWorker();
    const solver = createSolver({ make: () => worker, solve: () => solution(9) });
    const answer = solver.request(doc('a'));
    worker.onerror?.();
    await expect(answer).resolves.toEqual(solution(9));
  });

  it('a reply that says the worker failed is solved here', async () => {
    const worker = new FakeWorker();
    const solver = createSolver({ make: () => worker, solve: () => solution(8) });
    const answer = solver.request(doc('a'));
    worker.onmessage?.({ data: { id: 1, ok: false, error: 'boom' } });
    await expect(answer).resolves.toEqual(solution(8));
  });

  it('a worker that cannot be made is not tried again', async () => {
    const make = vi.fn(() => {
      throw new Error('no workers here');
    });
    const solver = createSolver({ make, solve: () => solution(1) });
    await expect(solver.request(doc('a'))).resolves.toEqual(solution(1));
    await expect(solver.request(doc('b'))).resolves.toEqual(solution(1));
    expect(make).toHaveBeenCalledTimes(1);
  });

  it('disposing cancels what is waiting and stops the worker', async () => {
    const worker = new FakeWorker();
    const solver = createSolver({ make: () => worker, solve: () => solution(1) });
    const answer = solver.request(doc('a'));
    answer.catch(() => undefined);
    solver.dispose();
    await expect(answer).rejects.toBeInstanceOf(Cancelled);
    expect(worker.terminated).toBe(true);
  });
});

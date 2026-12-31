import { studyBench } from '@eee/lab-core';
import type { WaveformStudy } from '@eee/lab-core';
import { createSolver } from './solverClient';
import type { Solver, SolverWorkerLike } from './solverClient';

/**
 * The waveform study of the bench, asked of a worker of its own so that it never waits behind the solve of the bench, nor
 * that behind it. The same client as the solver's: the latest request wins, and where there is no worker it is worked out here.
 */
let shared: Solver<WaveformStudy> | undefined;

export function studySolver(): Solver<WaveformStudy> {
  shared ??= createSolver<WaveformStudy>({
    solve: (doc) => studyBench(doc),
    make: () =>
      typeof Worker === 'undefined'
        ? undefined
        : (new Worker(new URL('./study.worker.ts', import.meta.url), {
            type: 'module',
          }) as unknown as SolverWorkerLike),
    timeoutMs: 60_000,
  });
  return shared;
}

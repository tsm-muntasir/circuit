import { electricalKey } from '@eee/lab-core';
import type { BenchDocument } from '@eee/lab-core';
import { contextOf, evaluateProgress, findExperiment, startBench } from '@eee/lab-experiments';
import type { Experiment, Progress } from '@eee/lab-experiments';
import { create } from 'zustand';
import { newId, useBenchStore } from './benchStore';

/**
 * The experiment the bench belongs to, and how far the student has got. It is derived: from the bench document and
 * the solution of the bench, whenever either changes, and from nothing else. Nothing about progress is stored apart
 * from the readings and the answers, which are in the bench document and so are saved with it.
 */

interface ExperimentState {
  experiment: Experiment | null;
  progress: Progress | null;
}

export const useExperimentStore = create<ExperimentState>()(() => ({
  experiment: null,
  progress: null,
}));

let lastKey: string | null = null;

function refresh(): void {
  const { history, solution, solving } = useBenchStore.getState();
  const doc = history.present;
  const slug = doc.experiment?.slug;
  const experiment = slug === undefined ? undefined : findExperiment(slug);
  if (experiment === undefined) {
    if (lastKey !== 'none') {
      lastKey = 'none';
      useExperimentStore.setState({ experiment: null, progress: null });
    }
    return;
  }
  // While a newer solution is being worked out, what is on show is for an older bench. Progress waits for it.
  if (solving || solution === null) return;
  const key = `${electricalKey(doc)}|${JSON.stringify(doc.experiment)}`;
  if (key === lastKey) return;
  lastKey = key;
  useExperimentStore.setState({
    experiment,
    progress: evaluateProgress(experiment, contextOf(doc, solution)),
  });
}

useBenchStore.subscribe((state, previous) => {
  if (
    state.history.present === previous.history.present &&
    state.solution === previous.solution &&
    state.solving === previous.solving
  )
    return;
  refresh();
});
refresh();

/** A new bench for an experiment: the table as the experiment gives it. It replaces the bench on the page. */
export function startExperiment(slug: string): BenchDocument | undefined {
  const experiment = findExperiment(slug);
  if (experiment === undefined) return undefined;
  const doc = startBench(experiment, newId(), new Date().toISOString());
  useBenchStore.getState().load(doc, null);
  return doc;
}

/** Whether the bench has anything on it that starting another would lose. */
export const benchHasWork = (doc: BenchDocument): boolean =>
  doc.parts.length > 0 || doc.instruments.length > 0 || doc.wires.length > 0;

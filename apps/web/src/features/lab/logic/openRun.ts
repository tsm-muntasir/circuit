import type { SchematicDocument, TransientSolved } from '@eee/circuit-engine';
import { api } from '../../../services/apiClient';
import { useLabStore } from '../store/labStore';

/** True for what a transient run's saved result must look like to be played. */
function isTransient(value: unknown): value is TransientSolved {
  const v = value as Partial<TransientSolved> | null;
  return (
    v !== null &&
    typeof v === 'object' &&
    v.status === 'ok' &&
    Array.isArray(v.time) &&
    typeof v.stopTime === 'number' &&
    typeof v.timeStep === 'number' &&
    typeof v.nodeVoltages === 'object' &&
    typeof v.elementCurrents === 'object'
  );
}

/**
 * Fetch a saved transient run and the circuit it was made from, and put them in the Lab. The result is the one
 * stored when the run was saved: nothing is solved again, and the circuit drawn is the saved version, not the draft.
 * Returns when the run was saved, for a message, or throws if it cannot be played.
 */
export async function openSavedRun(runId: string): Promise<string> {
  const run = await api.getRun(runId);
  if (run.kind !== 'transient' || !isTransient(run.result) || run.versionId === null) {
    throw new Error('not a playable run');
  }
  const version = await api.getVersion(run.projectId, run.versionId);
  const options = (run.config['options'] ?? {}) as {
    stopTime?: number;
    timeStep?: number;
    initial?: 'zero' | 'specified' | 'dc';
  };
  useLabStore.getState().loadRun(run.result, version.document as SchematicDocument, {
    stopTime: run.result.stopTime,
    timeStep: run.result.timeStep,
    initial: options.initial ?? run.result.initial,
  });
  return run.createdAt;
}

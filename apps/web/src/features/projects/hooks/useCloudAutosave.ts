import type { SchematicDocument } from '@eee/circuit-engine';
import { useEffect } from 'react';
import { useCloudProjectStore } from '../store/cloudProjectStore';

/** How long the drawing must stay unchanged before it is saved. */
export const CLOUD_SAVE_DELAY_MS = 1500;
/** How often a save is retried while the server cannot be reached. */
export const OFFLINE_RETRY_MS = 10_000;

/**
 * Saves the designer's document to the open project after the user pauses, and warns before the page is left
 * with work that is not saved yet.
 */
export function useCloudAutosave(doc: SchematicDocument, delayMs = CLOUD_SAVE_DELAY_MS): void {
  const projectId = useCloudProjectStore((s) => s.project?.id ?? null);
  const status = useCloudProjectStore((s) => s.status);
  const pending = useCloudProjectStore((s) => s.pendingDocument);

  useEffect(() => {
    if (projectId !== null) useCloudProjectStore.getState().edit(doc);
  }, [doc, projectId]);

  useEffect(() => {
    if (projectId === null || (status !== 'pending' && status !== 'offline')) return undefined;
    const timer = window.setTimeout(
      () => void useCloudProjectStore.getState().flush(),
      status === 'offline' ? OFFLINE_RETRY_MS : delayMs,
    );
    return () => window.clearTimeout(timer);
  }, [projectId, status, pending, delayMs]);

  const unsaved = projectId !== null && pending !== null;
  useEffect(() => {
    if (!unsaved) return undefined;
    const warn = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);
}

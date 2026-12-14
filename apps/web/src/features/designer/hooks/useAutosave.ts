import type { SchematicDocument } from '@eee/circuit-engine';
import { useEffect, useRef, useState } from 'react';
import { saveStoredDocument } from '../services/documentStorage';

export type SaveStatus = 'saved' | 'saving' | 'error';

/**
 * Saves the document to browser storage shortly after it stops changing (docs/01 FR-U4).
 * Returns the status for the status line. The first render does not trigger a save.
 */
export function useAutosave(
  doc: SchematicDocument,
  delayMs = 800,
  /** Off while the circuit belongs to a project in the user's account, which saves to the server instead. */
  enabled = true,
): { status: SaveStatus; error: string | null } {
  const [status, setStatus] = useState<SaveStatus>('saved');
  const [error, setError] = useState<string | null>(null);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return undefined;
    }
    if (!enabled) return undefined;
    setStatus('saving');
    const timer = window.setTimeout(() => {
      const result = saveStoredDocument({
        ...doc,
        meta: { ...doc.meta, modifiedAt: new Date().toISOString() },
      });
      setStatus(result.ok ? 'saved' : 'error');
      setError(result.ok ? null : result.error);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [doc, delayMs, enabled]);

  return { status, error };
}

import { parseBenchDocument } from '@eee/schemas';
import type { BenchDocument } from '@eee/lab-core';

/** The bench kept in this browser, for people who are not signed in and as a fallback for those who are. */
export const STORAGE_KEY = 'eee.vlab.bench.v1';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function safeStorage(): StorageLike | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

/** Read the saved bench. Everything read back is validated: browser storage is outside our control. */
export function loadLocalBench(
  storage: StorageLike | undefined = safeStorage(),
): BenchDocument | null {
  if (storage === undefined) return null;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null) return null;
    const parsed = parseBenchDocument(JSON.parse(raw));
    return parsed.ok ? parsed.doc : null;
  } catch {
    return null;
  }
}

export function saveLocalBench(
  doc: BenchDocument,
  storage: StorageLike | undefined = safeStorage(),
): boolean {
  if (storage === undefined) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(doc));
    return true;
  } catch {
    return false;
  }
}

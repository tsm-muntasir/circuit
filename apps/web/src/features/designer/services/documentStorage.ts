import { createEmptyDocument } from '@eee/circuit-engine';
import type { SchematicDocument } from '@eee/circuit-engine';
import { parseSchematicDocument } from '@eee/schemas';
import type { ParseDocumentResult } from '@eee/schemas';

/**
 * Local persistence for the designer until accounts exist (Phase 7). Everything read back
 * is validated, because browser storage and files are both outside our control.
 */

export const STORAGE_KEY = 'eee.designer.document.v1';
export const MAX_FILE_BYTES = 2 * 1024 * 1024;

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export function newDocument(name = 'Untitled circuit'): SchematicDocument {
  const id =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `doc-${Date.now()}`;
  return createEmptyDocument(id, name);
}

export function loadStoredDocument(
  storage: StorageLike | undefined = safeStorage(),
): SchematicDocument | null {
  if (storage === undefined) return null;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null) return null;
    const result = parseSchematicDocument(JSON.parse(raw));
    return result.ok ? result.doc : null;
  } catch {
    return null;
  }
}

export type SaveResult = { ok: true } | { ok: false; error: string };

export function saveStoredDocument(
  doc: SchematicDocument,
  storage: StorageLike | undefined = safeStorage(),
): SaveResult {
  if (storage === undefined) return { ok: false, error: 'Browser storage is not available' };
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(doc));
    return { ok: true };
  } catch {
    return { ok: false, error: 'Could not save. Browser storage may be full or disabled' };
  }
}

/** Parse the text of a circuit file. Separate from file reading so it can be tested. */
export function parseDocumentText(text: string): ParseDocumentResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'This file is not valid JSON' };
  }
  return parseSchematicDocument(data);
}

export async function readDocumentFile(file: File): Promise<ParseDocumentResult> {
  if (file.size > MAX_FILE_BYTES) {
    return { ok: false, error: 'This file is larger than 2 MB' };
  }
  return parseDocumentText(await file.text());
}

export function safeFileName(name: string): string {
  const cleaned = name
    .replace(/[^\w\- ]+/g, '')
    .trim()
    .replace(/\s+/g, '-');
  return cleaned === '' ? 'circuit' : cleaned.slice(0, 80);
}

export function downloadText(fileName: string, text: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function downloadDocument(doc: SchematicDocument): void {
  downloadText(
    `${safeFileName(doc.meta.name)}.circuit.json`,
    JSON.stringify(doc, null, 2),
    'application/json',
  );
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

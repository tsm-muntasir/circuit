import { createVoltageDividerDocument } from '@eee/circuit-engine';
import { describe, expect, it } from 'vitest';
import {
  STORAGE_KEY,
  loadStoredDocument,
  parseDocumentText,
  safeFileName,
  saveStoredDocument,
} from './documentStorage';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (key: string) => data[key] ?? null,
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
  };
}

describe('document storage', () => {
  const { doc } = createVoltageDividerDocument();

  it('saves and loads a document unchanged', () => {
    const storage = memoryStorage();
    expect(saveStoredDocument(doc, storage)).toEqual({ ok: true });
    expect(loadStoredDocument(storage)).toEqual(doc);
  });

  it('returns null for empty, corrupt or invalid stored data', () => {
    expect(loadStoredDocument(memoryStorage())).toBeNull();
    expect(loadStoredDocument(memoryStorage({ [STORAGE_KEY]: '{not json' }))).toBeNull();
    expect(loadStoredDocument(memoryStorage({ [STORAGE_KEY]: '{"schemaVersion":1}' }))).toBeNull();
  });

  it('reports a full or disabled store instead of throwing', () => {
    const failing = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
    };
    const result = saveStoredDocument(doc, failing);
    expect(result.ok).toBe(false);
  });

  it('parses file text with readable errors', () => {
    expect(parseDocumentText(JSON.stringify(doc))).toEqual({ ok: true, doc });
    const notJson = parseDocumentText('hello');
    expect(notJson.ok).toBe(false);
    if (!notJson.ok) expect(notJson.error).toMatch(/JSON/);
    expect(parseDocumentText('{}').ok).toBe(false);
  });

  it('makes safe file names', () => {
    expect(safeFileName('RC filter / v2?')).toBe('RC-filter-v2');
    expect(safeFileName('///')).toBe('circuit');
  });
});

import { createVoltageDividerDocument } from '@eee/circuit-engine';
import { describe, expect, it } from 'vitest';
import { LIMITS, parseSchematicDocument, schematicDocumentSchema } from './schematic';

describe('schematicDocumentSchema', () => {
  const { doc } = createVoltageDividerDocument();

  it('accepts a document produced by the editor, unchanged', () => {
    const result = parseSchematicDocument(JSON.parse(JSON.stringify(doc)));
    expect(result).toEqual({ ok: true, doc });
  });

  it('rejects a wrong schema version, with the location in the message', () => {
    const result = parseSchematicDocument({ ...doc, schemaVersion: 99 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('schemaVersion');
  });

  it('rejects an unknown component type', () => {
    const [id, first] = Object.entries(doc.components)[0]!;
    const bad = {
      ...doc,
      components: { ...doc.components, [id]: { ...first, type: 'flux_capacitor' } },
    };
    expect(schematicDocumentSchema.safeParse(bad).success).toBe(false);
  });

  it('rejects an item whose id does not match its key', () => {
    const [id, first] = Object.entries(doc.components)[0]!;
    const bad = { ...doc, components: { ...doc.components, [id]: { ...first, id: 'other' } } };
    expect(schematicDocumentSchema.safeParse(bad).success).toBe(false);
  });

  it('rejects non-finite or huge coordinates', () => {
    const [id, first] = Object.entries(doc.components)[0]!;
    for (const x of [Number.POSITIVE_INFINITY, LIMITS.coordinate + 1]) {
      const bad = {
        ...doc,
        components: { ...doc.components, [id]: { ...first, position: { x, y: 0 } } },
      };
      expect(schematicDocumentSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('rejects data that is not an object', () => {
    expect(parseSchematicDocument(null).ok).toBe(false);
    expect(parseSchematicDocument('circuit').ok).toBe(false);
  });
});

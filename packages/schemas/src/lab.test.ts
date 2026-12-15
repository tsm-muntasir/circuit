import { applyEdit, createBench } from '@eee/lab-core';
import type { BenchDocument, Edit } from '@eee/lab-core';
import { describe, expect, it } from 'vitest';
import {
  benchDocumentSchema,
  createLabSessionSchema,
  listLabSessionsQuerySchema,
  parseBenchDocument,
  saveLabDocumentSchema,
  updateLabSessionSchema,
} from './lab';

const NOW = '2026-12-14T00:00:00.000Z';

function bench(...edits: Edit[]): BenchDocument {
  let doc = createBench('doc-1', 'Test', NOW);
  for (const edit of edits) doc = applyEdit(doc, edit).doc;
  return doc;
}

const clone = (doc: BenchDocument): BenchDocument =>
  JSON.parse(JSON.stringify(doc)) as BenchDocument;

describe('bench document', () => {
  it('accepts a new bench and one with parts and instruments, and round-trips through JSON', () => {
    const doc = bench(
      { type: 'add', objectType: 'resistor', x: 10, y: 10 },
      { type: 'add', objectType: 'led', x: 30, y: 10 },
      { type: 'add', objectType: 'psu', x: -300, y: -200 },
    );
    expect(benchDocumentSchema.safeParse(bench()).success).toBe(true);
    expect(benchDocumentSchema.safeParse(doc).success).toBe(true);
    const parsed = parseBenchDocument(JSON.parse(JSON.stringify(doc)));
    expect(parsed.ok && parsed.doc).toEqual(doc);
  });

  it('refuses a part type that is not in the catalogue, and an instrument listed as a part', () => {
    const doc = clone(bench({ type: 'add', objectType: 'resistor', x: 0, y: 0 }));
    doc.parts[0]!.type = 'flux-capacitor';
    expect(benchDocumentSchema.safeParse(doc).success).toBe(false);
    const other = clone(bench({ type: 'add', objectType: 'resistor', x: 0, y: 0 }));
    other.parts[0]!.type = 'psu';
    expect(benchDocumentSchema.safeParse(other).success).toBe(false);
  });

  it('refuses a value that is not valid for the property, or a property the type does not have', () => {
    const doc = clone(bench({ type: 'add', objectType: 'resistor', x: 0, y: 0 }));
    doc.parts[0]!.params['resistance'] = -4;
    expect(benchDocumentSchema.safeParse(doc).success).toBe(false);
    const extra = clone(bench({ type: 'add', objectType: 'resistor', x: 0, y: 0 }));
    extra.parts[0]!.params['colour'] = 'red';
    expect(benchDocumentSchema.safeParse(extra).success).toBe(false);
  });

  it('refuses duplicate ids and duplicate references', () => {
    const doc = bench(
      { type: 'add', objectType: 'resistor', x: 0, y: 0 },
      { type: 'add', objectType: 'resistor', x: 20, y: 0 },
    );
    const sameId = clone(doc);
    sameId.parts[1]!.id = sameId.parts[0]!.id;
    expect(benchDocumentSchema.safeParse(sameId).success).toBe(false);
    const sameRef = clone(doc);
    sameRef.parts[1]!.ref = sameRef.parts[0]!.ref;
    expect(benchDocumentSchema.safeParse(sameRef).success).toBe(false);
  });

  it('refuses an unknown breadboard model, a position off the table, a bad rotation and a wrong version', () => {
    const model = clone(bench());
    model.boards[0]!.model = 'bb-9';
    expect(benchDocumentSchema.safeParse(model).success).toBe(false);
    const off = clone(bench());
    off.boards[0]!.x = 1e9;
    expect(benchDocumentSchema.safeParse(off).success).toBe(false);
    const spin = clone(bench()) as unknown as { boards: { rotation: number }[] };
    spin.boards[0]!.rotation = 45;
    expect(benchDocumentSchema.safeParse(spin).success).toBe(false);
    const old = clone(bench()) as unknown as { schemaVersion: number };
    old.schemaVersion = 0;
    expect(benchDocumentSchema.safeParse(old).success).toBe(false);
  });

  it('refuses non-finite numbers and unknown shapes', () => {
    const doc = clone(bench({ type: 'add', objectType: 'resistor', x: 0, y: 0 }));
    doc.parts[0]!.x = Number.NaN;
    expect(benchDocumentSchema.safeParse(doc).success).toBe(false);
    expect(benchDocumentSchema.safeParse(null).success).toBe(false);
    expect(benchDocumentSchema.safeParse('bench').success).toBe(false);
  });

  it('says in words what is wrong', () => {
    const doc = clone(bench());
    doc.boards[0]!.model = 'bb-9';
    const r = parseBenchDocument(doc);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/Unknown breadboard model/);
  });
});

describe('requests', () => {
  it('create: everything is optional, an experiment name is a slug', () => {
    expect(createLabSessionSchema.safeParse({}).success).toBe(true);
    expect(
      createLabSessionSchema.safeParse({ experimentSlug: 'ohms-law', mode: 'assessment' }).success,
    ).toBe(true);
    expect(createLabSessionSchema.safeParse({ experimentSlug: 'Ohm Law' }).success).toBe(false);
    expect(createLabSessionSchema.safeParse({ mode: 'exam' }).success).toBe(false);
    expect(createLabSessionSchema.safeParse({ extra: 1 }).success).toBe(false);
  });

  it('update needs a change', () => {
    expect(updateLabSessionSchema.safeParse({}).success).toBe(false);
    expect(updateLabSessionSchema.safeParse({ name: 'Ohm' }).success).toBe(true);
    expect(updateLabSessionSchema.safeParse({ name: '  ' }).success).toBe(false);
  });

  it('save carries a document', () => {
    expect(saveLabDocumentSchema.safeParse({ document: bench() }).success).toBe(true);
    expect(saveLabDocumentSchema.safeParse({}).success).toBe(false);
  });

  it('list query has defaults and limits', () => {
    expect(listLabSessionsQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(listLabSessionsQuerySchema.safeParse({ pageSize: '500' }).success).toBe(false);
    expect(listLabSessionsQuerySchema.safeParse({ status: 'done' }).success).toBe(false);
  });
});

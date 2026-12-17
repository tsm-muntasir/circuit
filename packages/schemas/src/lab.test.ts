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

describe('seatings and wires in a bench document', () => {
  const hole = (h: string, boardId = 'b1') => ({ kind: 'hole' as const, boardId, hole: h });

  function seated(): BenchDocument {
    let doc = bench({ type: 'add', objectType: 'resistor', x: -400, y: -300 });
    doc = applyEdit(doc, { type: 'seatPart', partId: 'p1', boardId: 'b1', hole: 't/10/c' }).doc;
    doc = applyEdit(doc, {
      type: 'addWire',
      a: hole('t/20/a'),
      b: hole('rp-top/5'),
      colour: 'red',
      route: [{ x: 1, y: 2 }],
    }).doc;
    return doc;
  }

  it('accepts a bench with a part in the holes and a wire, and round-trips it', () => {
    const doc = seated();
    expect(doc.parts[0]!.seating).toBeDefined();
    expect(doc.wires).toHaveLength(1);
    const parsed = parseBenchDocument(JSON.parse(JSON.stringify(doc)));
    expect(parsed.ok && parsed.doc).toEqual(doc);
  });

  it('still accepts a bench saved before the breadboard had seatings', () => {
    const old = clone(bench({ type: 'add', objectType: 'resistor', x: 0, y: -200 }));
    delete (old.parts[0] as { seating?: unknown }).seating;
    expect(benchDocumentSchema.safeParse(old).success).toBe(true);
  });

  const broken = (change: (doc: BenchDocument) => void): string => {
    const doc = clone(seated());
    change(doc);
    const r = parseBenchDocument(doc);
    return r.ok ? '' : r.error;
  };

  it('refuses a seating in a breadboard that is not there, or in a hole that is not', () => {
    expect(broken((d) => (d.parts[0]!.seating!.boardId = 'b9'))).toMatch(/no such breadboard/);
    expect(broken((d) => (d.parts[0]!.seating!.holes['A'] = 't/99/c'))).toMatch(/no such hole/);
  });

  it('refuses a part that is in a breadboard with some of its leads, or leads it does not have', () => {
    expect(broken((d) => delete d.parts[0]!.seating!.holes['B'])).toMatch(/all its leads or none/);
    expect(broken((d) => (d.parts[0]!.seating!.holes['Z'] = 't/1/a'))).toMatch(
      /all its leads or none/,
    );
  });

  it('refuses two things in one hole: two leads, or a lead and a wire', () => {
    expect(broken((d) => (d.parts[0]!.seating!.holes['B'] = 't/10/c'))).toMatch(/one hole/);
    expect(broken((d) => (d.wires[0]!.a = hole('t/10/c')))).toMatch(/one hole/);
  });

  it('refuses a part that cannot go in a breadboard being seated in one', () => {
    const doc = clone(bench({ type: 'add', objectType: 'battery-9v', x: 0, y: -200 }));
    (doc.parts[0] as { seating?: unknown }).seating = {
      boardId: 'b1',
      holes: { '+': 't/1/a', '-': 't/2/a' },
    };
    expect(parseBenchDocument(doc).ok).toBe(false);
  });

  it('refuses a wire with both ends loose, one too long, or one on a board that is not there', () => {
    expect(
      broken((d) => {
        d.wires[0]!.a = { kind: 'free', x: 0, y: 0 };
        d.wires[0]!.b = { kind: 'free', x: 5, y: 5 };
      }),
    ).toMatch(/one end in something/);
    expect(broken((d) => (d.wires[0]!.length = 400))).toMatch(/No wire is that long/);
    expect(broken((d) => (d.wires[0]!.a = hole('t/20/a', 'b9')))).toMatch(/no such breadboard/);
    expect(
      broken((d) => (d.wires[0]!.a = { kind: 'terminal', partId: 'p9', terminal: 'A' })),
    ).toMatch(/no such part/);
    expect(
      broken((d) => (d.wires[0]!.a = { kind: 'jack', instrumentId: 'i9', jack: 'POS' })),
    ).toMatch(/no such instrument/);
  });

  it('allows a wire with one end loose', () => {
    const doc = clone(seated());
    doc.wires[0]!.a = { kind: 'free', x: -20, y: -20 };
    expect(benchDocumentSchema.safeParse(doc).success).toBe(true);
  });
});

describe('bench document: instruments and their leads', () => {
  const withLead = (): BenchDocument =>
    bench(
      { type: 'add', objectType: 'psu', x: -300, y: -200 },
      {
        type: 'addWire',
        a: { kind: 'jack', instrumentId: 'i1', jack: 'POS' },
        b: { kind: 'hole', boardId: 'b1', hole: 't/10/a' },
        colour: 'red',
      },
    );

  it('accepts a lead from a socket to a hole, a clip on a lead, and the settings of an instrument', () => {
    let doc = withLead();
    expect(doc.wires[0]!.kind).toBe('banana');
    doc = applyEdit(doc, {
      type: 'setParam',
      target: { kind: 'instrument', id: 'i1' },
      key: 'voltage',
      value: 12,
    }).doc;
    expect(benchDocumentSchema.safeParse(doc).success).toBe(true);
    const clipped = bench(
      { type: 'add', objectType: 'dmm', x: -100, y: -200 },
      { type: 'add', objectType: 'resistor', x: 0, y: -100 },
      {
        type: 'addWire',
        a: { kind: 'jack', instrumentId: 'i1', jack: 'COM' },
        b: { kind: 'terminal', partId: 'p1', terminal: 'A' },
        colour: 'black',
      },
    );
    expect(clipped.wires[0]!.kind).toBe('alligator');
    expect(benchDocumentSchema.safeParse(clipped).success).toBe(true);
  });

  it('still accepts an instrument saved with an empty panel, as in the first release', () => {
    const doc = clone(bench({ type: 'add', objectType: 'dmm', x: 0, y: 0 }));
    doc.instruments[0]!.panel = {};
    expect(benchDocumentSchema.safeParse(doc).success).toBe(true);
  });

  it('refuses a setting the instrument does not have, or a value outside its range', () => {
    const doc = clone(withLead());
    doc.instruments[0]!.panel['voltage'] = 31;
    expect(benchDocumentSchema.safeParse(doc).success).toBe(false);
    const unknown = clone(withLead());
    unknown.instruments[0]!.panel['gain'] = 3;
    expect(benchDocumentSchema.safeParse(unknown).success).toBe(false);
    const meter = clone(bench({ type: 'add', objectType: 'dmm', x: 0, y: 0 }));
    meter.instruments[0]!.panel['mode'] = 'nope';
    expect(benchDocumentSchema.safeParse(meter).success).toBe(false);
  });

  it('refuses a lead on a socket or a lead that is not there, and a kind that its ends do not make', () => {
    const noSocket = clone(withLead());
    noSocket.wires[0]!.a = { kind: 'jack', instrumentId: 'i1', jack: 'NOPE' };
    expect(benchDocumentSchema.safeParse(noSocket).success).toBe(false);
    const noPart = clone(withLead());
    noPart.wires[0]!.b = { kind: 'terminal', partId: 'p9', terminal: 'A' };
    expect(benchDocumentSchema.safeParse(noPart).success).toBe(false);
    const noLead = clone(
      bench(
        { type: 'add', objectType: 'psu', x: -300, y: -200 },
        { type: 'add', objectType: 'resistor', x: 0, y: -100 },
        {
          type: 'addWire',
          a: { kind: 'jack', instrumentId: 'i1', jack: 'POS' },
          b: { kind: 'terminal', partId: 'p1', terminal: 'A' },
          colour: 'red',
        },
      ),
    );
    (noLead.wires[0]!.b as { terminal: string }).terminal = 'Z';
    expect(benchDocumentSchema.safeParse(noLead).success).toBe(false);
    const kind = clone(withLead());
    kind.wires[0]!.kind = 'mm';
    expect(benchDocumentSchema.safeParse(kind).success).toBe(false);
  });

  it('allows a lead up to 1.5 m and a jumper only to 30 cm', () => {
    const lead = clone(withLead());
    lead.wires[0]!.length = 1500;
    expect(benchDocumentSchema.safeParse(lead).success).toBe(true);
    lead.wires[0]!.length = 1600;
    expect(benchDocumentSchema.safeParse(lead).success).toBe(false);
  });
});

describe('bench document: the experiment it belongs to', () => {
  const started = (): BenchDocument =>
    bench(
      { type: 'setExperiment', slug: 'ohms-law' },
      {
        type: 'record',
        observation: { task: 'v1', value: 3, text: '3.00', unit: 'V', instrument: 'DMM1' },
      },
      { type: 'setAnswer', id: 'q1', text: 'It is linear.' },
      { type: 'setConclusion', text: 'V = IR holds.' },
    );

  it('accepts the state of an experiment and round-trips it, and a bench without one', () => {
    const doc = started();
    expect(benchDocumentSchema.safeParse(doc).success).toBe(true);
    const parsed = parseBenchDocument(JSON.parse(JSON.stringify(doc)));
    expect(parsed.ok && parsed.doc).toEqual(doc);
    expect(benchDocumentSchema.safeParse(bench()).success).toBe(true);
  });

  it('refuses a task read twice, a reading that is not a number, and a conclusion that is too long', () => {
    const twice = clone(started());
    twice.experiment!.records.push({ ...twice.experiment!.records[0]! });
    expect(benchDocumentSchema.safeParse(twice).success).toBe(false);
    const nan = clone(started());
    (nan.experiment!.records[0] as { value: unknown }).value = 'three';
    expect(benchDocumentSchema.safeParse(nan).success).toBe(false);
    const long = clone(started());
    long.experiment!.conclusion = 'x'.repeat(4001);
    expect(benchDocumentSchema.safeParse(long).success).toBe(false);
  });
});

describe('what an assessment adds to the bench document', () => {
  const withExperiment = (extra: Record<string, unknown>) => {
    const doc = clone(bench({ type: 'add', objectType: 'resistor', x: 0, y: 0 }));
    return {
      ...doc,
      experiment: { slug: 'ohms-law', records: [], answers: {}, conclusion: '', ...extra },
    };
  };

  it('takes the mistakes that were noted and the result that was handed in', () => {
    const doc = withExperiment({
      mistakes: { 'SHORT_CIRCUIT:instrument-i1': 1 },
      submission: { at: '2026-12-17T10:00:00.000Z', score: 71.5, max: 100 },
    });
    expect(benchDocumentSchema.safeParse(doc).success).toBe(true);
  });

  it('refuses a score above the most there is, and a mistake with no name', () => {
    expect(
      benchDocumentSchema.safeParse(
        withExperiment({ submission: { at: 'x', score: 101, max: 100 } }),
      ).success,
    ).toBe(false);
    expect(benchDocumentSchema.safeParse(withExperiment({ mistakes: { '': 1 } })).success).toBe(
      false,
    );
  });
});

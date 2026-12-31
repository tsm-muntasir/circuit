import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CATALOGUE, PART_TYPES, INSTRUMENT_TYPES, checkParam, objectDef } from './catalogue.ts';
import {
  MAX_PARTS,
  TABLE,
  allRefs,
  applyEdit,
  MIN_VIEW,
  boundsOfRef,
  contentRect,
  createBench,
  findObject,
  hitTest,
  objectsInRect,
} from './document.ts';
import type { BenchDocument, Edit, ObjectRef, Seat } from './document.ts';
import { PITCH } from './geometry.ts';

const NOW = '2026-12-14T00:00:00.000Z';
const fresh = (): BenchDocument => createBench('doc-1', 'Test bench', NOW);

function apply(doc: BenchDocument, edit: Edit): BenchDocument {
  const r = applyEdit(doc, edit);
  assert.equal(r.error, undefined, `${edit.type}: ${r.error}`);
  return r.doc;
}

function addPart(
  doc: BenchDocument,
  type: string,
  x: number,
  y: number,
): { doc: BenchDocument; ref: ObjectRef } {
  const r = applyEdit(doc, { type: 'add', objectType: type, x, y });
  assert.equal(r.error, undefined);
  return { doc: r.doc, ref: r.created[0]! };
}

describe('the catalogue', () => {
  it('has a definition for every listed type and no other', () => {
    const listed = [...PART_TYPES, ...INSTRUMENT_TYPES].sort();
    assert.deepEqual(CATALOGUE.map((d) => d.type).sort(), listed);
  });

  it('keeps leads of parts on the 0.1 inch pitch, so they can seat in holes later', () => {
    for (const def of CATALOGUE.filter((d) => d.kind === 'part')) {
      const xs = def.terminals.map((t) => t.at.x);
      const dx = xs.map((x) => Math.abs(x - xs[0]!));
      for (const d of dx) {
        const pitches = d / PITCH;
        // Half-pitch offsets are the two leads of a radial part, 1 pitch apart in total.
        assert.ok(Math.abs(pitches * 2 - Math.round(pitches * 2)) < 1e-9, `${def.type} ${d}`);
      }
    }
  });

  it('makes a DIP straddle the centre gap: rows 0.3 inch apart, pin 1 at the notch end', () => {
    const dip = objectDef('ic-dip8')!;
    assert.equal(dip.terminals.length, 8);
    const rows = new Set(dip.terminals.map((t) => t.at.y));
    assert.equal(rows.size, 2);
    const [a, b] = [...rows] as [number, number];
    assert.ok(Math.abs(Math.abs(a - b) - 3 * PITCH) < 1e-9);
    const pin1 = dip.terminals.find((t) => t.name === '1')!;
    const pin8 = dip.terminals.find((t) => t.name === '8')!;
    assert.ok(pin1.at.x < 0 && pin8.at.x < 0, 'pins 1 and 8 are at the notch end');
    assert.ok(pin1.at.y > 0 && pin8.at.y < 0);
  });

  it('checks property values against their definitions', () => {
    const r = objectDef('resistor')!;
    assert.equal(checkParam(r, 'resistance', 4700), 4700);
    assert.equal(checkParam(r, 'resistance', -1), undefined);
    assert.equal(checkParam(r, 'resistance', Number.NaN), undefined);
    assert.equal(checkParam(r, 'resistance', '4700'), undefined);
    assert.equal(checkParam(r, 'nope', 1), undefined);
    assert.equal(checkParam(objectDef('led')!, 'colour', 'blue'), 'blue');
    assert.equal(checkParam(objectDef('led')!, 'colour', 'purple'), undefined);
    assert.equal(checkParam(objectDef('switch')!, 'closed', true), true);
    assert.equal(checkParam(objectDef('switch')!, 'closed', 1), undefined);
  });
});

describe('a new bench', () => {
  it('has the table and one full-size breadboard, and nothing else', () => {
    const d = fresh();
    assert.equal(d.boards.length, 1);
    assert.equal(d.boards[0]!.model, 'bb-830');
    assert.deepEqual([d.parts, d.instruments, d.wires], [[], [], []]);
    assert.equal(d.schemaVersion, 1);
  });
});

describe('edits', () => {
  it('add a part with the next reference and default values', () => {
    let d = fresh();
    d = addPart(d, 'resistor', 0, 0).doc;
    d = addPart(d, 'resistor', 20, 0).doc;
    d = addPart(d, 'led', 40, 0).doc;
    assert.deepEqual(
      d.parts.map((p) => p.ref),
      ['R1', 'R2', 'D1'],
    );
    assert.equal(d.parts[0]!.params['resistance'], 1000);
    assert.deepEqual(new Set(d.parts.map((p) => p.id)).size, 3);
  });

  it('reuse a reference freed by a delete, and never an id of a live object', () => {
    let d = fresh();
    const a = addPart(d, 'resistor', 0, 0);
    const b = addPart(a.doc, 'resistor', 10, 0);
    d = apply(b.doc, { type: 'delete', targets: [a.ref] });
    const c = addPart(d, 'resistor', 20, 0);
    assert.equal(c.doc.parts.find((p) => p.id === c.ref.id)!.ref, 'R1');
    assert.notEqual(c.ref.id, b.ref.id);
  });

  it('put instruments in their own list', () => {
    const r = applyEdit(fresh(), { type: 'add', objectType: 'psu', x: -300, y: -200 });
    assert.equal(r.doc.instruments.length, 1);
    assert.equal(r.doc.instruments[0]!.ref, 'PSU1');
    assert.equal(r.created[0]!.kind, 'instrument');
  });

  it('refuse an unknown type without changing anything', () => {
    const d = fresh();
    const r = applyEdit(d, { type: 'add', objectType: 'flux-capacitor', x: 0, y: 0 });
    assert.equal(r.error, 'unknown-type');
    assert.equal(r.doc, d);
  });

  it('keep every object on the table', () => {
    const r = addPart(fresh(), 'resistor', 5000, -5000);
    const p = r.doc.parts[0]!;
    assert.equal(p.x, TABLE.x + TABLE.w);
    assert.equal(p.y, TABLE.y);
    const moved = apply(r.doc, { type: 'move', targets: [r.ref], dx: 99999, dy: 99999 });
    assert.equal(moved.parts[0]!.x, TABLE.x + TABLE.w);
    assert.equal(moved.parts[0]!.y, TABLE.y + TABLE.h);
  });

  it('move a group by the same offset', () => {
    let d = fresh();
    const a = addPart(d, 'resistor', 0, -200);
    const b = addPart(a.doc, 'led', 30, -190);
    d = apply(b.doc, { type: 'move', targets: [a.ref, b.ref], dx: 5, dy: -5 });
    assert.deepEqual(
      d.parts.map((p) => [p.x, p.y]),
      [
        [5, -205],
        [35, -195],
      ],
    );
  });

  it('rotate in quarter turns about each object, either way', () => {
    const a = addPart(fresh(), 'resistor', 0, 0);
    let d = apply(a.doc, { type: 'rotate', targets: [a.ref], delta: 90 });
    assert.equal(d.parts[0]!.rotation, 90);
    d = apply(d, { type: 'rotate', targets: [a.ref], delta: -180 });
    assert.equal(d.parts[0]!.rotation, 270);
    assert.deepEqual([d.parts[0]!.x, d.parts[0]!.y], [0, 0]);
  });

  it('delete only what is named', () => {
    const a = addPart(fresh(), 'resistor', 0, 0);
    const b = addPart(a.doc, 'led', 20, 0);
    const d = apply(b.doc, { type: 'delete', targets: [a.ref] });
    assert.deepEqual(
      d.parts.map((p) => p.ref),
      ['D1'],
    );
    assert.equal(d.boards.length, 1);
  });

  it('duplicate with the values, at an offset, and select the copies', () => {
    const a = addPart(fresh(), 'resistor', 0, 0);
    const edited = apply(a.doc, { type: 'setParam', target: a.ref, key: 'resistance', value: 220 });
    const r = applyEdit(edited, { type: 'duplicate', targets: [a.ref], dx: 10, dy: 10 });
    assert.equal(r.doc.parts.length, 2);
    const copy = r.doc.parts.find((p) => p.id === r.created[0]!.id)!;
    assert.equal(copy.params['resistance'], 220);
    assert.equal(copy.ref, 'R2');
    assert.deepEqual([copy.x, copy.y], [10, 10]);
  });

  it('set a property only to a valid value', () => {
    const a = addPart(fresh(), 'resistor', 0, 0);
    const bad = applyEdit(a.doc, { type: 'setParam', target: a.ref, key: 'resistance', value: -5 });
    assert.equal(bad.error, 'bad-value');
    assert.equal(bad.doc, a.doc);
    const good = apply(a.doc, { type: 'setParam', target: a.ref, key: 'resistance', value: 4700 });
    assert.equal(good.parts[0]!.params['resistance'], 4700);
  });

  it('rename a reference only to a free, single-word name', () => {
    const a = addPart(fresh(), 'resistor', 0, 0);
    const b = addPart(a.doc, 'resistor', 20, 0);
    assert.equal(
      applyEdit(b.doc, { type: 'setRef', target: b.ref, ref: 'R1' }).error,
      'duplicate-reference',
    );
    assert.equal(
      applyEdit(b.doc, { type: 'setRef', target: b.ref, ref: '' }).error,
      'bad-reference',
    );
    assert.equal(
      applyEdit(b.doc, { type: 'setRef', target: b.ref, ref: 'R 3' }).error,
      'bad-reference',
    );
    assert.equal(applyEdit(b.doc, { type: 'setRef', target: b.ref, ref: 'R1' }).doc, b.doc);
    const same = applyEdit(b.doc, { type: 'setRef', target: b.ref, ref: 'R2' });
    assert.equal(same.error, undefined);
    assert.equal(
      apply(b.doc, { type: 'setRef', target: b.ref, ref: 'RLOAD' }).parts[1]!.ref,
      'RLOAD',
    );
  });

  it('limit the number of parts', () => {
    let d = fresh();
    for (let i = 0; i < MAX_PARTS; i += 1)
      d = apply(d, { type: 'add', objectType: 'resistor', x: i % 100, y: 0 });
    assert.equal(
      applyEdit(d, { type: 'add', objectType: 'resistor', x: 0, y: 0 }).error,
      'too-many-parts',
    );
  });

  it('change a board model, and refuse an unknown one', () => {
    const d = apply(fresh(), { type: 'setBoardModel', id: 'b1', model: 'bb-830-split' });
    assert.equal(d.boards[0]!.model, 'bb-830-split');
    assert.equal(
      applyEdit(d, { type: 'setBoardModel', id: 'b1', model: 'bb-9' }).error,
      'unknown-model',
    );
    assert.equal(
      applyEdit(d, { type: 'setBoardModel', id: 'zz', model: 'bb-400' }).error,
      'unknown-object',
    );
  });

  it('rename the bench and reset it to the start', () => {
    const a = addPart(fresh(), 'resistor', 0, 0);
    const named = apply(a.doc, { type: 'rename', name: '  Ohm  ' });
    assert.equal(named.meta.name, 'Ohm');
    assert.equal(applyEdit(named, { type: 'rename', name: '   ' }).error, 'bad-value');
    const reset = apply(named, { type: 'reset', id: 'doc-2', now: NOW });
    assert.equal(reset.parts.length, 0);
    assert.equal(reset.id, 'doc-2');
    assert.equal(reset.meta.name, 'Ohm');
  });

  it('are pure: the document passed in is never changed', () => {
    const d = fresh();
    const snapshot = JSON.stringify(d);
    applyEdit(d, { type: 'add', objectType: 'resistor', x: 1, y: 1 });
    applyEdit(d, { type: 'delete', targets: [{ kind: 'board', id: 'b1' }] });
    assert.equal(JSON.stringify(d), snapshot);
  });
});

describe('finding objects', () => {
  it('hits the top-most object: a part on the board before the board', () => {
    const a = addPart(fresh(), 'resistor', 0, 40);
    const part = a.doc.parts[0]!;
    assert.deepEqual(hitTest(a.doc, { x: part.x, y: part.y }), a.ref);
    assert.deepEqual(hitTest(a.doc, { x: part.x + 60, y: part.y }), { kind: 'board', id: 'b1' });
    assert.equal(hitTest(a.doc, { x: 500, y: 300 }), undefined);
  });

  it('uses the rotated box', () => {
    const a = addPart(fresh(), 'resistor', 300, 300);
    // The resistor is 14 wide and 3.4 tall. Turned, it is 3.4 wide and 14 tall.
    assert.deepEqual(hitTest(a.doc, { x: 300, y: 306 }), undefined);
    const turned = apply(a.doc, { type: 'rotate', targets: [a.ref], delta: 90 });
    assert.deepEqual(hitTest(turned, { x: 300, y: 306 }), a.ref);
    const box = boundsOfRef(turned, a.ref)!;
    assert.ok(Math.abs(box.w - 3.4) < 1e-9 && Math.abs(box.h - 14) < 1e-9);
  });

  it('finds the objects a rectangle meets', () => {
    const a = addPart(fresh(), 'resistor', -300, -200);
    const b = addPart(a.doc, 'led', -280, -200);
    const found = objectsInRect(b.doc, { x: -310, y: -210, w: 40, h: 20 });
    assert.equal(found.length, 2);
    assert.ok(allRefs(b.doc).length === 3);
    assert.deepEqual(objectsInRect(b.doc, { x: 100, y: 100, w: 5, h: 5 }), []);
    assert.ok(findObject(b.doc, a.ref) !== undefined);
  });
});

describe('leads from the instruments', () => {
  const jack = (instrumentId: string, name: string) =>
    ({ kind: 'jack', instrumentId, jack: name }) as const;
  const hole = (h: string) => ({ kind: 'hole', boardId: 'b1', hole: h }) as const;

  function withInstruments(): BenchDocument {
    let doc = fresh();
    doc = apply(doc, { type: 'add', objectType: 'psu', x: -300, y: -200 });
    doc = apply(doc, { type: 'add', objectType: 'dmm', x: -100, y: -200 });
    return doc;
  }

  it('a lead from a jack to a hole is a banana lead, taken from the long leads', () => {
    const doc = apply(withInstruments(), {
      type: 'addWire',
      a: jack('i1', 'POS'),
      b: hole('t/10/a'),
      colour: 'red',
    });
    assert.equal(doc.wires[0]!.kind, 'banana');
    assert.ok([250, 500, 750, 1000, 1500].includes(doc.wires[0]!.length));
  });

  it('a clip on a lead is an alligator lead, and any number of clips can be on one lead', () => {
    let doc = withInstruments();
    doc = apply(doc, { type: 'add', objectType: 'resistor', x: 0, y: -100 });
    for (const colour of ['red', 'black'] as const)
      doc = apply(doc, {
        type: 'addWire',
        a: jack('i2', 'VOHM'),
        b: { kind: 'terminal', partId: 'p1', terminal: 'A' },
        colour,
      });
    assert.deepEqual(
      doc.wires.map((w) => w.kind),
      ['alligator', 'alligator'],
    );
  });

  it('two plugs can be in one binding post, and a hole still takes one pin', () => {
    let doc = withInstruments();
    doc = apply(doc, { type: 'addWire', a: jack('i1', 'POS'), b: hole('t/10/a'), colour: 'red' });
    doc = apply(doc, { type: 'addWire', a: jack('i1', 'POS'), b: hole('t/11/a'), colour: 'red' });
    assert.equal(doc.wires.length, 2);
    assert.equal(
      applyEdit(doc, { type: 'addWire', a: jack('i1', 'NEG'), b: hole('t/10/a'), colour: 'black' })
        .error,
      'hole-occupied',
    );
  });

  it('refuses a socket the instrument does not have, a part that is not there, and a lead from a socket to itself', () => {
    const doc = withInstruments();
    const add = (a: Seat, b: Seat) =>
      applyEdit(doc, { type: 'addWire', a, b, colour: 'red' }).error;
    assert.equal(add(jack('i1', 'NOPE'), hole('t/10/a')), 'bad-seat');
    assert.equal(add(jack('i9', 'POS'), hole('t/10/a')), 'bad-seat');
    assert.equal(
      add({ kind: 'terminal', partId: 'p9', terminal: 'A' }, hole('t/10/a')),
      'bad-seat',
    );
    assert.equal(add(jack('i1', 'POS'), jack('i1', 'POS')), 'same-hole');
  });

  it('moving an instrument further from its lead takes a longer lead when it must', () => {
    let doc = withInstruments();
    doc = apply(doc, { type: 'addWire', a: jack('i1', 'POS'), b: hole('t/10/a'), colour: 'red' });
    const before = doc.wires[0]!.length;
    const moved = apply(doc, {
      type: 'move',
      targets: [{ kind: 'instrument', id: 'i1' }],
      dx: -250,
      dy: -100,
    });
    assert.ok(moved.wires[0]!.length >= before);
  });

  it('deleting an instrument frees the end of its lead, which then is a plain lead with a loose tip', () => {
    let doc = withInstruments();
    doc = apply(doc, { type: 'addWire', a: jack('i1', 'POS'), b: hole('t/10/a'), colour: 'red' });
    doc = apply(doc, { type: 'delete', targets: [{ kind: 'instrument', id: 'i1' }] });
    assert.equal(doc.wires[0]!.a.kind, 'free');
    assert.equal(doc.wires[0]!.kind, 'mm');
  });

  it('puts the panel of an instrument at its defaults, and changes one setting at a time', () => {
    let doc = withInstruments();
    assert.deepEqual(doc.instruments[0]!.panel, {
      power: false,
      output: false,
      protect: false,
      tripped: false,
      voltage: 5,
      currentLimit: 1,
    });
    doc = apply(doc, {
      type: 'setParam',
      target: { kind: 'instrument', id: 'i1' },
      key: 'voltage',
      value: 12,
    });
    assert.equal(doc.instruments[0]!.panel['voltage'], 12);
    for (const [key, value] of [
      ['voltage', 31],
      ['currentLimit', -1],
      ['power', 'yes'],
      ['nope', 1],
    ] as const)
      assert.equal(
        applyEdit(doc, { type: 'setParam', target: { kind: 'instrument', id: 'i1' }, key, value })
          .error,
        'bad-value',
        key,
      );
    assert.equal(
      applyEdit(doc, {
        type: 'setParam',
        target: { kind: 'instrument', id: 'i9' },
        key: 'voltage',
        value: 1,
      }).error,
      'unknown-object',
    );
    doc = apply(doc, {
      type: 'setParam',
      target: { kind: 'instrument', id: 'i2' },
      key: 'mode',
      value: 'ohm',
    });
    assert.equal(doc.instruments[1]!.panel['mode'], 'ohm');
    assert.equal(
      applyEdit(doc, {
        type: 'setParam',
        target: { kind: 'instrument', id: 'i2' },
        key: 'mode',
        value: 'nope',
      }).error,
      'bad-value',
    );
  });
});

describe('the experiment a bench belongs to', () => {
  const obs = (task: string, value = 1.5) => ({
    task,
    value,
    text: '1.50',
    unit: 'V',
    instrument: 'DMM1',
  });

  it('starts empty, keeps one reading for each task, and can be cleared and set to nothing', () => {
    let doc = apply(fresh(), { type: 'setExperiment', slug: 'ohms-law' });
    assert.deepEqual(doc.experiment, {
      slug: 'ohms-law',
      records: [],
      answers: {},
      conclusion: '',
    });
    assert.equal(doc.meta.experiment, 'ohms-law');
    doc = apply(doc, { type: 'record', observation: obs('v1', 1) });
    doc = apply(doc, { type: 'record', observation: obs('v2', 2) });
    doc = apply(doc, { type: 'record', observation: obs('v1', 3) });
    assert.deepEqual(
      doc.experiment!.records.map((r) => [r.task, r.value]),
      [
        ['v2', 2],
        ['v1', 3],
      ],
    );
    doc = apply(doc, { type: 'clearRecord', task: 'v2' });
    assert.equal(doc.experiment!.records.length, 1);
    doc = apply(doc, { type: 'setAnswer', id: 'q1', text: 'Because it is.' });
    doc = apply(doc, { type: 'setConclusion', text: 'V = IR.' });
    assert.equal(doc.experiment!.answers['q1'], 'Because it is.');
    assert.equal(doc.experiment!.conclusion, 'V = IR.');
    doc = apply(doc, { type: 'setExperiment', slug: null });
    assert.equal(doc.experiment, undefined);
    assert.equal(doc.meta.experiment, undefined);
  });

  it('refuses what is not a reading, or an answer with no experiment to belong to', () => {
    const none = fresh();
    for (const edit of [
      { type: 'record', observation: obs('v1') },
      { type: 'clearRecord', task: 'v1' },
      { type: 'setAnswer', id: 'q', text: 'x' },
      { type: 'setConclusion', text: 'x' },
    ] as const)
      assert.equal(applyEdit(none, edit).error, 'bad-value', edit.type);
    const doc = apply(fresh(), { type: 'setExperiment', slug: 'x' });
    assert.equal(
      applyEdit(doc, { type: 'record', observation: obs('v', Infinity) }).error,
      'bad-value',
    );
    assert.equal(
      applyEdit(doc, { type: 'record', observation: { ...obs('v'), text: 'x'.repeat(41) } }).error,
      'bad-value',
    );
    assert.equal(applyEdit(doc, { type: 'record', observation: obs('') }).error, 'bad-value');
    assert.equal(
      applyEdit(doc, { type: 'setAnswer', id: 'q', text: 'x'.repeat(2001) }).error,
      'bad-value',
    );
    assert.equal(
      applyEdit(doc, { type: 'setConclusion', text: 'x'.repeat(4001) }).error,
      'bad-value',
    );
    assert.equal(applyEdit(doc, { type: 'setExperiment', slug: '' }).error, 'bad-value');
  });

  it('holds at most 200 readings and 50 answers', () => {
    let doc = apply(fresh(), { type: 'setExperiment', slug: 'x' });
    for (let i = 0; i < 200; i += 1)
      doc = apply(doc, { type: 'record', observation: obs(`t${i}`) });
    assert.equal(
      applyEdit(doc, { type: 'record', observation: obs('one-more') }).error,
      'bad-value',
    );
    // Recording an old task again is a replacement, not one more.
    assert.equal(applyEdit(doc, { type: 'record', observation: obs('t5', 9) }).error, undefined);
    for (let i = 0; i < 50; i += 1) doc = apply(doc, { type: 'setAnswer', id: `q${i}`, text: 'a' });
    assert.equal(applyEdit(doc, { type: 'setAnswer', id: 'extra', text: 'a' }).error, 'bad-value');
    assert.equal(applyEdit(doc, { type: 'setAnswer', id: 'q3', text: 'b' }).error, undefined);
  });
});

describe('lining objects up', () => {
  // Positions are whole pitches, because a part put on the bench lands on the half-pitch grid.
  const X = [-50 * PITCH, 10 * PITCH, 80 * PITCH];
  const Y = [15 * PITCH, -25 * PITCH, 50 * PITCH];
  const three = (): { doc: BenchDocument; refs: ObjectRef[] } => {
    let doc = fresh();
    const refs: ObjectRef[] = [];
    for (let i = 0; i < 3; i += 1) {
      const r = applyEdit(doc, { type: 'add', objectType: 'resistor', x: X[i]!, y: Y[i]! });
      doc = r.doc;
      refs.push(r.created[0]!);
    }
    return { doc, refs };
  };
  const round = (v: number): number => Math.round(v * 1e6) / 1e6;
  const xs = (doc: BenchDocument) => doc.parts.map((p) => round(p.x));
  const ys = (doc: BenchDocument) => doc.parts.map((p) => round(p.y));
  const same = (v: number): number[] => [round(v), round(v), round(v)];

  it('starts from the positions it was given', () => {
    const { doc } = three();
    assert.deepEqual(xs(doc), X.map(round));
    assert.deepEqual(ys(doc), Y.map(round));
  });

  it('left and right put every centre at the smallest and the largest x', () => {
    const { doc, refs } = three();
    assert.deepEqual(xs(apply(doc, { type: 'align', targets: refs, how: 'left' })), same(-127));
    assert.deepEqual(xs(apply(doc, { type: 'align', targets: refs, how: 'right' })), same(203.2));
  });

  it('top, bottom and the centres work the same way on y and on the middle of the group', () => {
    const { doc, refs } = three();
    assert.deepEqual(ys(apply(doc, { type: 'align', targets: refs, how: 'top' })), same(-63.5));
    assert.deepEqual(ys(apply(doc, { type: 'align', targets: refs, how: 'bottom' })), same(127));
    // The middle of -127 and 203.2 is 38.1. The middle of -63.5 and 127 is 31.75.
    assert.deepEqual(xs(apply(doc, { type: 'align', targets: refs, how: 'centre-x' })), same(38.1));
    assert.deepEqual(
      ys(apply(doc, { type: 'align', targets: refs, how: 'centre-y' })),
      same(31.75),
    );
  });

  it('spreading keeps the two outermost where they are and puts the one between at the middle', () => {
    const { doc, refs } = three();
    // x of the three is -127, 25.4 and 203.2, so the middle one goes to 38.1. The list is not in bench order.
    const spread = apply(doc, {
      type: 'align',
      targets: [refs[2]!, refs[0]!, refs[1]!],
      how: 'spread-x',
    });
    assert.deepEqual(xs(spread), [-127, 38.1, 203.2]);
    assert.deepEqual(ys(spread), ys(doc), 'y is untouched');
  });

  it('only moves the objects named, and wires in the list are ignored', () => {
    const { doc, refs } = three();
    const out = apply(doc, { type: 'align', targets: [refs[0]!, refs[1]!], how: 'right' });
    assert.deepEqual(xs(out), [25.4, 25.4, 203.2]);
    const withWire: ObjectRef[] = [...refs.slice(0, 2), { kind: 'wire', id: 'w9' }];
    assert.deepEqual(
      xs(apply(doc, { type: 'align', targets: withWire, how: 'right' })),
      [25.4, 25.4, 203.2],
    );
  });

  it('refuses a group too small to line up, and an object that is not there', () => {
    const { doc, refs } = three();
    const error = (targets: ObjectRef[], how: 'left' | 'spread-x') =>
      applyEdit(doc, { type: 'align', targets, how }).error;
    assert.equal(error([refs[0]!], 'left'), 'bad-value');
    assert.equal(error([refs[0]!, refs[1]!], 'spread-x'), 'bad-value');
    assert.equal(error([refs[0]!, { kind: 'part', id: 'p99' }], 'left'), 'unknown-object');
  });
});

describe('the part of the table that is shown when the bench is fitted', () => {
  it('is the board with a margin, and never smaller than the least view, on a new bench', () => {
    const r = contentRect(fresh());
    assert.equal(r.w, MIN_VIEW.w);
    assert.equal(r.h, MIN_VIEW.h);
    // The board is 167.64 by 55.88 mm at (0, 38.1): its middle is the middle of the view.
    assert.ok(Math.abs(r.x + r.w / 2 - 0) < 1e-9);
    assert.ok(Math.abs(r.y + r.h / 2 - 38.1) < 1e-9);
  });

  it('grows to take in an instrument that is far from the board, with the margin round it', () => {
    const doc = apply(fresh(), { type: 'add', objectType: 'psu', x: -400, y: -250 });
    const r = contentRect(doc);
    // The supply is 230 by 105 mm, so its left edge is at -515 and the board's right edge at 83.82.
    assert.ok(r.x <= -515 - 30 + 1e-9);
    assert.ok(r.x + r.w >= 83.82 + 30 - 1e-9);
    assert.ok(r.y <= -250 - 52.5 - 30 + 1e-9);
  });

  it('stays on the table', () => {
    const doc = apply(fresh(), { type: 'add', objectType: 'psu', x: -590, y: -340 });
    const r = contentRect(doc);
    assert.ok(r.x >= TABLE.x && r.y >= TABLE.y);
    assert.ok(r.x + r.w <= TABLE.x + TABLE.w && r.y + r.h <= TABLE.y + TABLE.h);
  });
});

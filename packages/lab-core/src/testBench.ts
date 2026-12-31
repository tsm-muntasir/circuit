import assert from 'node:assert/strict';
import type { InstrumentType } from './catalogue.ts';
import { applyEdit, createBench } from './document.ts';
import type { BenchDocument, Edit, Seat } from './document.ts';
import { simulate } from './simulate.ts';
import { parseSeatLabel } from './labels.ts';

/** A bench built the way a person does it, for the tests: parts into holes, leads from the jacks of the instruments to holes. */

const NOW = '2026-12-15T00:00:00.000Z';

export function apply(doc: BenchDocument, edit: Edit): BenchDocument {
  const r = applyEdit(doc, edit);
  assert.equal(r.error, undefined, `${edit.type}: ${r.error}`);
  return r.doc;
}

export type Panel = Record<string, number | boolean | string>;

/** A bench built the way a person does it: parts into holes, leads from the jacks of the instruments to holes. */
export class Bench {
  doc = createBench('b', 'Test', NOW);

  hole(label: string): Seat {
    const seat = parseSeatLabel(this.doc, label);
    assert.ok(seat, `no hole ${label}`);
    return seat;
  }

  part(type: string, at: string, params: Panel = {}): string {
    this.doc = apply(this.doc, { type: 'add', objectType: type, x: -500, y: -300 });
    const id = this.doc.parts.at(-1)!.id;
    for (const [key, value] of Object.entries(params))
      this.doc = apply(this.doc, { type: 'setParam', target: { kind: 'part', id }, key, value });
    const seat = this.hole(at);
    assert.equal(seat.kind, 'hole');
    if (seat.kind === 'hole')
      this.doc = apply(this.doc, {
        type: 'seatPart',
        partId: id,
        boardId: seat.boardId,
        hole: seat.hole,
      });
    assert.ok(this.doc.parts.find((p) => p.id === id)!.seating, `${type} did not seat at ${at}`);
    return id;
  }

  /** A part left on the table, not in the breadboard: a transformer, which is joined up with leads. Returns its reference. */
  loose(type: string, params: Panel = {}, x = -500, y = 150): string {
    this.doc = apply(this.doc, { type: 'add', objectType: type, x, y });
    const part = this.doc.parts.at(-1)!;
    for (const [key, value] of Object.entries(params))
      this.doc = apply(this.doc, {
        type: 'setParam',
        target: { kind: 'part', id: part.id },
        key,
        value,
      });
    return part.ref;
  }

  /** A lead between two places by their names on the bench: `T1.S1`, `MAINS1.L`, `a5`. */
  connect(from: string, to: string, colour: 'red' | 'black' | 'green' = 'red'): void {
    const a = parseSeatLabel(this.doc, from);
    const b = parseSeatLabel(this.doc, to);
    assert.ok(a && b, `${from} or ${to} is not a place`);
    this.doc = apply(this.doc, { type: 'addWire', a, b, colour });
  }

  instrument(type: InstrumentType, x: number, panel: Panel = {}): string {
    this.doc = apply(this.doc, { type: 'add', objectType: type, x, y: -250 });
    const id = this.doc.instruments.at(-1)!.id;
    for (const [key, value] of Object.entries(panel)) this.set('instrument', id, key, value);
    return id;
  }

  psu(panel: Panel = {}): string {
    return this.instrument('psu', -400, { power: true, output: true, ...panel });
  }
  dmm(panel: Panel = {}): string {
    return this.instrument('dmm', -150, panel);
  }
  scope(panel: Panel = {}): string {
    return this.instrument('scope', 150, panel);
  }
  fgen(panel: Panel = {}): string {
    return this.instrument('fgen', 450, { output: true, ...panel });
  }

  avm(panel: Panel = {}): string {
    return this.instrument('avm', -250, panel);
  }
  aam(panel: Panel = {}): string {
    return this.instrument('aam', -50, panel);
  }
  lcr(panel: Panel = {}): string {
    return this.instrument('lcr', 250, panel);
  }
  la(panel: Panel = {}): string {
    return this.instrument('la', 350, panel);
  }

  mains(panel: Panel = {}): string {
    return this.instrument('mains', -500, { output: true, ...panel });
  }

  lead(instrumentId: string, jack: string, to: string): void {
    this.doc = apply(this.doc, {
      type: 'addWire',
      a: { kind: 'jack', instrumentId, jack },
      b: this.hole(to),
      colour: /COM|NEG|G$|GND/.test(jack) ? 'black' : 'red',
    });
  }

  jumper(a: string, b: string): void {
    this.doc = apply(this.doc, {
      type: 'addWire',
      a: this.hole(a),
      b: this.hole(b),
      colour: 'green',
    });
  }

  set(
    kind: 'part' | 'instrument',
    id: string,
    key: string,
    value: number | boolean | string,
  ): void {
    this.doc = apply(this.doc, { type: 'setParam', target: { kind, id }, key, value });
  }

  run() {
    return simulate(this.doc);
  }
}

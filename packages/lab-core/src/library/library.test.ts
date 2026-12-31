import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { COMPONENT_TYPES } from '@eee/circuit-engine';
import { CATALOGUE, checkParam, defaultParams, objectDef } from '../catalogue.ts';
import { structuralFindings, resolveNets, terminalVertex } from '../connectivity.ts';
import { applyEdit, createBench } from '../document.ts';
import { LOGIC_DEVICES } from '../logic.ts';
import { isModelled } from '../netlist.ts';
import { CAN_FAIL, ratingOf } from '../ratings.ts';
import { simulate } from '../simulate.ts';
import type { BenchDocument } from '../document.ts';
import {
  LIBRARY,
  entryOfPart,
  groupLibrary,
  libraryEntry,
  resolvePlaceable,
  searchLibrary,
} from './index.ts';
import type { LibraryEntry } from './index.ts';
import {
  EMPTY_PREFS,
  MAX_FAVOURITES,
  MAX_RECENT,
  parsePrefs,
  pushRecent,
  toggleFavourite,
} from './prefs.ts';

/*
 * Every entry of the component library, against the catalogue (what the part is on the bench), against the models (what
 * it does) and against the pinouts of the data sheets, which are written out below as tables of their own.
 */

const merged = (e: LibraryEntry) => ({
  ...defaultParams(objectDef(e.type)!),
  ...e.preset,
});

describe('the library as a whole', () => {
  it('has a unique id for each entry and a name, a group and a summary', () => {
    const ids = LIBRARY.map((e) => e.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const e of LIBRARY) {
      assert.ok(e.name.length >= 3 && e.summary.length > 10, e.id);
      assert.ok(e.datasheet.reference.length > 3 && e.datasheet.figures.length > 0, e.id);
      assert.ok(e.limits.length > 0, `${e.id}: no limits`);
      assert.ok(e.model.summary.length > 10, `${e.id}: no model summary`);
    }
  });

  it('places every type of the catalogue: no part can be put on the bench that no entry names', () => {
    const covered = new Set(LIBRARY.map((e) => e.type));
    for (const def of CATALOGUE) assert.ok(covered.has(def.type), `no entry places ${def.type}`);
  });

  it('chooses valid settings: every preset is a setting the type has, with a value it accepts', () => {
    for (const e of LIBRARY) {
      const def = objectDef(e.type);
      assert.ok(def !== undefined, `${e.id}: unknown type ${e.type}`);
      for (const [key, value] of Object.entries(e.preset))
        assert.notEqual(
          checkParam(def, key, value),
          undefined,
          `${e.id}: ${key} = ${String(value)}`,
        );
    }
  });

  it('has a model for every entry: nothing in the library is a picture', () => {
    for (const e of LIBRARY) {
      const params = merged(e);
      const instrument = objectDef(e.type)!.kind === 'instrument';
      assert.ok(instrument || isModelled(e.type, params), `${e.id} is not in the calculation`);
    }
  });

  it('is complete or says what is not: a partial entry has a gap, and a complete one has none', () => {
    for (const e of LIBRARY) {
      if (e.completeness === 'partial')
        assert.ok((e.gap ?? '').length > 10, `${e.id}: no gap given`);
      else assert.equal(e.gap, undefined, e.id);
    }
  });

  it('says a part fails exactly when the bench can fail it', () => {
    for (const e of LIBRARY) {
      const params = merged(e);
      const can = CAN_FAIL.has(e.type) && ratingOf(e.type, params) !== undefined;
      assert.equal(
        e.failure.supported,
        can,
        `${e.id}: failure ${String(e.failure.supported)}, bench ${String(can)}`,
      );
    }
  });

  it('names, for each symbol it gives, an element type that the Designer draws', () => {
    for (const e of LIBRARY) {
      if (e.symbol !== null)
        assert.ok(
          (COMPONENT_TYPES as readonly string[]).includes(e.symbol),
          `${e.id}: ${e.symbol}`,
        );
    }
    assert.equal(libraryEntry('resistor')!.symbol, 'resistor');
    assert.equal(libraryEntry('ne555')!.symbol, null, 'an IC has no schematic symbol yet');
  });

  it('resolves an entry to its type and settings, and a type to itself', () => {
    assert.deepEqual(resolvePlaceable('lm741'), { type: 'ic-dip8', preset: { device: 'LM741' } });
    assert.deepEqual(resolvePlaceable('resistor'), { type: 'resistor', preset: {} });
    assert.equal(resolvePlaceable('nonsense'), undefined);
  });

  it('places an entry on a bench with its settings, and names the entry of a part again', () => {
    const doc = createBench('d', 'Test', '2026-12-16T00:00:00.000Z');
    const r = applyEdit(doc, { type: 'add', objectType: 'zener-9v1', x: 0, y: -200 });
    assert.equal(r.error, undefined);
    const part = r.doc.parts[0]!;
    assert.equal(part.type, 'zener');
    assert.equal(part.params['breakdownVoltage'], 9.1);
    assert.equal(entryOfPart(part.type, part.params)?.id, 'zener-9v1');
    const ic = applyEdit(doc, { type: 'add', objectType: 'ne555', x: 0, y: -200 }).doc.parts[0]!;
    assert.equal(ic.params['device'], 'NE555');
    assert.equal(entryOfPart(ic.type, ic.params)?.id, 'ne555');
  });
});

describe('pin mapping: the library, the catalogue and the models agree', () => {
  it('describes every terminal of the part, once, and no other', () => {
    for (const e of LIBRARY) {
      const terminals = objectDef(e.type)!
        .terminals.map((t) => t.name)
        .sort();
      const pins = e.pins.map((p) => p.terminal).sort();
      assert.deepEqual(pins, terminals, `${e.id}`);
    }
  });

  it('numbers the pins of a package the way the terminals are named, for the ICs', () => {
    for (const e of LIBRARY.filter((x) => /^ic-dip/.test(x.type))) {
      for (const p of e.pins) assert.equal(p.pin, p.terminal, `${e.id} pin ${p.terminal}`);
    }
  });

  it('puts the leads of a three-lead package where the data sheet puts them, or says it does not', () => {
    // Pin 1, 2, 3 of each three-lead part, from its data sheet, as the bench's terminals from left to right.
    for (const e of LIBRARY.filter(
      (x) => objectDef(x.type)!.terminals.length === 3 && !/^ic-/.test(x.type),
    )) {
      const def = objectDef(e.type)!;
      const left = [...def.terminals].sort((a, b) => a.at.x - b.at.x).map((t) => t.name);
      const datasheet = [...e.pins]
        .filter((p) => p.pin !== undefined)
        .sort((a, b) => Number(a.pin) - Number(b.pin))
        .map((p) => p.terminal);
      if (datasheet.length !== 3) continue;
      const same = left.join() === datasheet.join();
      if (!same) {
        assert.equal(
          e.completeness,
          'partial',
          `${e.id} differs from its data sheet and is not marked`,
        );
        assert.match(e.gap ?? '', /pin/i, e.id);
      }
    }
  });

  // The logic ICs: the library's account of each pin against the model's.
  for (const e of LIBRARY.filter((x) => x.group === 'logic-ic')) {
    it(`${e.id}: the library's inputs, outputs and supply pins are the model's`, () => {
      const device = LOGIC_DEVICES[String(e.preset['device'])]!;
      const outputs = e.pins.filter((p) => /^Output/.test(p.function)).map((p) => p.terminal);
      assert.deepEqual([...outputs].sort(), [...device.outputs].sort(), 'outputs');
      assert.equal(e.pins.find((p) => p.name === 'VCC')?.terminal, device.vcc, 'VCC');
      assert.equal(e.pins.find((p) => p.name === 'GND')?.terminal, device.gnd, 'GND');
      const inputs = e.pins
        .filter(
          (p) =>
            !/^Output/.test(p.function) &&
            !['VCC', 'GND', 'NC'].includes(p.name) &&
            p.function !== 'Not connected.',
        )
        .map((p) => p.terminal);
      assert.deepEqual([...inputs].sort(), [...device.inputs].sort(), 'inputs');
      assert.equal(e.pins.length, device.pins, 'pin count');
    });
  }

  it('lists the LM324 amplifiers as the data sheet does: [IN+, IN-, OUT] on pins [3, 2, 1], [5, 6, 7], [10, 9, 8], [12, 13, 14]', () => {
    const e = libraryEntry('lm324')!;
    const by = (name: string): string => e.pins.find((p) => p.name === name)!.terminal;
    for (const [n, plus, minus, out] of [
      [1, '3', '2', '1'],
      [2, '5', '6', '7'],
      [3, '10', '9', '8'],
      [4, '12', '13', '14'],
    ] as const) {
      assert.equal(by(`${n}IN+`), plus);
      assert.equal(by(`${n}IN-`), minus);
      assert.equal(by(`${n}OUT`), out);
    }
    assert.equal(by('V+'), '4');
    assert.equal(by('GND / V-'), '11');
  });

  it('puts the NE555 pins where its data sheet does: 1 GND, 2 TRIG, 3 OUT, 4 RESET, 5 CTRL, 6 THR, 7 DISCH, 8 VCC', () => {
    const names = Object.fromEntries(libraryEntry('ne555')!.pins.map((p) => [p.terminal, p.name]));
    assert.deepEqual(names, {
      '1': 'GND',
      '2': 'TRIG',
      '3': 'OUT',
      '4': 'RESET',
      '5': 'CTRL',
      '6': 'THR',
      '7': 'DISCH',
      '8': 'VCC',
    });
  });

  it('puts the seven-segment display pins where a 5161 display has them: 1 e, 2 d, 3 com, 4 c, 5 dp, 6 b, 7 a, 8 com, 9 f, 10 g', () => {
    const e = libraryEntry('seven-segment-cc')!;
    const byPin = Object.fromEntries(e.pins.map((p) => [p.pin, p.terminal]));
    assert.deepEqual(byPin, {
      '1': 'E',
      '2': 'D',
      '3': 'COM1',
      '4': 'C',
      '5': 'DP',
      '6': 'B',
      '7': 'A',
      '8': 'COM2',
      '9': 'F',
      '10': 'G',
    });
  });

  it('puts the regulators in the order of their packages: 78xx IN, GND, OUT and 79xx GND, IN, OUT', () => {
    const order = (id: string): string[] =>
      [...libraryEntry(id)!.pins]
        .sort((a, b) => Number(a.pin) - Number(b.pin))
        .map((p) => p.terminal);
    assert.deepEqual(order('reg-7805'), ['IN', 'COM', 'OUT']);
    assert.deepEqual(order('reg-7812'), ['IN', 'COM', 'OUT']);
    assert.deepEqual(order('reg-7905'), ['COM', 'IN', 'OUT']);
    assert.deepEqual(order('reg-7912'), ['COM', 'IN', 'OUT']);
  });
});

/**
 * Where a person starts a part: a part whose first lead is in the lower row of its package straddles the gap with that lead
 * in the lower half of the board, and the others start in the upper half.
 */
function candidates(type: string): string[] {
  const first = objectDef(type)!.terminals[0]!;
  return first.at.y > 1 ? ['f10', 'g10', 'h10', 'f20'] : ['e10', 'd10', 'c10', 'e20'];
}

describe('terminal connectivity: each pin of a seated part is a conductor of its own', () => {
  const NOW = '2026-12-16T00:00:00.000Z';

  /** Put a part in the breadboard, trying places until it fits. Returns the bench and the part. */
  function seat(
    type: string,
    params: Record<string, string | number | boolean>,
  ): { doc: BenchDocument; id: string } {
    let doc = createBench('c', 'Connectivity', NOW);
    doc = applyEdit(doc, { type: 'add', objectType: type, x: -500, y: -300 }).doc;
    const id = doc.parts.at(-1)!.id;
    for (const [key, value] of Object.entries(params))
      doc = applyEdit(doc, { type: 'setParam', target: { kind: 'part', id }, key, value }).doc;
    for (const hole of candidates(type)) {
      const result = applyEdit(doc, {
        type: 'seatPart',
        partId: id,
        boardId: 'b1',
        hole: parseHole(hole),
      });
      if (
        result.error === undefined &&
        result.doc.parts.find((p) => p.id === id)!.seating !== undefined
      )
        return { doc: result.doc, id };
    }
    throw new Error(`${type} did not seat`);
  }
  const parseHole = (label: string): string => `t/${label.slice(1)}/${label[0]}`;

  const seatable = LIBRARY.filter(
    (e) => objectDef(e.type)!.kind === 'part' && objectDef(e.type)!.seatable,
  );

  for (const e of seatable) {
    it(`${e.id}: ${objectDef(e.type)!.terminals.length} pins in ${objectDef(e.type)!.terminals.length} separate nets`, () => {
      const { doc, id } = seat(e.type, e.preset);
      const nets = resolveNets(doc);
      const def = objectDef(e.type)!;
      const seen = def.terminals.map((t) => nets.netOf.get(terminalVertex(id, t.name)));
      assert.ok(
        seen.every((n) => n !== undefined),
        `${e.id}: a pin is in no net`,
      );
      assert.equal(new Set(seen).size, def.terminals.length, `${e.id}: two pins are in one net`);
    });
  }
});

describe('invalid connections: nothing breaks, and the check says what is wrong', () => {
  const NOW = '2026-12-16T00:00:00.000Z';
  const seatable = LIBRARY.filter(
    (e) => objectDef(e.type)!.kind === 'part' && objectDef(e.type)!.seatable,
  );

  function bench(e: LibraryEntry): {
    doc: BenchDocument;
    id: string;
    holes: Record<string, string>;
  } {
    let doc = createBench('i', 'Invalid', NOW);
    doc = applyEdit(doc, { type: 'add', objectType: e.id, x: -500, y: -300 }).doc;
    const id = doc.parts.at(-1)!.id;
    for (const hole of candidates(e.type)) {
      const r = applyEdit(doc, {
        type: 'seatPart',
        partId: id,
        boardId: 'b1',
        hole: `t/${hole.slice(1)}/${hole[0]}`,
      });
      const part = r.doc.parts.find((p) => p.id === id)!;
      if (r.error === undefined && part.seating !== undefined)
        return { doc: r.doc, id, holes: part.seating.holes };
    }
    throw new Error(`${e.id} did not seat`);
  }

  for (const e of seatable) {
    it(`${e.id}: with nothing connected it solves without a problem, and shows no number that is not one`, () => {
      const { doc } = bench(e);
      const s = simulate(doc);
      assert.equal(s.settled, true);
      for (const v of Object.values(s.netVoltage)) assert.ok(Number.isFinite(v));
      for (const v of Object.values(s.leds)) assert.ok(Number.isFinite(v));
    });

    it(`${e.id}: with two of its pins joined by a wire the check names the part`, () => {
      const { doc, id, holes } = bench(e);
      const names = Object.keys(holes);
      // The first two pins: a second hole in each strip, joined by a wire.
      const other = (hole: string): string => {
        const [, column, row] = hole.split('/');
        const rows = 'abcde'.includes(row!) ? 'abcde' : 'fghij';
        const free = rows
          .split('')
          .find((r) => r !== row && !Object.values(holes).includes(`t/${column}/${r}`))!;
        return `t/${column}/${free}`;
      };
      const a = other(holes[names[0]!]!);
      const b = other(holes[names[1]!]!);
      const wired = applyEdit(doc, {
        type: 'addWire',
        a: { kind: 'hole', boardId: 'b1', hole: a },
        b: { kind: 'hole', boardId: 'b1', hole: b },
        colour: 'green',
      });
      assert.equal(wired.error, undefined);
      const findings = structuralFindings(wired.doc, resolveNets(wired.doc));
      assert.ok(
        findings.some(
          (f) => f.code === 'PART_SHORTED_BY_STRIP' && f.objects.some((o) => o.id === id),
        ),
        `${e.id}: ${findings.map((f) => f.code).join()}`,
      );
      // And the bench still solves.
      assert.equal(simulate(wired.doc).settled, true);
    });
  }
});

describe('searching, filtering and keeping favourites', () => {
  const ids = (q: string, more = {}): string[] =>
    searchLibrary({ query: q, ...more }).map((e) => e.id);

  it('finds a part by its name, its number, a word for what it is, or a pin', () => {
    assert.ok(ids('lm741').includes('lm741'));
    assert.ok(ids('741').includes('lm741'));
    assert.deepEqual(ids('op amp').sort(), ['lm324', 'lm358', 'lm741'], 'op amps');
    assert.ok(ids('555').includes('ne555'));
    assert.ok(ids('timer').includes('ne555'));
    assert.ok(ids('discharge').includes('ne555'), 'a pin name');
  });

  it('finds the digital families by what they do', () => {
    assert.ok(['74138', '74139'].every((i) => ids('decoder').includes(i)));
    assert.ok(['74151', '74153'].every((i) => ids('multiplexer').includes(i)));
    assert.ok(ids('demux').includes('74138'));
    assert.ok(ids('encoder').includes('74148'));
    assert.ok(ids('shift register').includes('74164'));
  });

  it('needs every word, and ignores case, spaces and dashes', () => {
    assert.ok(ids('N-Channel MOSFET').includes('mosfet-2n7000'));
    assert.equal(ids('op amp pizza').length, 0);
    assert.equal(ids('').length, LIBRARY.length);
  });

  it('puts the best match first: the part number before a part that only mentions it', () => {
    assert.equal(ids('7805')[0], 'reg-7805');
    assert.equal(ids('lm324')[0], 'lm324');
  });

  it('filters by group, by fidelity and by completeness, together with the search', () => {
    const logic = searchLibrary({ groups: ['logic-ic'] });
    assert.ok(logic.length >= 14 && logic.every((e) => e.group === 'logic-ic'));
    assert.ok(searchLibrary({ completeness: 'partial' }).every((e) => e.gap !== undefined));
    assert.ok(
      searchLibrary({ fidelity: ['behavioural'] }).every((e) => e.model.fidelity === 'behavioural'),
    );
    assert.deepEqual(searchLibrary({ query: 'decoder', groups: ['passive'] }), []);
    const canFail = searchLibrary({}, (e) => e.failure.supported).filter(
      (e) => e.failure.supported,
    );
    assert.ok(canFail.length > 10);
    assert.ok(
      searchLibrary({ canFail: true }, (e) => e.failure.supported).every(
        (e) => e.failure.supported,
      ),
    );
  });

  it('groups what is found by group, in the order of the library', () => {
    const groups = groupLibrary(searchLibrary({})).map(([g]) => g);
    assert.equal(new Set(groups).size, groups.length);
    assert.equal(groups[0], 'passive');
  });

  it('keeps favourites once each, and toggles them off again', () => {
    let p = toggleFavourite(EMPTY_PREFS, 'lm741');
    p = toggleFavourite(p, 'ne555');
    assert.deepEqual(p.favourites, ['lm741', 'ne555']);
    p = toggleFavourite(p, 'lm741');
    assert.deepEqual(p.favourites, ['ne555']);
  });

  it('keeps the entries used last in front, once each, and no more than a dozen', () => {
    let p = EMPTY_PREFS;
    for (const id of ['a', 'b', 'c']) p = pushRecent(p, id);
    p = pushRecent(p, 'a');
    assert.deepEqual(p.recent, ['a', 'c', 'b']);
    for (let i = 0; i < 20; i += 1) p = pushRecent(p, `x${i}`);
    assert.equal(p.recent.length, MAX_RECENT);
    assert.equal(p.recent[0], 'x19');
  });

  it('reads stored preferences with suspicion: junk, unknown ids, duplicates and a flood are dropped', () => {
    const known = (id: string): boolean => libraryEntry(id) !== undefined;
    assert.deepEqual(parsePrefs(null, known), EMPTY_PREFS);
    assert.deepEqual(parsePrefs('text', known), EMPTY_PREFS);
    assert.deepEqual(parsePrefs({ favourites: 'x', recent: 5 }, known), EMPTY_PREFS);
    const p = parsePrefs(
      { favourites: ['lm741', 'lm741', 'nope', 7, 'x'.repeat(100), 'ne555'], recent: ['lm741'] },
      known,
    );
    assert.deepEqual(p.favourites, ['lm741', 'ne555']);
    const flood = parsePrefs(
      { favourites: LIBRARY.map((e) => e.id).concat(LIBRARY.map((e) => e.id)) },
      known,
    );
    assert.ok(flood.favourites.length <= MAX_FAVOURITES);
  });
});

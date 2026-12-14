import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compile } from '../compile/compile.ts';
import { DocBuilder, deepFreeze } from '../testing/builder.ts';
import {
  addComponent,
  addNetLabel,
  addWire,
  connectAnchors,
  deleteItems,
  extractClipboard,
  flipComponents,
  moveItems,
  nextRef,
  pasteClipboard,
  rotateComponents,
  setParam,
  setPort,
  setRef,
  splitWireAtPoint,
} from './commands.ts';
import { createEmptyDocument } from './types.ts';
import type { SchematicDocument } from './types.ts';

function empty(): SchematicDocument {
  return deepFreeze(createEmptyDocument('d', 'test', '2026-01-01T00:00:00.000Z'));
}

function must<T extends { ok: boolean }>(edit: T): Extract<T, { ok: true }> {
  assert.equal(edit.ok, true, JSON.stringify(edit));
  return edit as Extract<T, { ok: true }>;
}

function nodesOf(doc: SchematicDocument): Record<string, string> {
  return compile(doc).terminalNodes;
}

describe('addComponent', () => {
  it('snaps to the grid, assigns references and fills defaults', () => {
    const first = must(addComponent(empty(), { type: 'resistor', position: { x: 33, y: 47 } }));
    const second = must(addComponent(first.doc, { type: 'resistor', position: { x: 0, y: 0 } }));
    assert.deepEqual(first.doc.components[first.id]!.position, { x: 40, y: 40 });
    assert.equal(first.doc.components[first.id]!.ref, 'R1');
    assert.equal(second.doc.components[second.id]!.ref, 'R2');
    assert.equal(first.doc.components[first.id]!.params['resistance'], 1000);
  });

  it('reuses the lowest free reference after a delete', () => {
    let doc = empty();
    const ids = [1, 2, 3].map(() => {
      const added = must(addComponent(doc, { type: 'capacitor', position: { x: 0, y: 0 } }));
      doc = added.doc;
      return added.id;
    });
    doc = deleteItems(doc, { componentIds: [ids[1]!] });
    assert.equal(nextRef(doc, 'capacitor'), 'C2');
  });

  it('rejects a duplicate id or reference', () => {
    const added = must(addComponent(empty(), { type: 'resistor', position: { x: 0, y: 0 } }));
    assert.equal(
      addComponent(added.doc, { type: 'resistor', position: { x: 0, y: 0 }, id: added.id }).ok,
      false,
    );
    assert.equal(
      addComponent(added.doc, { type: 'resistor', position: { x: 0, y: 0 }, ref: 'R1' }).ok,
      false,
    );
  });

  it('does not change the document it was given', () => {
    const before = empty();
    addComponent(before, { type: 'resistor', position: { x: 0, y: 0 } });
    assert.deepEqual(before.components, {});
  });
});

describe('rotate, flip, parameters, references', () => {
  const start = must(addComponent(empty(), { type: 'resistor', position: { x: 0, y: 0 } }));
  const id = start.id;

  it('rotates in quarter turns, forwards and backwards', () => {
    const once = must(rotateComponents(start.doc, [id]));
    assert.equal(once.doc.components[id]!.rotation, 90);
    assert.equal(must(rotateComponents(once.doc, [id], 3)).doc.components[id]!.rotation, 0);
    assert.equal(must(rotateComponents(start.doc, [id], -1)).doc.components[id]!.rotation, 270);
  });

  it('flips on either axis and flips back', () => {
    const h = must(flipComponents(start.doc, [id], 'h'));
    assert.deepEqual(h.doc.components[id]!.flip, { h: true, v: false });
    assert.deepEqual(must(flipComponents(h.doc, [id], 'h')).doc.components[id]!.flip, {
      h: false,
      v: false,
    });
  });

  it('reports an unknown component', () => {
    assert.equal(rotateComponents(start.doc, ['nope']).ok, false);
  });

  it('stores parsed, validated parameter values', () => {
    const edited = must(setParam(start.doc, id, 'resistance', '4.7k'));
    assert.equal(edited.doc.components[id]!.params['resistance'], 4700);
  });

  it('rejects invalid values and unknown parameters without changing anything', () => {
    assert.equal(setParam(start.doc, id, 'resistance', -1).ok, false);
    assert.equal(setParam(start.doc, id, 'resistance', 'abc').ok, false);
    assert.equal(setParam(start.doc, id, 'voltage', 5).ok, false);
  });

  it('keeps references unique and non-empty', () => {
    const two = must(addComponent(start.doc, { type: 'resistor', position: { x: 0, y: 0 } }));
    assert.equal(setRef(two.doc, two.id, 'R1').ok, false);
    assert.equal(setRef(two.doc, two.id, '  ').ok, false);
    assert.equal(setRef(two.doc, two.id, 'R 7').ok, false);
    assert.equal(must(setRef(two.doc, two.id, 'Rload')).doc.components[two.id]!.ref, 'Rload');
  });

  it('renames a controller reference in the sources that use it', () => {
    const f = must(
      addComponent(start.doc, {
        type: 'cccs',
        position: { x: 0, y: 0 },
        params: { controller: 'R1' },
      }),
    );
    const renamed = must(setRef(f.doc, id, 'Rsense'));
    assert.equal(renamed.doc.components[f.id]!.params['controller'], 'Rsense');
  });
});

describe('wires and junctions', () => {
  function twoResistors() {
    const b = new DocBuilder();
    const r1 = b.add('resistor', 100, 100);
    const r2 = b.add('resistor', 300, 100);
    b.doc = deepFreeze(b.doc);
    return { b, r1, r2 };
  }

  it('rejects wires to nowhere, to the same point, or repeated', () => {
    const { b, r1, r2 } = twoResistors();
    assert.equal(addWire(b.doc, b.t(r1, 'Z'), b.t(r2, 'A')).ok, false);
    assert.equal(addWire(b.doc, b.t('ghost', 'A'), b.t(r2, 'A')).ok, false);
    assert.equal(addWire(b.doc, b.t(r1, 'B'), b.t(r1, 'B')).ok, false);
    const once = must(addWire(b.doc, b.t(r1, 'B'), b.t(r2, 'A')));
    assert.equal(addWire(once.doc, b.t(r1, 'B'), b.t(r2, 'A')).ok, false);
    assert.equal(addWire(once.doc, b.t(r2, 'A'), b.t(r1, 'B')).ok, false);
  });

  it('splitting a wire at a point keeps both ends connected', () => {
    const { b, r1, r2 } = twoResistors();
    const w = b.wire(b.t(r1, 'B'), b.t(r2, 'A'));
    const before = nodesOf(b.doc);
    assert.equal(before[`${r1}.B`], before[`${r2}.A`]);

    const split = must(splitWireAtPoint(deepFreeze(b.doc), w, { x: 200, y: 100 }));
    assert.equal(Object.keys(split.doc.wires).length, 2);
    assert.deepEqual(split.doc.junctions[split.junctionId]!.position, { x: 200, y: 100 });
    const after = nodesOf(split.doc);
    assert.equal(after[`${r1}.B`], after[`${r2}.A`]);
  });

  it('shares waypoints between the two halves according to where the split falls', () => {
    const { b, r1, r2 } = twoResistors();
    // Route: (140,100) -> (140,200) -> (260,200) -> (260,100)
    const w = b.wire(b.t(r1, 'B'), b.t(r2, 'A'), [
      { x: 140, y: 200 },
      { x: 260, y: 200 },
    ]);
    const split = must(splitWireAtPoint(b.doc, w, { x: 200, y: 200 }));
    const [firstId, secondId] = split.wireIds;
    assert.deepEqual(split.doc.wires[firstId]!.waypoints, [{ x: 140, y: 200 }]);
    assert.deepEqual(split.doc.wires[secondId]!.waypoints, [{ x: 260, y: 200 }]);
  });

  it('refuses to split off the wire or at its end', () => {
    const { b, r1, r2 } = twoResistors();
    const w = b.wire(b.t(r1, 'B'), b.t(r2, 'A'));
    assert.equal(splitWireAtPoint(b.doc, w, { x: 200, y: 160 }).ok, false);
    assert.equal(splitWireAtPoint(b.doc, w, { x: 140, y: 100 }).ok, false);
    assert.equal(splitWireAtPoint(b.doc, 'missing', { x: 200, y: 100 }).ok, false);
  });

  it('can label a net and set a port on valid points only', () => {
    const { b, r1, r2 } = twoResistors();
    assert.equal(addNetLabel(b.doc, 'VIN', { x: 0, y: 0 }, b.t(r1, 'A')).ok, true);
    assert.equal(addNetLabel(b.doc, '  ', { x: 0, y: 0 }, b.t(r1, 'A')).ok, false);
    assert.equal(addNetLabel(b.doc, 'X', { x: 0, y: 0 }, b.t('ghost', 'A')).ok, false);
    assert.equal(setPort(b.doc, 'out', b.t(r1, 'B'), b.t(r2, 'A')).ok, true);
    assert.equal(setPort(b.doc, 'out', b.t(r1, 'B'), b.t(r1, 'B')).ok, false);
  });
});

describe('moveItems', () => {
  it('moves parts by a snapped offset and keeps wires attached', () => {
    const b = new DocBuilder();
    const r1 = b.add('resistor', 100, 100);
    const r2 = b.add('resistor', 300, 100);
    b.wire(b.t(r1, 'B'), b.t(r2, 'A'));
    const moved = must(moveItems(deepFreeze(b.doc), { componentIds: [r1] }, 38, 21));
    assert.deepEqual(moved.doc.components[r1]!.position, { x: 140, y: 120 });
    assert.deepEqual(moved.doc.components[r2]!.position, { x: 300, y: 100 });
    const nodes = nodesOf(moved.doc);
    assert.equal(nodes[`${r1}.B`], nodes[`${r2}.A`]);
  });

  it('moves bend points only when both ends of a wire move', () => {
    const b = new DocBuilder();
    const r1 = b.add('resistor', 100, 100);
    const r2 = b.add('resistor', 300, 100);
    const w = b.wire(b.t(r1, 'B'), b.t(r2, 'A'), [{ x: 200, y: 200 }]);
    const both = must(moveItems(b.doc, { componentIds: [r1, r2] }, 20, 0));
    assert.deepEqual(both.doc.wires[w]!.waypoints, [{ x: 220, y: 200 }]);
    const one = must(moveItems(b.doc, { componentIds: [r1] }, 20, 0));
    assert.deepEqual(one.doc.wires[w]!.waypoints, [{ x: 200, y: 200 }]);
  });

  it('rejects unknown ids', () => {
    assert.equal(moveItems(empty(), { componentIds: ['x'] }, 20, 0).ok, false);
  });
});

describe('deleteItems', () => {
  function circuit() {
    const b = new DocBuilder();
    const r1 = b.add('resistor', 100, 100);
    const r2 = b.add('resistor', 300, 100);
    const w1 = b.wire(b.t(r1, 'B'), b.t(r2, 'A'));
    const j = b.connectToWire(b.t(r1, 'A'), w1, 200, 100);
    b.label('VIN', b.t(r1, 'A'));
    b.doc = must(setPort(b.doc, 'p', b.t(r1, 'A'), b.t(r2, 'B'))).doc;
    b.doc = deepFreeze(b.doc);
    return { b, r1, r2, j };
  }

  it('removes wires, labels and ports that depended on a deleted component', () => {
    const { b, r1 } = circuit();
    const after = deleteItems(b.doc, { componentIds: [r1] });
    assert.equal(after.components[r1], undefined);
    assert.deepEqual(Object.keys(after.netLabels), []);
    assert.deepEqual(Object.keys(after.ports), []);
    for (const wire of Object.values(after.wires)) {
      for (const end of [wire.from, wire.to]) {
        if (end.kind === 'terminal') assert.notEqual(end.componentId, r1);
      }
    }
  });

  it('removes a junction once no wire uses it', () => {
    const { b, r1, r2 } = circuit();
    const after = deleteItems(b.doc, { componentIds: [r1, r2] });
    assert.deepEqual(Object.keys(after.junctions), []);
    assert.deepEqual(Object.keys(after.wires), []);
  });

  it('leaves the original untouched', () => {
    const { b, r1 } = circuit();
    deleteItems(b.doc, { componentIds: [r1] });
    assert.ok(r1 in b.doc.components);
  });
});

describe('copy and paste', () => {
  function pair() {
    const b = new DocBuilder();
    const r1 = b.add('resistor', 100, 100);
    const r2 = b.add('resistor', 300, 100);
    const r3 = b.add('resistor', 500, 100);
    b.wire(b.t(r1, 'B'), b.t(r2, 'A'));
    b.wire(b.t(r2, 'B'), b.t(r3, 'A'));
    return { b, r1, r2, r3 };
  }

  it('copies only wires whose both ends are inside the selection', () => {
    const { b, r1, r2 } = pair();
    const clip = extractClipboard(b.doc, { componentIds: [r1, r2] });
    assert.equal(clip.components.length, 2);
    assert.equal(clip.wires.length, 1);
  });

  it('pastes with new ids and unique references, keeping the internal wire', () => {
    const { b, r1, r2 } = pair();
    const clip = extractClipboard(b.doc, { componentIds: [r1, r2] });
    const pasted = must(pasteClipboard(deepFreeze(b.doc), clip, 0, 200));
    assert.equal(pasted.componentIds.length, 2);
    const refs = Object.values(pasted.doc.components)
      .map((c) => c.ref)
      .sort();
    assert.deepEqual(refs, ['R1', 'R2', 'R3', 'R4', 'R5']);
    const [n1, n2] = pasted.componentIds as [string, string];
    assert.deepEqual(pasted.doc.components[n1]!.position, { x: 100, y: 300 });
    const nodes = nodesOf(pasted.doc);
    assert.equal(nodes[`${n1}.B`], nodes[`${n2}.A`]);
    assert.notEqual(nodes[`${n1}.B`], nodes[`${r1}.B`]);
  });

  it('points a pasted source at the pasted controller when both were copied', () => {
    const b = new DocBuilder();
    const r1 = b.add('resistor', 100, 100);
    const f1 = b.add('cccs', 300, 100, { controller: 'R1' });
    const clip = extractClipboard(b.doc, { componentIds: [r1, f1] });
    const pasted = must(pasteClipboard(b.doc, clip, 0, 200));
    const newSource = pasted.doc.components[pasted.componentIds[1]!]!;
    const newResistor = pasted.doc.components[pasted.componentIds[0]!]!;
    assert.equal(newSource.params['controller'], newResistor.ref);
    assert.notEqual(newResistor.ref, 'R1');
  });

  it('keeps the controller name when only the source was copied', () => {
    const b = new DocBuilder();
    b.add('resistor', 100, 100);
    const f1 = b.add('cccs', 300, 100, { controller: 'R1' });
    const clip = extractClipboard(b.doc, { componentIds: [f1] });
    const pasted = must(pasteClipboard(b.doc, clip, 0, 200));
    assert.equal(pasted.doc.components[pasted.componentIds[0]!]!.params['controller'], 'R1');
  });
});

describe('connectAnchors', () => {
  function scene() {
    const b = new DocBuilder();
    const r1 = b.add('resistor', 100, 100); // A (60,100)  B (140,100)
    const r2 = b.add('resistor', 300, 100); // A (260,100) B (340,100)
    const r3 = b.add('resistor', 200, 300); // A (160,300) B (240,300)
    const top = b.wire(b.t(r1, 'B'), b.t(r2, 'A')); // horizontal at y = 100
    return { b, r1, r2, r3, top };
  }

  it('joins two terminals with a plain wire', () => {
    const { b, r1, r3 } = scene();
    const edit = must(
      connectAnchors(deepFreeze(b.doc), { endpoint: b.t(r1, 'A') }, { endpoint: b.t(r3, 'A') }, [
        { x: 60, y: 300 },
      ]),
    );
    const nodes = compile(edit.doc).terminalNodes;
    assert.equal(nodes[`${r1}.A`], nodes[`${r3}.A`]);
  });

  it('ends on the middle of a wire, in either direction, creating one junction', () => {
    const { b, r1, r2, r3, top } = scene();
    const down = [{ x: 200, y: 300 }];
    for (const [from, to] of [
      [{ endpoint: b.t(r3, 'A') }, { wireId: top, at: { x: 200, y: 100 } }],
      [{ wireId: top, at: { x: 200, y: 100 } }, { endpoint: b.t(r3, 'A') }],
    ] as const) {
      const edit = must(connectAnchors(b.doc, from, to, down));
      assert.equal(Object.keys(edit.doc.junctions).length, 1);
      const nodes = compile(edit.doc).terminalNodes;
      assert.equal(nodes[`${r3}.A`], nodes[`${r1}.B`]);
      assert.equal(nodes[`${r3}.A`], nodes[`${r2}.A`]);
    }
  });

  it('joins two wires with a junction on each, so both nets become one', () => {
    const { b, r1, r2, r3, top } = scene();
    const lower = b.wire(b.t(r3, 'B'), b.t(r3, 'A'), [
      { x: 240, y: 340 },
      { x: 160, y: 340 },
    ]);
    const edit = must(
      connectAnchors(
        b.doc,
        { wireId: top, at: { x: 200, y: 100 } },
        { wireId: lower, at: { x: 200, y: 340 } },
        [{ x: 200, y: 200 }],
      ),
    );
    assert.equal(Object.keys(edit.doc.junctions).length, 2);
    const nodes = compile(edit.doc).terminalNodes;
    assert.equal(nodes[`${r1}.B`], nodes[`${r3}.A`]);
    assert.equal(nodes[`${r2}.A`], nodes[`${r3}.B`]);
  });

  it('refuses a wire whose two ends are on the same wire, which would add nothing', () => {
    const { b, top } = scene();
    const edit = connectAnchors(
      b.doc,
      { wireId: top, at: { x: 180, y: 100 } },
      { wireId: top, at: { x: 240, y: 100 } },
      [
        { x: 180, y: 160 },
        { x: 240, y: 160 },
      ],
    );
    assert.equal(edit.ok, false);
  });

  it('fails without changing anything when an end is not on its wire', () => {
    const { b, r3, top } = scene();
    const bad = connectAnchors(
      b.doc,
      { endpoint: b.t(r3, 'A') },
      { wireId: top, at: { x: 200, y: 160 } },
    );
    assert.equal(bad.ok, false);
  });
});

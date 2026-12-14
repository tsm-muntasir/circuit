import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compile } from '../compile/compile.ts';
import { DocBuilder, deepFreeze } from '../testing/builder.ts';
import { addComponent, setParam } from './commands.ts';
import {
  applyEdit,
  copySelected,
  createSession,
  currentDocument,
  cutSelected,
  deleteSelected,
  flipSelected,
  moveSelected,
  pasteClipboardIntoSession,
  redoSession,
  rotateSelected,
  select,
  toggleSelected,
  undoSession,
} from './session.ts';

function start() {
  const b = new DocBuilder();
  const r1 = b.add('resistor', 100, 100);
  const r2 = b.add('resistor', 300, 100);
  b.wire(b.t(r1, 'B'), b.t(r2, 'A'));
  return { session: createSession(deepFreeze(b.doc)), r1, r2 };
}

describe('editor session', () => {
  it('turns a drag into exactly one undo step', () => {
    const { session, r1 } = start();
    const selected = select(session, { componentIds: [r1] });
    const moved = moveSelected(selected, 40, 0);
    assert.deepEqual(currentDocument(moved).components[r1]!.position, { x: 140, y: 100 });
    assert.equal(moved.history.past.length, 1);
    const undone = undoSession(moved);
    assert.deepEqual(currentDocument(undone).components[r1]!.position, { x: 100, y: 100 });
    const redone = redoSession(undone);
    assert.deepEqual(currentDocument(redone).components[r1]!.position, { x: 140, y: 100 });
  });

  it('rotates and flips the selection and records each as a step', () => {
    const { session, r1 } = start();
    let s = select(session, { componentIds: [r1] });
    s = rotateSelected(s);
    s = flipSelected(s, 'h');
    assert.equal(currentDocument(s).components[r1]!.rotation, 90);
    assert.equal(currentDocument(s).components[r1]!.flip.h, true);
    assert.equal(s.history.past.length, 2);
  });

  it('ignores commands when nothing is selected', () => {
    const { session } = start();
    assert.equal(rotateSelected(session), session);
    assert.equal(deleteSelected(session), session);
    assert.equal(moveSelected(session, 20, 0), session);
  });

  it('deletes the selection and clears it, and undo brings both the part and its wire back', () => {
    const { session, r1 } = start();
    const deleted = deleteSelected(select(session, { componentIds: [r1] }));
    assert.equal(r1 in currentDocument(deleted).components, false);
    assert.deepEqual(deleted.selection.componentIds, []);
    assert.equal(Object.keys(currentDocument(deleted).wires).length, 0);
    const undone = undoSession(deleted);
    assert.equal(r1 in currentDocument(undone).components, true);
    assert.equal(Object.keys(currentDocument(undone).wires).length, 1);
  });

  it('drops selected ids that undo has removed', () => {
    const { session } = start();
    const added = addComponent(currentDocument(session), {
      type: 'capacitor',
      position: { x: 0, y: 0 },
    });
    assert.ok(added.ok);
    let s = applyEdit(session, added, { componentIds: [added.id] });
    assert.deepEqual(s.selection.componentIds, [added.id]);
    s = undoSession(s);
    assert.deepEqual(s.selection.componentIds, []);
  });

  it('keeps the document and shows an error when an edit is rejected', () => {
    const { session, r1 } = start();
    const rejected = applyEdit(session, setParam(currentDocument(session), r1, 'resistance', -5));
    assert.equal(currentDocument(rejected), currentDocument(session));
    assert.match(rejected.error ?? '', /Resistance/);
    assert.equal(rejected.history.past.length, 0);
    const accepted = applyEdit(
      rejected,
      setParam(currentDocument(rejected), r1, 'resistance', '2k'),
    );
    assert.equal(accepted.error, null);
  });

  it('toggles items in and out of the selection', () => {
    const { session, r1, r2 } = start();
    let s = toggleSelected(session, 'componentIds', r1);
    s = toggleSelected(s, 'componentIds', r2);
    assert.deepEqual(s.selection.componentIds, [r1, r2]);
    s = toggleSelected(s, 'componentIds', r1);
    assert.deepEqual(s.selection.componentIds, [r2]);
  });

  it('copies, pastes with a growing offset, and selects what was pasted', () => {
    const { session, r1, r2 } = start();
    let s = copySelected(select(session, { componentIds: [r1, r2] }));
    s = pasteClipboardIntoSession(s);
    s = pasteClipboardIntoSession(s);
    const doc = currentDocument(s);
    assert.equal(Object.keys(doc.components).length, 6);
    assert.equal(Object.keys(doc.wires).length, 3);
    assert.equal(s.selection.componentIds.length, 2);
    const first = doc.components['c3']!;
    const second = doc.components['c5']!;
    assert.deepEqual(first.position, { x: 140, y: 140 });
    assert.deepEqual(second.position, { x: 180, y: 180 });
    assert.equal(compile(doc).diagnostics.filter((d) => d.code === 'E_DUPLICATE_REF').length, 0);
  });

  it('cuts: copies then deletes, and the cut can be pasted back', () => {
    const { session, r1, r2 } = start();
    let s = cutSelected(select(session, { componentIds: [r1, r2] }));
    assert.equal(Object.keys(currentDocument(s).components).length, 0);
    s = pasteClipboardIntoSession(s);
    assert.equal(Object.keys(currentDocument(s).components).length, 2);
    assert.equal(Object.keys(currentDocument(s).wires).length, 1);
  });

  it('does nothing when pasting an empty clipboard', () => {
    const { session } = start();
    assert.equal(pasteClipboardIntoSession(session), session);
  });
});

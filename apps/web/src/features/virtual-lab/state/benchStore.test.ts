import { canRedo, canUndo, findObject } from '@eee/lab-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newBench, useBenchStore } from './benchStore';

const state = () => useBenchStore.getState();
const doc = () => state().history.present;

beforeEach(() => {
  state().load(newBench('Test bench'), null);
  state().setView({ x: 0, y: 0, zoom: 1 });
  state().clearLog();
});
afterEach(() => {
  state().load(newBench('Test bench'), null);
});

describe('the bench store: editing', () => {
  it('adds a part, selects it, logs it, and can undo and redo it', () => {
    expect(
      state().edit({ type: 'add', objectType: 'resistor', x: -400, y: -200 }, { select: true }),
    ).toBeUndefined();
    expect(doc().parts).toHaveLength(1);
    expect(state().ui.selection).toEqual([{ kind: 'part', id: doc().parts[0]!.id }]);
    expect(state().log.at(-1)).toMatchObject({ key: 'vlab.log.added', params: { name: 'R1' } });
    expect(canUndo(state().history)).toBe(true);

    state().undo();
    expect(doc().parts).toHaveLength(0);
    expect(state().ui.selection).toEqual([]);
    expect(canRedo(state().history)).toBe(true);
    state().redo();
    expect(doc().parts).toHaveLength(1);
  });

  it('warns when a part is put on the breadboard but its leads do not fit the holes', () => {
    // Over the edge of the board, where there are no holes: the part is left lying on the bench.
    expect(
      state().edit({ type: 'add', objectType: 'resistor', x: 10, y: 10 }, { select: true }),
    ).toBeUndefined();
    expect(doc().parts[0]!.seating).toBeUndefined();
    expect(state().log.map((l) => l.key)).toEqual(['vlab.log.added', 'vlab.log.notSeated']);
  });

  it('logs when a part goes into holes and when it comes out again', () => {
    state().edit({ type: 'add', objectType: 'resistor', x: -400, y: -200 }, { select: true });
    const id = doc().parts[0]!.id;
    state().clearLog();
    expect(
      state().edit({
        type: 'seatPart',
        partId: id,
        boardId: 'b1',
        hole: 't/10/e',
      }),
    ).toBeUndefined();
    expect(state().log.at(-1)).toMatchObject({
      key: 'vlab.log.seated',
      params: { ref: 'R1', hole: 'e10' },
    });
    state().edit({ type: 'move', targets: [{ kind: 'part', id }], dx: 0, dy: -300 });
    expect(state().log.at(-1)).toMatchObject({ key: 'vlab.log.unseated', params: { ref: 'R1' } });
  });

  it('logs a wire by the names of its holes', () => {
    state().edit(
      {
        type: 'addWire',
        a: { kind: 'hole', boardId: 'b1', hole: 't/10/a' },
        b: { kind: 'hole', boardId: 'b1', hole: 't/20/a' },
        colour: 'red',
      },
      { select: true },
    );
    expect(state().log.at(-1)).toMatchObject({
      key: 'vlab.log.wired',
      params: { from: 'a10', to: 'a20' },
    });
    expect(state().ui.selection).toEqual([{ kind: 'wire', id: doc().wires[0]!.id }]);
  });

  it('reports a refused edit in the log and leaves the bench as it was', () => {
    const before = doc();
    expect(state().edit({ type: 'add', objectType: 'flux-capacitor', x: 0, y: 0 })).toBe(
      'unknown-type',
    );
    expect(doc()).toBe(before);
    expect(state().log.at(-1)).toMatchObject({ key: 'vlab.error.unknownType', level: 'warning' });
    expect(canUndo(state().history)).toBe(false);
  });

  it('turns events into edits: a drop adds a part, R turns it, Delete removes it', () => {
    state().send({ type: 'drop', objectType: 'led', world: { x: 100, y: 100 } });
    expect(doc().parts).toHaveLength(1);
    state().send({ type: 'key', key: 'r', shift: false, ctrl: false });
    expect(doc().parts[0]!.rotation).toBe(90);
    state().send({ type: 'key', key: 'Delete', shift: false, ctrl: false });
    expect(doc().parts).toHaveLength(0);
    expect(state().ui.selection).toEqual([]);
  });

  it('asks for undo and redo from the keyboard', () => {
    state().send({ type: 'drop', objectType: 'led', world: { x: 100, y: 100 } });
    state().send({ type: 'key', key: 'z', shift: false, ctrl: true });
    expect(doc().parts).toHaveLength(0);
    state().send({ type: 'key', key: 'z', shift: true, ctrl: true });
    expect(doc().parts).toHaveLength(1);
    state().send({ type: 'key', key: 'z', shift: false, ctrl: true });
    state().send({ type: 'key', key: 'y', shift: false, ctrl: true });
    expect(doc().parts).toHaveLength(1);
  });

  it('makes a run of arrow-key nudges one undo step', () => {
    state().send({ type: 'drop', objectType: 'led', world: { x: 100, y: 100 } });
    const start = doc().parts[0]!.x;
    for (let i = 0; i < 5; i += 1)
      state().send({ type: 'key', key: 'ArrowRight', shift: false, ctrl: false });
    expect(doc().parts[0]!.x).toBeGreaterThan(start);
    state().undo();
    expect(doc().parts[0]!.x).toBe(start);
  });

  it('puts the part at the keyboard cursor', () => {
    state().send({ type: 'key', key: 'ArrowRight', shift: true, ctrl: false });
    const cursor = state().ui.cursor;
    state().send({ type: 'placeAtCursor', objectType: 'resistor' });
    expect(doc().parts[0]).toMatchObject({ x: cursor.x, y: cursor.y });
  });

  it('resets the bench, keeping its name, as one step that can be undone', () => {
    state().edit({ type: 'rename', name: 'Ohm' });
    state().edit({ type: 'add', objectType: 'resistor', x: 0, y: 0 });
    state().resetBench();
    expect(doc().parts).toHaveLength(0);
    expect(doc().meta.name).toBe('Ohm');
    state().undo();
    expect(doc().parts).toHaveLength(1);
  });

  it('keeps the zoom and the view where fit and zoomBy put them', () => {
    state().setCanvas({ w: 1000, h: 600 });
    state().zoomBy(2);
    expect(state().ui.view.zoom).toBeCloseTo(2);
    state().fit();
    // A new bench is the board and the least view, 360 by 240 mm, in a canvas of 1000 by 600 pixels with a margin of
    // 24 on each side: the smaller of (1000 - 48) / 360 and (600 - 48) / 240, which is 2.3.
    expect(state().ui.view.zoom).toBeCloseTo(2.3, 6);
  });
});

describe('the bench store: loading and saving state', () => {
  it('loads a bench with no steps to undo', () => {
    state().edit({ type: 'add', objectType: 'resistor', x: 0, y: 0 });
    const other = newBench('Other');
    state().load(other, null);
    expect(doc()).toBe(other);
    expect(canUndo(state().history)).toBe(false);
    expect(state().ui.selection).toEqual([]);
    expect(state().accountStatus).toBe('none');
    expect(state().log.at(-1)).toMatchObject({ key: 'vlab.log.loaded', params: { name: 'Other' } });
  });

  it('is saved when it belongs to an account, and an edit makes it pending', () => {
    state().load(newBench('Saved one'), { id: 's1', revision: 3 });
    expect(state().accountStatus).toBe('saved');
    state().edit({ type: 'add', objectType: 'resistor', x: 0, y: 0 });
    expect(state().accountStatus).toBe('pending');
  });

  it('is not pending when it is only kept in the browser', () => {
    state().edit({ type: 'add', objectType: 'resistor', x: 0, y: 0 });
    expect(state().accountStatus).toBe('none');
    expect(state().localDirty).toBe(true);
    state().markLocalSaved();
    expect(state().localDirty).toBe(false);
  });

  it('stays in conflict until the person chooses, whatever is edited meanwhile', () => {
    state().load(newBench('Saved one'), { id: 's1', revision: 3 });
    state().setAccountStatus('conflict', 5);
    state().edit({ type: 'add', objectType: 'resistor', x: 0, y: 0 });
    expect(state().accountStatus).toBe('conflict');
    expect(state().conflictRevision).toBe(5);
  });

  it('prunes the selection when its object is undone away', () => {
    state().send({ type: 'drop', objectType: 'led', world: { x: 5, y: 5 } });
    const ref = state().ui.selection[0]!;
    expect(findObject(doc(), ref)).toBeDefined();
    state().undo();
    expect(state().ui.selection).toEqual([]);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { applyEdit, createBench, hitTest, TABLE } from './document.ts';
import type { BenchDocument, ObjectRef } from './document.ts';
import { PITCH } from './geometry.ts';
import type { Point } from './geometry.ts';
import { NUDGE, SNAP, initialUi, pruneSelection, reduce } from './interaction.ts';
import type { UiEvent, UiRequest, UiState } from './interaction.ts';
import { screenToWorld } from './view.ts';

const NOW = '2026-12-14T00:00:00.000Z';
const VIEW = { x: 600, y: 350, zoom: 1 };
const CANVAS = { w: 1200, h: 700 };

/** A little harness: run events, carry out the requests the way the store does. */
class Bench {
  doc: BenchDocument = createBench('d', 'Test', NOW);
  ui: UiState = initialUi(VIEW);
  undone = 0;
  redone = 0;
  fits = 0;

  send(event: UiEvent): UiRequest[] {
    const step = reduce(this.ui, event, this.doc, CANVAS);
    this.ui = step.ui;
    for (const request of step.requests) {
      if (request.kind === 'edit') {
        const result = applyEdit(this.doc, request.edit);
        this.doc = result.doc;
        if (request.select === 'created') this.ui = { ...this.ui, selection: result.created };
      } else if (request.kind === 'undo') this.undone += 1;
      else if (request.kind === 'redo') this.redone += 1;
      else this.fits += 1;
    }
    this.ui = { ...this.ui, selection: pruneSelection(this.doc, this.ui.selection) };
    return step.requests;
  }

  down(world: Point, extra: Partial<Extract<UiEvent, { type: 'pointerDown' }>> = {}): void {
    this.send({
      type: 'pointerDown',
      world,
      client: { x: world.x * VIEW.zoom + VIEW.x, y: world.y * VIEW.zoom + VIEW.y },
      button: 0,
      shift: false,
      ctrl: false,
      space: false,
      ...extra,
    });
  }
  move(world: Point): void {
    this.send({
      type: 'pointerMove',
      world,
      client: { x: world.x * VIEW.zoom + VIEW.x, y: world.y * VIEW.zoom + VIEW.y },
    });
  }
  up(world: Point): void {
    this.send({
      type: 'pointerUp',
      world,
      client: { x: world.x * VIEW.zoom + VIEW.x, y: world.y * VIEW.zoom + VIEW.y },
    });
  }
  key(key: string, shift = false, ctrl = false): UiRequest[] {
    return this.send({ type: 'key', key, shift, ctrl });
  }
  place(type: string, at: Point): ObjectRef {
    this.send({ type: 'drop', objectType: type, world: at });
    return this.ui.selection[0]!;
  }
}

describe('putting parts down', () => {
  it('a drop from the tray adds the part at the snapped point and selects it', () => {
    const b = new Bench();
    const ref = b.place('resistor', { x: 100.4, y: -50.2 });
    assert.equal(b.doc.parts.length, 1);
    const part = b.doc.parts[0]!;
    assert.ok(Math.abs(part.x / SNAP - Math.round(part.x / SNAP)) < 1e-9);
    assert.deepEqual(b.ui.selection, [ref]);
  });

  it('click to arm, then click the bench: one part, and the tray is disarmed', () => {
    const b = new Bench();
    b.send({ type: 'arm', objectType: 'led' });
    assert.equal(b.ui.armed, 'led');
    b.down({ x: -200, y: -100 });
    b.up({ x: -200, y: -100 });
    assert.equal(b.doc.parts.length, 1);
    assert.equal(b.ui.armed, null);
  });

  it('with shift held the part stays armed, to put several down', () => {
    const b = new Bench();
    b.send({ type: 'arm', objectType: 'led' });
    b.down({ x: -200, y: -100 }, { shift: true });
    b.up({ x: -200, y: -100 });
    b.down({ x: -180, y: -100 }, { shift: true });
    b.up({ x: -180, y: -100 });
    assert.equal(b.doc.parts.length, 2);
    assert.equal(b.ui.armed, 'led');
  });

  it('Escape puts an armed part back, and a right click does too', () => {
    const b = new Bench();
    b.send({ type: 'arm', objectType: 'led' });
    b.key('Escape');
    assert.equal(b.ui.armed, null);
    b.send({ type: 'arm', objectType: 'led' });
    b.down({ x: 0, y: 0 }, { button: 2 });
    assert.equal(b.ui.armed, null);
    assert.equal(b.doc.parts.length, 0);
  });

  it('Enter on a tray item puts the part at the keyboard cursor', () => {
    const b = new Bench();
    b.key('ArrowRight');
    b.key('ArrowRight', true);
    const cursor = b.ui.cursor;
    b.send({ type: 'placeAtCursor', objectType: 'resistor' });
    assert.deepEqual([b.doc.parts[0]!.x, b.doc.parts[0]!.y], [cursor.x, cursor.y]);
    assert.equal(b.ui.selection.length, 1);
  });

  it('does the same with an armed part and Enter on the bench', () => {
    const b = new Bench();
    b.send({ type: 'arm', objectType: 'resistor' });
    b.key('ArrowDown');
    b.key('Enter');
    assert.equal(b.doc.parts.length, 1);
    assert.equal(b.ui.armed, null);
  });
});

describe('selecting', () => {
  it('a click selects the top-most object, an empty click clears', () => {
    const b = new Bench();
    const r = b.place('resistor', { x: 0, y: 40 });
    b.ui = { ...b.ui, selection: [] };
    b.down({ x: 0, y: 40 });
    b.up({ x: 0, y: 40 });
    assert.deepEqual(b.ui.selection, [r]);
    b.down({ x: 500, y: 300 });
    b.up({ x: 500, y: 300 });
    assert.deepEqual(b.ui.selection, []);
  });

  it('shift-click adds, and removes an object that is already selected', () => {
    const b = new Bench();
    const a = b.place('resistor', { x: -300, y: -200 });
    const c = b.place('led', { x: -250, y: -200 });
    b.ui = { ...b.ui, selection: [] };
    b.down({ x: -300, y: -200 });
    b.up({ x: -300, y: -200 });
    b.down({ x: -250, y: -200 }, { shift: true });
    b.up({ x: -250, y: -200 });
    assert.deepEqual(b.ui.selection, [a, c]);
    b.down({ x: -250, y: -200 }, { shift: true });
    b.up({ x: -250, y: -200 });
    assert.deepEqual(b.ui.selection, [a]);
    assert.equal(b.ui.mode.kind, 'idle', 'removing from the selection starts no drag');
  });

  it('a marquee selects what it meets, and shift keeps the earlier selection', () => {
    const b = new Bench();
    const a = b.place('resistor', { x: -300, y: -200 });
    b.place('led', { x: 300, y: -200 });
    b.ui = { ...b.ui, selection: [] };
    b.down({ x: -320, y: -220 });
    b.move({ x: -280, y: -180 });
    assert.deepEqual(b.ui.selection, [a]);
    b.up({ x: -280, y: -180 });
    assert.equal(b.ui.mode.kind, 'idle');
    assert.deepEqual(b.ui.selection, [a]);
    b.down({ x: 280, y: -220 }, { shift: true });
    b.move({ x: 320, y: -180 });
    b.up({ x: 320, y: -180 });
    assert.equal(b.ui.selection.length, 2);
  });

  it('Ctrl+A selects everything', () => {
    const b = new Bench();
    b.place('resistor', { x: -300, y: -200 });
    b.key('a', false, true);
    assert.equal(b.ui.selection.length, 2, 'the board and the resistor');
  });

  it('Enter picks up what is under the keyboard cursor', () => {
    const b = new Bench();
    const r = b.place('resistor', { x: 0, y: -200 });
    b.ui = { ...b.ui, selection: [], cursor: { x: 0, y: -200 } };
    b.key('Enter');
    assert.deepEqual(b.ui.selection, [r]);
    b.ui = { ...b.ui, cursor: { x: 400, y: 300 } };
    b.key('Enter');
    assert.deepEqual(b.ui.selection, []);
  });

  it('selecting from the list', () => {
    const b = new Bench();
    const r = b.place('resistor', { x: 0, y: -200 });
    b.send({ type: 'select', refs: [], additive: false });
    assert.deepEqual(b.ui.selection, []);
    b.send({ type: 'select', refs: [r], additive: true });
    assert.deepEqual(b.ui.selection, [r]);
  });
});

describe('moving', () => {
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;

  it('a drag moves the object by a snapped offset, and the document changes on release', () => {
    const b = new Bench();
    const r = b.place('resistor', { x: -300, y: -200 });
    const start = { x: b.doc.parts[0]!.x, y: b.doc.parts[0]!.y };
    b.ui = { ...b.ui, selection: [] };
    b.down(start);
    b.move({ x: start.x + 29.7, y: start.y + 9.1 });
    assert.equal(b.doc.parts[0]!.x, start.x, 'unchanged until the release');
    assert.equal(b.ui.mode.kind, 'dragging');
    b.up({ x: start.x + 29.7, y: start.y + 9.1 });
    const part = b.doc.parts[0]!;
    assert.ok(near(part.x, start.x + Math.round(29.7 / SNAP) * SNAP));
    assert.ok(near(part.y, start.y + Math.round(9.1 / SNAP) * SNAP));
    assert.deepEqual(b.ui.selection, [r]);
  });

  it('a press that barely moves is a click, not a move', () => {
    const b = new Bench();
    b.place('resistor', { x: -300, y: -200 });
    const start = { x: b.doc.parts[0]!.x, y: b.doc.parts[0]!.y };
    b.down(start);
    b.move({ x: start.x + 1, y: start.y });
    b.up({ x: start.x + 1, y: start.y });
    assert.deepEqual([b.doc.parts[0]!.x, b.doc.parts[0]!.y], [start.x, start.y]);
  });

  it('a group moves together, and stays on the table', () => {
    const b = new Bench();
    b.place('resistor', { x: 590, y: 0 });
    b.place('led', { x: 560, y: 0 });
    const gap = b.doc.parts[0]!.x - b.doc.parts[1]!.x;
    b.key('a', false, true);
    b.down({ x: b.doc.parts[1]!.x, y: 0 });
    b.move({ x: 900, y: 0 });
    b.up({ x: 900, y: 0 });
    for (const p of b.doc.parts) assert.ok(p.x <= TABLE.x + TABLE.w);
    assert.ok(near(b.doc.parts[0]!.x - b.doc.parts[1]!.x, gap), 'the gap between them is kept');
  });

  it('Escape in the middle of a drag cancels it', () => {
    const b = new Bench();
    b.place('resistor', { x: -300, y: -200 });
    const start = { x: b.doc.parts[0]!.x, y: b.doc.parts[0]!.y };
    b.down(start);
    b.move({ x: start.x + 100, y: start.y });
    b.key('Escape');
    b.up({ x: start.x + 100, y: start.y });
    assert.equal(b.doc.parts[0]!.x, start.x);
  });

  it('the arrow keys nudge the selection, shift makes a big step, and nudges share a group', () => {
    const b = new Bench();
    b.place('resistor', { x: 0, y: -200 });
    const start = { x: b.doc.parts[0]!.x, y: b.doc.parts[0]!.y };
    const requests = b.key('ArrowRight');
    assert.equal(requests[0]?.kind === 'edit' && requests[0].group, 'nudge');
    assert.ok(near(b.doc.parts[0]!.x, start.x + NUDGE));
    b.key('ArrowDown', true);
    assert.ok(near(b.doc.parts[0]!.y, start.y + 5 * PITCH));
  });

  it('the arrows move the cursor, not a part, when nothing is selected, and keep it on the table', () => {
    const b = new Bench();
    for (let i = 0; i < 200; i += 1) b.key('ArrowLeft', true);
    assert.equal(b.ui.cursor.x, TABLE.x);
    assert.equal(b.doc.boards[0]!.x, 0);
  });
});

describe('editing keys', () => {
  it('R rotates the selection, shift+R the other way', () => {
    const b = new Bench();
    b.place('resistor', { x: 0, y: -200 });
    b.key('r');
    assert.equal(b.doc.parts[0]!.rotation, 90);
    b.key('R', true);
    b.key('r', true);
    assert.equal(b.doc.parts[0]!.rotation, 270);
  });

  it('Delete removes the selection and clears it', () => {
    const b = new Bench();
    b.place('resistor', { x: 0, y: -200 });
    b.key('Delete');
    assert.equal(b.doc.parts.length, 0);
    assert.deepEqual(b.ui.selection, []);
    assert.deepEqual(b.key('Backspace'), []);
  });

  it('Ctrl+D duplicates, offset, and selects the copy', () => {
    const b = new Bench();
    const first = b.place('resistor', { x: 0, y: -200 });
    b.key('d', false, true);
    assert.equal(b.doc.parts.length, 2);
    assert.notDeepEqual(b.ui.selection, [first]);
    assert.equal(b.ui.selection.length, 1);
    assert.ok(hitTest(b.doc, { x: 4 * PITCH, y: -200 + 4 * PITCH }) !== undefined);
  });

  it('Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y ask for undo and redo', () => {
    const b = new Bench();
    b.key('z', false, true);
    b.key('Z', true, true);
    b.key('y', false, true);
    assert.deepEqual([b.undone, b.redone], [1, 2]);
  });

  it('letters without a selection do nothing, and keys with Ctrl are not typed as tools', () => {
    const b = new Bench();
    assert.deepEqual(b.key('r'), []);
    assert.deepEqual(b.key('d', false, true), []);
    b.key('h');
    assert.equal(b.ui.tool, 'pan');
    b.key('v');
    assert.equal(b.ui.tool, 'select');
    b.key('0');
    assert.equal(b.fits, 1);
  });
});

describe('the view', () => {
  it('the wheel zooms about the pointer', () => {
    const b = new Bench();
    const anchor = { x: 300, y: 200 };
    const before = screenToWorld(b.ui.view, anchor);
    b.send({ type: 'wheel', client: anchor, deltaY: -240 });
    assert.ok(b.ui.view.zoom > 1);
    const after = screenToWorld(b.ui.view, anchor);
    assert.ok(Math.abs(before.x - after.x) < 1e-9 && Math.abs(before.y - after.y) < 1e-9);
  });

  it('+ and - zoom about the middle of the canvas, 0 asks to fit', () => {
    const b = new Bench();
    b.key('+');
    assert.equal(b.ui.view.zoom, 1.25);
    b.key('-');
    b.key('-');
    assert.ok(Math.abs(b.ui.view.zoom - 0.8) < 1e-9);
  });

  it('dragging with the middle button, the pan tool, or space pans', () => {
    for (const how of ['middle', 'tool', 'space'] as const) {
      const b = new Bench();
      if (how === 'tool') b.send({ type: 'setTool', tool: 'pan' });
      b.place('resistor', { x: 0, y: -200 });
      const x0 = b.ui.view.x;
      b.down({ x: 0, y: -200 }, { button: how === 'middle' ? 1 : 0, space: how === 'space' });
      b.send({ type: 'pointerMove', world: { x: 40, y: -200 }, client: { x: 600 + 40, y: 150 } });
      b.up({ x: 50, y: -200 });
      assert.equal(b.ui.view.x, x0 + 40, how);
      assert.equal(b.doc.parts[0]!.x, 0, `${how}: nothing was moved`);
    }
  });
});

describe('after edits', () => {
  it('drops from the selection what no longer exists', () => {
    const b = new Bench();
    const r = b.place('resistor', { x: 0, y: -200 });
    assert.deepEqual(pruneSelection(createBench('x', 'y', NOW), [r]), []);
  });
});

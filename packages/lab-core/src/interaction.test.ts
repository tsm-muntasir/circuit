import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { applyEdit, createBench, dependentsOf, hitTest, TABLE } from './document.ts';
import type { BenchDocument, ObjectRef } from './document.ts';
import { PITCH } from './geometry.ts';
import type { Point } from './geometry.ts';
import {
  MAX_BENDS,
  NUDGE,
  SNAP,
  holeRadius,
  initialUi,
  pruneSelection,
  reduce,
} from './interaction.ts';
import { holeWorld, seatAt, seatPoint, wirePolyline } from './placement.ts';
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
    const r = b.place('resistor', { x: 0, y: -200 });
    const at = { x: b.doc.parts[0]!.x, y: b.doc.parts[0]!.y };
    b.ui = { ...b.ui, selection: [] };
    b.down(at);
    b.up(at);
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

describe('drawing wires', () => {
  const holeAtLabel = (b: Bench, hole: string) => holeWorld(b.doc.boards[0]!, hole)!;
  const click = (b: Bench, p: Point, extra: Record<string, unknown> = {}): void => {
    b.down(p, extra);
    b.up(p);
  };

  it('the wire tool: a click on one hole and a click on another make a wire, in the chosen colour', () => {
    const b = new Bench();
    b.send({ type: 'setTool', tool: 'wire' });
    b.send({ type: 'setWireColour', colour: 'blue' });
    click(b, holeAtLabel(b, 't/10/a'));
    assert.equal(b.ui.mode.kind, 'wiring');
    assert.equal(b.doc.wires.length, 0);
    click(b, holeAtLabel(b, 't/30/e'));
    assert.equal(b.doc.wires.length, 1);
    assert.deepEqual(
      [b.doc.wires[0]!.a, b.doc.wires[0]!.b, b.doc.wires[0]!.colour],
      [
        { kind: 'hole', boardId: 'b1', hole: 't/10/a' },
        { kind: 'hole', boardId: 'b1', hole: 't/30/e' },
        'blue',
      ],
    );
    assert.deepEqual(b.ui.selection, [{ kind: 'wire', id: 'w1' }]);
    assert.equal(b.ui.mode.kind, 'idle');
    assert.equal(b.ui.tool, 'wire', 'the tool stays, for the next wire');
  });

  it('clicks on empty bench between the holes are bends of the wire', () => {
    const b = new Bench();
    b.send({ type: 'setTool', tool: 'wire' });
    click(b, holeAtLabel(b, 't/10/a'));
    click(b, { x: -30, y: 0 });
    click(b, { x: 20, y: 0 });
    click(b, holeAtLabel(b, 't/40/a'));
    assert.equal(b.doc.wires[0]!.route.length, 2);
    assert.equal(wirePolyline(b.doc, b.doc.wires[0]!).length, 4);
  });

  it('does nothing for a click on empty bench with no wire begun, or on the hole it began in', () => {
    const b = new Bench();
    b.send({ type: 'setTool', tool: 'wire' });
    click(b, { x: 400, y: 300 });
    assert.equal(b.ui.mode.kind, 'idle');
    const start = holeAtLabel(b, 't/10/a');
    click(b, start);
    click(b, start);
    assert.equal(b.ui.mode.kind, 'wiring');
    assert.equal(b.doc.wires.length, 0);
  });

  it('keeps count of the bends, and stops at the limit', () => {
    const b = new Bench();
    b.send({ type: 'setTool', tool: 'wire' });
    click(b, holeAtLabel(b, 't/10/a'));
    for (let i = 0; i < MAX_BENDS + 5; i += 1) click(b, { x: -200 + i * 3, y: -100 });
    assert.equal(b.ui.mode.kind === 'wiring' && b.ui.mode.bends.length, MAX_BENDS);
  });

  it('Escape and a right click put the wire down unfinished, and make none', () => {
    const b = new Bench();
    b.send({ type: 'setTool', tool: 'wire' });
    click(b, holeAtLabel(b, 't/10/a'));
    b.key('Escape');
    assert.equal(b.ui.mode.kind, 'idle');
    click(b, holeAtLabel(b, 't/10/a'));
    b.down({ x: 0, y: 0 }, { button: 2 });
    assert.equal(b.ui.mode.kind, 'idle');
    assert.equal(b.doc.wires.length, 0);
  });

  it('shows the end of the wire in the hole it is over, and where the pointer is when over none', () => {
    const b = new Bench();
    b.send({ type: 'setTool', tool: 'wire' });
    click(b, holeAtLabel(b, 't/10/a'));
    const target = holeAtLabel(b, 't/22/c');
    b.move({ x: target.x + 0.4, y: target.y - 0.3 });
    assert.deepEqual(b.ui.mode.kind === 'wiring' && b.ui.mode.current, target);
    b.move({ x: 300, y: 250 });
    assert.ok(
      b.ui.mode.kind === 'wiring' &&
        b.ui.mode.current.x === 300 + (300 % SNAP > SNAP / 2 ? SNAP - (300 % SNAP) : -(300 % SNAP)),
    );
  });

  it('is refused, and the reason is in the log of edits, when the hole is already taken', () => {
    const b = new Bench();
    b.doc = applyEdit(b.doc, {
      type: 'addWire',
      a: { kind: 'hole', boardId: 'b1', hole: 't/10/a' },
      b: { kind: 'hole', boardId: 'b1', hole: 't/20/a' },
      colour: 'red',
    }).doc;
    b.send({ type: 'setTool', tool: 'wire' });
    click(b, holeAtLabel(b, 't/10/a'));
    click(b, holeAtLabel(b, 't/40/a'));
    assert.equal(b.doc.wires.length, 1, 'the second wire was refused by the edit');
  });

  it('is done from the keyboard the same way: W, Enter on a hole, the arrows from hole to hole, Enter again', () => {
    const b = new Bench();
    const first = holeAtLabel(b, 't/10/a');
    b.ui = { ...b.ui, cursor: { x: first.x + 0.6, y: first.y - 0.6 } };
    b.key('w');
    assert.equal(b.ui.tool, 'wire');
    assert.deepEqual(b.ui.cursor, first, 'the cursor goes into the nearest hole');
    b.key('Enter');
    assert.equal(b.ui.mode.kind, 'wiring');
    for (let i = 0; i < 5; i += 1) b.key('ArrowRight');
    b.key('ArrowDown');
    b.key('ArrowDown');
    b.key('Enter');
    assert.equal(b.doc.wires.length, 1);
    assert.deepEqual(b.doc.wires[0]!.b, { kind: 'hole', boardId: 'b1', hole: 't/15/c' });
  });

  it('with the wire tool the arrows do not move a selected part, and Shift takes bigger steps', () => {
    const b = new Bench();
    b.place('resistor', { x: 0, y: -200 });
    const x = b.doc.parts[0]!.x;
    b.send({ type: 'setTool', tool: 'wire' });
    b.key('ArrowRight');
    assert.equal(b.doc.parts[0]!.x, x);
    const cursor = b.ui.cursor.x;
    b.key('ArrowRight', true);
    assert.ok(b.ui.cursor.x - cursor > 10);
  });

  it('picking a part from the library leaves the wire tool', () => {
    const b = new Bench();
    b.send({ type: 'setTool', tool: 'wire' });
    b.send({ type: 'arm', objectType: 'led' });
    assert.equal(b.ui.tool, 'select');
  });
});

describe('selecting and changing wires', () => {
  function wired(): Bench {
    const b = new Bench();
    b.doc = applyEdit(b.doc, {
      type: 'addWire',
      a: { kind: 'hole', boardId: 'b1', hole: 't/10/a' },
      b: { kind: 'hole', boardId: 'b1', hole: 't/30/a' },
      colour: 'green',
    }).doc;
    return b;
  }
  const middle = (b: Bench) => {
    const line = wirePolyline(b.doc, b.doc.wires[0]!);
    return line[Math.floor(line.length / 2)]!;
  };

  it('a click on a wire selects it, over the board under it, and Delete removes it', () => {
    const b = wired();
    b.down(middle(b));
    b.up(middle(b));
    assert.deepEqual(b.ui.selection, [{ kind: 'wire', id: 'w1' }]);
    assert.equal(b.ui.mode.kind, 'idle', 'a wire alone is not dragged: it is held by its ends');
    b.key('Delete');
    assert.equal(b.doc.wires.length, 0);
  });

  it('dragging a selected wire by an end moves that end to the hole it is released over', () => {
    const b = wired();
    b.ui = { ...b.ui, selection: [{ kind: 'wire', id: 'w1' }] };
    const end = holeWorld(b.doc.boards[0]!, 't/30/a')!;
    const target = holeWorld(b.doc.boards[0]!, 't/45/c')!;
    b.down(end);
    assert.equal(b.ui.mode.kind, 'endDrag');
    b.move(target);
    b.up(target);
    assert.deepEqual(b.doc.wires[0]!.b, { kind: 'hole', boardId: 'b1', hole: 't/45/c' });
    assert.deepEqual(b.doc.wires[0]!.a, { kind: 'hole', boardId: 'b1', hole: 't/10/a' });
  });

  it('released over no hole, the end comes out and hangs free', () => {
    const b = wired();
    b.ui = { ...b.ui, selection: [{ kind: 'wire', id: 'w1' }] };
    const end = holeWorld(b.doc.boards[0]!, 't/10/a')!;
    b.down(end);
    b.move({ x: -60, y: -10 });
    b.up({ x: -60, y: -10 });
    assert.equal(b.doc.wires[0]!.a.kind, 'free');
  });

  it('Escape in the middle of moving an end leaves the wire as it was', () => {
    const b = wired();
    b.ui = { ...b.ui, selection: [{ kind: 'wire', id: 'w1' }] };
    b.down(holeWorld(b.doc.boards[0]!, 't/10/a')!);
    b.move({ x: -300, y: -150 });
    b.key('Escape');
    b.up({ x: -300, y: -150 });
    assert.equal(b.doc.wires[0]!.a.kind, 'hole');
  });

  it('a wire in a selection with other things is carried by them, not dragged by itself', () => {
    const b = wired();
    b.key('a', false, true);
    assert.equal(b.ui.selection.length, 2);
    b.down({ x: 0, y: 40 });
    assert.equal(
      b.ui.mode.kind === 'dragging' && b.ui.mode.refs.every((r) => r.kind !== 'wire'),
      true,
    );
  });

  it('what moves with a board is the parts seated in it and the wires with both ends in it', () => {
    const b = wired();
    b.place('resistor', { x: 0, y: -200 });
    b.doc = applyEdit(b.doc, { type: 'seatPart', partId: 'p1', boardId: 'b1', hole: 't/50/c' }).doc;
    const deps = dependentsOf(b.doc, [{ kind: 'board', id: 'b1' }]);
    assert.deepEqual(deps, [
      { kind: 'part', id: 'p1' },
      { kind: 'wire', id: 'w1' },
    ]);
    assert.deepEqual(dependentsOf(b.doc, [{ kind: 'part', id: 'p1' }]), []);
    assert.deepEqual(
      dependentsOf(b.doc, [
        { kind: 'board', id: 'b1' },
        { kind: 'part', id: 'p1' },
      ]),
      [{ kind: 'wire', id: 'w1' }],
    );
  });

  it('a hole is easier to hit when the view is zoomed out', () => {
    assert.ok(holeRadius(0.3) > holeRadius(5));
    assert.ok(holeRadius(100) >= 1.3);
  });
});

describe('drawing leads from instruments', () => {
  const click = (b: Bench, p: Point): void => {
    b.down(p);
    b.up(p);
  };

  it('a click on a socket and a click on a hole make a banana lead, which is longer than a jumper', () => {
    const b = new Bench();
    b.place('psu', { x: -300, y: -200 });
    b.send({ type: 'setTool', tool: 'wire' });
    const post = seatPoint(b.doc, { kind: 'jack', instrumentId: 'i1', jack: 'POS' })!;
    click(b, post);
    assert.equal(b.ui.mode.kind, 'wiring');
    click(b, holeWorld(b.doc.boards[0]!, 't/10/a')!);
    assert.equal(b.doc.wires.length, 1);
    const wire = b.doc.wires[0]!;
    assert.equal(wire.kind, 'banana');
    assert.deepEqual(wire.a, { kind: 'jack', instrumentId: 'i1', jack: 'POS' });
    assert.ok(wire.length >= 250);
  });

  it('a click on the lead of a part clips it: an alligator lead, and it needs no hole', () => {
    const b = new Bench();
    const part = b.place('resistor', { x: -300, y: -100 });
    b.place('dmm', { x: -300, y: -250 });
    b.send({ type: 'setTool', tool: 'wire' });
    const lead = seatPoint(b.doc, { kind: 'terminal', partId: part.id, terminal: 'A' })!;
    const jack = seatPoint(b.doc, { kind: 'jack', instrumentId: 'i1', jack: 'COM' })!;
    click(b, jack);
    click(b, lead);
    const wire = b.doc.wires[0]!;
    assert.equal(wire.kind, 'alligator');
    assert.deepEqual(wire.b, { kind: 'terminal', partId: part.id, terminal: 'A' });
  });

  it('a click on a lead that is in a hole clips the lead and does not try to use the hole', () => {
    const b = new Bench();
    const part = b.place('resistor', { x: -300, y: -100 });
    applyAndKeep(b, {
      type: 'seatPart',
      partId: part.id,
      boardId: 'b1',
      hole: 't/10/e',
    });
    b.place('dmm', { x: -300, y: -250 });
    b.send({ type: 'setTool', tool: 'wire' });
    click(b, seatPoint(b.doc, { kind: 'jack', instrumentId: 'i1', jack: 'VOHM' })!);
    click(b, holeWorld(b.doc.boards[0]!, 't/10/e')!);
    assert.deepEqual(b.doc.wires[0]!.b, { kind: 'terminal', partId: part.id, terminal: 'A' });
  });

  it('a socket is bigger than a hole: a click a little off still lands in it', () => {
    const b = new Bench();
    b.place('psu', { x: -300, y: -200 });
    const post = seatPoint(b.doc, { kind: 'jack', instrumentId: 'i1', jack: 'NEG' })!;
    const hit = seatAt(b.doc, { x: post.x + 2.5, y: post.y - 1 }, PITCH * 0.55);
    assert.deepEqual(hit?.seat, { kind: 'jack', instrumentId: 'i1', jack: 'NEG' });
    assert.equal(seatAt(b.doc, { x: post.x + 40, y: post.y + 40 }, PITCH * 0.55), undefined);
  });

  it('the end of a lead can be dragged from one socket to another', () => {
    const b = new Bench();
    b.place('dmm', { x: -300, y: -250 });
    applyAndKeep(b, {
      type: 'addWire',
      a: { kind: 'jack', instrumentId: 'i1', jack: 'COM' },
      b: { kind: 'hole', boardId: 'b1', hole: 't/10/a' },
      colour: 'black',
    });
    b.send({ type: 'select', refs: [{ kind: 'wire', id: 'w1' }], additive: false });
    b.send({ type: 'setTool', tool: 'select' });
    const from = seatPoint(b.doc, b.doc.wires[0]!.a)!;
    const to = seatPoint(b.doc, { kind: 'jack', instrumentId: 'i1', jack: 'VOHM' })!;
    b.down(from);
    assert.equal(b.ui.mode.kind, 'endDrag');
    b.move(to);
    b.up(to);
    assert.deepEqual(b.doc.wires[0]!.a, { kind: 'jack', instrumentId: 'i1', jack: 'VOHM' });
  });
});

function applyAndKeep(b: Bench, edit: Parameters<typeof applyEdit>[1]): void {
  const r = applyEdit(b.doc, edit);
  assert.equal(r.error, undefined, `${edit.type}: ${r.error}`);
  b.doc = r.doc;
}

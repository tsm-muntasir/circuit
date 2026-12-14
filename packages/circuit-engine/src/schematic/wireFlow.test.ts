import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compile } from '../compile/compile.ts';
import { solveDC } from '../analysis/dc.ts';
import type { DCSolved } from '../analysis/types.ts';
import { approxEqual } from '../verify/tolerances.ts';
import { createSeriesParallelDocument, createVoltageDividerDocument } from './samples.ts';
import { addComponent, addWire } from './commands.ts';
import { createEmptyDocument } from './types.ts';
import { deriveWireFlows, wireCurrent } from './wireFlow.ts';

function flowsOf(doc: ReturnType<typeof createVoltageDividerDocument>['doc']) {
  const compiled = compile(doc);
  assert.ok(compiled.circuit);
  const solved = solveDC(compiled.circuit) as DCSolved;
  assert.equal(solved.status, 'ok');
  const flows = deriveWireFlows(doc, compiled.terminalNodes);
  const current = (id: string) =>
    wireCurrent(flows.terms[id] ?? [], (ref) => solved.elements[ref]?.current);
  return { flows, current, solved };
}

/** The wire whose ends are these two parts' terminals, in either order. */
function wireBetween(
  doc: ReturnType<typeof createVoltageDividerDocument>['doc'],
  ids: Record<string, string>,
  a: [string, string],
  b: [string, string],
): { id: string; forward: boolean } {
  const hit = (e: { kind: string; componentId?: string; terminal?: string }, k: [string, string]) =>
    e.kind === 'terminal' && e.componentId === ids[k[0]] && e.terminal === k[1];
  for (const wire of Object.values(doc.wires)) {
    if (hit(wire.from, a) && hit(wire.to, b)) return { id: wire.id, forward: true };
    if (hit(wire.from, b) && hit(wire.to, a)) return { id: wire.id, forward: false };
  }
  throw new Error('no such wire');
}

describe('wire currents of the voltage divider (golden case 1)', () => {
  const { doc, ids } = createVoltageDividerDocument();

  it('every wire is determined, and the series loop carries the same current 3.333 mA', () => {
    const { flows, current } = flowsOf(doc);
    assert.deepEqual(flows.undetermined, []);
    const expected = 10 / 3000;
    // V1.P -> R1.A is drawn in the direction the current flows out of the source's positive terminal.
    const w1 = wireBetween(doc, ids, ['v1', 'P'], ['r1', 'A']);
    assert.ok(approxEqual(current(w1.id) * (w1.forward ? 1 : -1), expected, { rtol: 1e-9 }));
    // R1.B -> R2.A carries the same current in the same sense (from R1 towards R2).
    const w2 = wireBetween(doc, ids, ['r1', 'B'], ['r2', 'A']);
    assert.ok(approxEqual(current(w2.id) * (w2.forward ? 1 : -1), expected, { rtol: 1e-9 }));
    // R2.B -> ground carries it on to ground, and ground back to V1.N closes the loop.
    const w3 = wireBetween(doc, ids, ['r2', 'B'], ['g2', 'G']);
    assert.ok(approxEqual(current(w3.id) * (w3.forward ? 1 : -1), expected, { rtol: 1e-9 }));
    const w4 = wireBetween(doc, ids, ['v1', 'N'], ['g1', 'G']);
    // Into V1's negative terminal from ground: ground -> V1.N is the direction of flow.
    assert.ok(approxEqual(current(w4.id) * (w4.forward ? -1 : 1), expected, { rtol: 1e-9 }));
  });
});

describe('wire currents with a junction (golden case 2)', () => {
  const { doc, ids } = createSeriesParallelDocument();

  it('splits 1.5 A into 1 A and 0.5 A at the junction, and the branches add back up', () => {
    const { flows, current } = flowsOf(doc);
    assert.deepEqual(flows.undetermined, []);
    const into = (a: [string, string], b: [string, string]) => {
      const w = wireBetween(doc, ids, a, b);
      return current(w.id) * (w.forward ? 1 : -1);
    };
    // r1.B is wired to the junction, so look the junction wires up by their part end instead.
    const toR2 = Object.values(doc.wires).find(
      (w) => w.to.kind === 'terminal' && w.to.componentId === ids['r2'] && w.to.terminal === 'A',
    )!;
    const toR3 = Object.values(doc.wires).find(
      (w) => w.to.kind === 'terminal' && w.to.componentId === ids['r3'] && w.to.terminal === 'A',
    )!;
    const fromR1 = Object.values(doc.wires).find(
      (w) =>
        w.from.kind === 'terminal' && w.from.componentId === ids['r1'] && w.from.terminal === 'B',
    )!;
    assert.ok(approxEqual(current(fromR1.id), 1.5, { rtol: 1e-9 }));
    // The junction sits at 12 - 1.5 * 4 = 6 V, so R2 (6 ohm) takes 1 A and R3 (12 ohm) takes 0.5 A.
    assert.ok(approxEqual(current(toR2.id), 1, { rtol: 1e-9 }));
    assert.ok(approxEqual(current(toR3.id), 0.5, { rtol: 1e-9 }));
    assert.ok(approxEqual(current(toR2.id) + current(toR3.id), current(fromR1.id), { rtol: 1e-9 }));
    // And the source's wire carries the full current.
    assert.ok(approxEqual(Math.abs(into(['v1', 'P'], ['r1', 'A'])), 1.5, { rtol: 1e-9 }));
  });
});

describe('wires the drawing does not determine', () => {
  it('leaves out a loop of wires, because the split between the paths is not fixed', () => {
    let doc = createEmptyDocument('d', 'loop', '2026-01-01T00:00:00.000Z');
    const place = (x: number, y: number) => {
      const edit = addComponent(doc, { type: 'resistor', position: { x, y } });
      assert.ok(edit.ok);
      doc = edit.doc;
      return edit.id;
    };
    const r1 = place(200, 100);
    const r2 = place(400, 100);
    const r3 = place(300, 300);
    const connect = (a: string, ta: string, b: string, tb: string) => {
      const edit = addWire(
        doc,
        { kind: 'terminal', componentId: a, terminal: ta },
        { kind: 'terminal', componentId: b, terminal: tb },
        [],
      );
      assert.ok(edit.ok, edit.ok ? '' : edit.error);
      doc = edit.doc;
    };
    connect(r1, 'B', r2, 'A');
    connect(r2, 'A', r3, 'A');
    connect(r3, 'A', r1, 'B');
    const flows = deriveWireFlows(doc, {});
    assert.equal(flows.undetermined.length, 3);
    assert.deepEqual(flows.terms, {});
  });

  it('leaves out a network that a net label or a second ground ties to terminals elsewhere', () => {
    const { doc, ids } = createVoltageDividerDocument();
    const nodes = { ...compile(doc).terminalNodes };
    const n2 = nodes[`${ids['r2']}.A`]!;
    // As if a net label made R2.B part of the same node as R1.B and R2.A: the wires among those two terminals
    // then do not carry all of that node's current.
    nodes[`${ids['r2']}.B`] = n2;
    const flows = deriveWireFlows(doc, nodes);
    const between = wireBetween(doc, ids, ['r1', 'B'], ['r2', 'A']);
    assert.deepEqual(flows.undetermined, [between.id]);
    assert.equal(Object.keys(flows.terms).length, Object.keys(doc.wires).length - 1);
  });
});

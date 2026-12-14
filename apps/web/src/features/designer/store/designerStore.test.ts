import { COMPONENT_DEFS, compile, createEmptyDocument, currentDocument } from '@eee/circuit-engine';
import { beforeEach, describe, expect, it } from 'vitest';
import { createDesignerStore, fitViewport, zoomAround } from './designerStore';

function freshStore() {
  return createDesignerStore(createEmptyDocument('d', 'Test', '2026-01-01T00:00:00.000Z'));
}

describe('designer store', () => {
  let store: ReturnType<typeof freshStore>;
  beforeEach(() => {
    store = freshStore();
  });

  const doc = () => currentDocument(store.getState().session);

  it('places a part, selects it, and supports undo and redo', () => {
    store.getState().placeComponent('resistor', { x: 100, y: 100 });
    expect(Object.keys(doc().components)).toEqual(['c1']);
    expect(store.getState().session.selection.componentIds).toEqual(['c1']);
    store.getState().undo();
    expect(Object.keys(doc().components)).toEqual([]);
    store.getState().redo();
    expect(Object.keys(doc().components)).toEqual(['c1']);
  });

  it('wires two terminals and the compiler sees one node', () => {
    const s = store.getState();
    s.placeComponent('resistor', { x: 100, y: 100 });
    s.placeComponent('resistor', { x: 300, y: 100 });
    store
      .getState()
      .completeWire(
        { endpoint: { kind: 'terminal', componentId: 'c1', terminal: 'B' } },
        { endpoint: { kind: 'terminal', componentId: 'c2', terminal: 'A' } },
        [],
      );
    const nodes = compile(doc()).terminalNodes;
    expect(nodes['c1.B']).toBe(nodes['c2.A']);
  });

  it('reports an invalid parameter value and keeps the old one', () => {
    store.getState().placeComponent('resistor', { x: 0, y: 0 });
    const message = store.getState().setParameter('c1', 'resistance', '-5');
    expect(message).toMatch(/Resistance/);
    expect(doc().components['c1']!.params['resistance']).toBe(1000);
    expect(store.getState().setParameter('c1', 'resistance', '4.7k')).toBeNull();
    expect(doc().components['c1']!.params['resistance']).toBe(4700);
  });

  it('rejects a duplicate reference', () => {
    store.getState().placeComponent('resistor', { x: 0, y: 0 });
    store.getState().placeComponent('resistor', { x: 100, y: 0 });
    expect(store.getState().setReference('c2', 'R1')).toMatch(/already used/);
  });

  it('opens an example and starts a fresh history', () => {
    store.getState().openSample('divider');
    expect(Object.keys(doc().components).length).toBe(5);
    expect(store.getState().session.history.past).toHaveLength(0);
  });

  it('arming a part to place clears the wire tool, and choosing a tool disarms it', () => {
    store.getState().setTool('wire');
    store.getState().armPlacing('diode');
    expect(store.getState().tool).toBe('select');
    expect(store.getState().placing).toBe('diode');
    store.getState().setTool('pan');
    expect(store.getState().placing).toBeNull();
  });

  it('knows a symbol for every part it can place', () => {
    for (const type of Object.keys(COMPONENT_DEFS)) {
      const fresh = freshStore();
      fresh.getState().placeComponent(type as keyof typeof COMPONENT_DEFS, { x: 0, y: 0 });
      expect(Object.keys(currentDocument(fresh.getState().session).components)).toHaveLength(1);
    }
  });
});

describe('viewport maths', () => {
  it('keeps the point under the cursor fixed while zooming', () => {
    const before = { x: 50, y: 30, zoom: 1 };
    const anchor = { x: 200, y: 120 };
    const after = zoomAround(before, 2, anchor);
    const docPoint = {
      x: (anchor.x - before.x) / before.zoom,
      y: (anchor.y - before.y) / before.zoom,
    };
    expect(docPoint.x * after.zoom + after.x).toBeCloseTo(anchor.x);
    expect(docPoint.y * after.zoom + after.y).toBeCloseTo(anchor.y);
  });

  it('limits the zoom range', () => {
    expect(zoomAround({ x: 0, y: 0, zoom: 3.9 }, 10, { x: 0, y: 0 }).zoom).toBe(4);
    expect(zoomAround({ x: 0, y: 0, zoom: 0.3 }, 0.01, { x: 0, y: 0 }).zoom).toBe(0.25);
  });

  it('fits a drawing inside the view', () => {
    const store = freshStore();
    store.getState().openSample('divider');
    const sampleDoc = currentDocument(store.getState().session);
    const view = fitViewport(sampleDoc, { width: 800, height: 600 });
    expect(view.zoom).toBeGreaterThan(0.25);
    expect(view.zoom).toBeLessThanOrEqual(1.5);
  });
});

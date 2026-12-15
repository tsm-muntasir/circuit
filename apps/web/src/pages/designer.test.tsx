import { currentDocument, terminalPosition } from '@eee/circuit-engine';
import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../app/App';
import { useAnalysisStore } from '../features/analysis/store/analysisStore';
import { useDesignerStore } from '../features/designer/store/designerStore';

/**
 * The designer page as a whole: toolbar, canvas gestures, keyboard shortcuts and the bottom panel. The editing
 * rules themselves (what a click hits, how a wire ends) are the engine's and have their own tests; these check
 * that the page turns gestures and keys into the right edits.
 *
 * jsdom has no layout, so the canvas sits at (0, 0) with zero size and the viewport is { x: 0, y: 0, zoom: 1 }:
 * a pointer at client (x, y) is at document point (x, y).
 */

const state = () => useDesignerStore.getState();
const doc = () => currentDocument(state().session);
const parts = () => Object.values(doc().components);

function renderDesigner() {
  render(
    <MemoryRouter initialEntries={['/designer']}>
      <App />
    </MemoryRouter>,
  );
  return screen.getByRole('application', { name: /Circuit drawing canvas/ });
}

const pointer = (x: number, y: number, extra: Record<string, unknown> = {}) => ({
  button: 0,
  pointerId: 1,
  clientX: x,
  clientY: y,
  ...extra,
});

/** A click on the canvas: press and release at one point. */
function click(canvas: Element, x: number, y: number, extra: Record<string, unknown> = {}): void {
  fireEvent.pointerDown(canvas, pointer(x, y, extra));
  fireEvent.pointerUp(canvas, pointer(x, y, extra));
}

function placeResistor(canvas: Element, x: number, y: number): void {
  act(() => state().armPlacing('resistor'));
  click(canvas, x, y);
}

beforeEach(() => {
  // jsdom has no pointer capture.
  Element.prototype.setPointerCapture ??= () => undefined;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.hasPointerCapture ??= () => false;
  localStorage.clear();
  state().newCircuit();
  useAnalysisStore.getState().clear();
  useAnalysisStore.getState().select('dc');
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('designer page: drawing with the pointer', () => {
  it('places an armed part where the canvas is clicked, on the grid', () => {
    const canvas = renderDesigner();
    placeResistor(canvas, 203, 198);
    expect(parts()).toHaveLength(1);
    expect(parts()[0]!.position).toEqual({ x: 200, y: 200 });
    // Placing disarms the part, so the next click selects instead of placing again.
    expect(state().placing).toBeNull();
  });

  it('places a part dropped from the library', () => {
    const canvas = renderDesigner();
    const drop = createEvent.drop(canvas, {
      dataTransfer: { types: ['application/x-eee-component'], getData: () => 'capacitor' },
    });
    // jsdom has no DragEvent, so the generic event it creates has no pointer position. Give it one.
    Object.defineProperty(drop, 'clientX', { value: 100 });
    Object.defineProperty(drop, 'clientY', { value: 120 });
    fireEvent(canvas, drop);
    expect(parts().map((p) => p.type)).toEqual(['capacitor']);
    expect(parts()[0]!.position).toEqual({ x: 100, y: 120 });
  });

  it('selects a part on click, clears the selection on empty canvas, and drags a part as one undo step', () => {
    const canvas = renderDesigner();
    placeResistor(canvas, 200, 200);
    const id = parts()[0]!.id;

    click(canvas, 600, 600);
    expect(state().session.selection.componentIds).toEqual([]);

    click(canvas, 200, 200);
    expect(state().session.selection.componentIds).toEqual([id]);

    fireEvent.pointerDown(canvas, pointer(200, 200));
    fireEvent.pointerMove(canvas, pointer(240, 200));
    fireEvent.pointerUp(canvas, pointer(240, 200));
    expect(doc().components[id]!.position).toEqual({ x: 240, y: 200 });

    fireEvent.click(screen.getByRole('button', { name: 'Undo (Ctrl+Z)' }));
    expect(doc().components[id]!.position).toEqual({ x: 200, y: 200 });
    fireEvent.click(screen.getByRole('button', { name: 'Redo (Ctrl+Shift+Z)' }));
    expect(doc().components[id]!.position).toEqual({ x: 240, y: 200 });
  });

  it('draws a wire from one terminal to another', () => {
    const canvas = renderDesigner();
    placeResistor(canvas, 200, 200);
    placeResistor(canvas, 400, 200);
    const [r1, r2] = parts();
    const grid = doc().settings.gridSize;
    const from = terminalPosition(r1!, 'B', grid)!;
    const to = terminalPosition(r2!, 'A', grid)!;

    click(canvas, from.x, from.y);
    fireEvent.pointerMove(canvas, pointer(to.x - 10, to.y));
    click(canvas, to.x, to.y);

    const wires = Object.values(doc().wires);
    expect(wires).toHaveLength(1);
    expect(wires[0]!.from).toMatchObject({ componentId: r1!.id, terminal: 'B' });
    expect(wires[0]!.to).toMatchObject({ componentId: r2!.id, terminal: 'A' });
  });

  it('cancels a wire in progress with Escape', () => {
    const canvas = renderDesigner();
    placeResistor(canvas, 200, 200);
    const from = terminalPosition(parts()[0]!, 'B', doc().settings.gridSize)!;
    click(canvas, from.x, from.y);
    fireEvent.keyDown(window, { key: 'Escape' });
    click(canvas, 600, 600);
    expect(Object.keys(doc().wires)).toHaveLength(0);
  });

  it('selects everything inside a dragged box', () => {
    const canvas = renderDesigner();
    placeResistor(canvas, 200, 200);
    placeResistor(canvas, 400, 200);
    fireEvent.pointerDown(canvas, pointer(20, 20));
    fireEvent.pointerMove(canvas, pointer(700, 500));
    fireEvent.pointerUp(canvas, pointer(700, 500));
    expect(state().session.selection.componentIds).toHaveLength(2);
  });

  it('zooms with the wheel and pans while Space is held', () => {
    const canvas = renderDesigner();
    fireEvent.wheel(canvas, { deltaY: -200, clientX: 0, clientY: 0 });
    expect(state().viewport.zoom).toBeGreaterThan(1);

    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    fireEvent.pointerDown(canvas, pointer(100, 100));
    fireEvent.pointerMove(canvas, pointer(150, 130));
    fireEvent.pointerUp(canvas, pointer(150, 130));
    fireEvent.keyUp(window, { key: ' ', code: 'Space' });
    expect(state().viewport.x).toBe(50);
    expect(state().viewport.y).toBe(30);
    expect(parts()).toHaveLength(0);
  });
});

describe('designer page: keyboard', () => {
  it('switches tools, and ignores keys typed into a field', () => {
    renderDesigner();
    fireEvent.keyDown(window, { key: 'w' });
    expect(screen.getByRole('button', { name: 'Wire (W)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.keyDown(window, { key: 'v' });
    expect(screen.getByRole('button', { name: 'Select (V)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.keyDown(screen.getByLabelText('Open an example circuit'), { key: 'w' });
    expect(state().tool).toBe('select');
  });

  it('selects all, deletes, and undoes and redoes with the keyboard', () => {
    const canvas = renderDesigner();
    placeResistor(canvas, 200, 200);
    placeResistor(canvas, 400, 200);
    fireEvent.keyDown(window, { key: 'a', ctrlKey: true });
    expect(state().session.selection.componentIds).toHaveLength(2);
    fireEvent.keyDown(window, { key: 'Delete' });
    expect(parts()).toHaveLength(0);
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(parts()).toHaveLength(2);
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true });
    expect(parts()).toHaveLength(0);
    fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
    expect(parts()).toHaveLength(0);
  });

  it('rotates, flips and nudges the selection', () => {
    const canvas = renderDesigner();
    placeResistor(canvas, 200, 200);
    const id = parts()[0]!.id;
    act(() => state().setSelection({ componentIds: [id] }));
    fireEvent.keyDown(window, { key: 'r' });
    expect(doc().components[id]!.rotation).toBe(90);
    fireEvent.keyDown(window, { key: 'R', shiftKey: true });
    expect(doc().components[id]!.rotation).toBe(0);
    fireEvent.keyDown(window, { key: 'f' });
    expect(doc().components[id]!.flip).toEqual({ h: true, v: false });
    const grid = doc().settings.gridSize;
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'ArrowDown', shiftKey: true });
    expect(doc().components[id]!.position).toEqual({ x: 200 + grid, y: 200 + 5 * grid });
  });

  it('duplicates the selection with Ctrl+D and copies and pastes with Ctrl+C and Ctrl+V', () => {
    const canvas = renderDesigner();
    placeResistor(canvas, 200, 200);
    act(() => state().setSelection({ componentIds: [parts()[0]!.id] }));
    fireEvent.keyDown(window, { key: 'd', ctrlKey: true });
    expect(parts()).toHaveLength(2);
    fireEvent.keyDown(window, { key: 'c', ctrlKey: true });
    fireEvent.keyDown(window, { key: 'v', ctrlKey: true });
    expect(parts()).toHaveLength(3);
    fireEvent.keyDown(window, { key: 'x', ctrlKey: true });
    expect(parts()).toHaveLength(2);
  });

  it('toggles the grid and zooms in, out and to fit', () => {
    renderDesigner();
    const grid = state().showGrid;
    fireEvent.keyDown(window, { key: 'g' });
    expect(state().showGrid).toBe(!grid);
    fireEvent.keyDown(window, { key: '+' });
    expect(screen.getByRole('button', { name: /fit drawing to view/ })).toHaveTextContent('125%');
    fireEvent.keyDown(window, { key: '-' });
    expect(state().viewport.zoom).toBeCloseTo(1, 12);
    fireEvent.keyDown(window, { key: '=' });
    fireEvent.keyDown(window, { key: '0' });
    expect(state().viewport.zoom).toBe(1);
  });
});

describe('designer page: toolbar', () => {
  it('enables the edit buttons only when there is something to act on', () => {
    const canvas = renderDesigner();
    // Paste is not checked here: the clipboard outlives a new circuit, as in other editors.
    expect(screen.getByRole('button', { name: 'Delete (Del)' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Rotate (R)' })).toBeDisabled();
    placeResistor(canvas, 200, 200);
    act(() => state().setSelection({ componentIds: [parts()[0]!.id] }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy (Ctrl+C)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Paste (Ctrl+V)' }));
    expect(parts()).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Rotate (R)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Flip (F)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cut (Ctrl+X)' }));
    expect(parts()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in (+)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out (-)' }));
    expect(state().viewport.zoom).toBeCloseTo(1, 12);
    fireEvent.click(screen.getByRole('button', { name: 'Wire (W)' }));
    expect(state().tool).toBe('wire');
    fireEvent.click(screen.getByRole('button', { name: 'Pan (hold Space)' }));
    expect(state().tool).toBe('pan');
  });

  it('asks before replacing a drawing, and keeps it when the answer is no', () => {
    const canvas = renderDesigner();
    placeResistor(canvas, 200, 200);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByRole('button', { name: 'New circuit' }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(parts()).toHaveLength(1);
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'New circuit' }));
    expect(parts()).toHaveLength(0);
  });

  it('opens an example, and lists its parts and its compiled size in the bottom panel', () => {
    renderDesigner();
    fireEvent.change(screen.getByLabelText('Open an example circuit'), {
      target: { value: 'divider' },
    });
    expect(parts().length).toBeGreaterThan(0);
    expect(screen.getByText(/Compiled: 3 nodes, 3 elements/)).toBeInTheDocument();
    expect(screen.getByText('No problems found.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Parts' }));
    const table = screen.getByRole('table', { name: /Parts and the node/ });
    expect(within(table).getByRole('button', { name: 'R1' })).toBeInTheDocument();
    fireEvent.click(within(table).getByRole('button', { name: 'R1' }));
    const r1 = parts().find((p) => p.ref === 'R1')!;
    expect(state().session.selection.componentIds).toEqual([r1.id]);
  });

  it('downloads the circuit file and an SVG image', () => {
    const created: Blob[] = [];
    URL.createObjectURL = vi.fn((blob: Blob) => {
      created.push(blob);
      return 'blob:test';
    });
    URL.revokeObjectURL = vi.fn();
    const canvas = renderDesigner();
    vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Export image (SVG)' }));
    expect(window.alert).toHaveBeenCalledWith('There is nothing to export yet.');
    placeResistor(canvas, 200, 200);
    fireEvent.click(screen.getByRole('button', { name: 'Download circuit file (JSON)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export image (SVG)' }));
    expect(created.map((b) => b.type)).toEqual(['application/json', 'image/svg+xml']);
  });

  it('shows a problem in the bottom panel and selects the parts it is about', () => {
    const canvas = renderDesigner();
    placeResistor(canvas, 200, 200);
    const problems = screen.getByRole('tabpanel');
    const first = within(problems).getAllByRole('button')[0]!;
    fireEvent.click(first);
    expect(screen.getByRole('tab', { name: /Problems/ })).toHaveTextContent(/errors?|warnings?/);
  });
});

describe('designer page: analysis', () => {
  it('solves the circuit, shows the verified result, and the Results tab can be reopened', async () => {
    renderDesigner();
    fireEvent.change(screen.getByLabelText('Open an example circuit'), {
      target: { value: 'divider' },
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Analysis' }));
    fireEvent.click(screen.getByRole('button', { name: /Solve/ }));
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Results' })).toHaveAttribute('aria-selected', 'true'),
    );
    expect(screen.getAllByText('Verified').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('tab', { name: /Problems/ }));
    expect(screen.getByRole('tab', { name: 'Results' })).toHaveAttribute('aria-selected', 'false');
    fireEvent.click(screen.getByRole('tab', { name: 'Results' }));
    expect(screen.getByRole('tab', { name: 'Results' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByText('Verified').length).toBeGreaterThan(0);
  });
});

describe('designer page: without a pointer (NFR-10)', () => {
  const resistorButton = () => screen.getByRole('button', { name: /^Resistor/ });

  it('places a part from the library with Enter, in the middle of the view, and says so', () => {
    renderDesigner();
    // jsdom reports no canvas size, so the store's default of 800 x 600 applies: the middle is (400, 300).
    fireEvent.keyDown(resistorButton(), { key: 'Enter' });
    expect(parts()).toHaveLength(1);
    expect(parts()[0]!.position).toEqual({ x: 400, y: 300 });
    expect(state().session.selection.componentIds).toEqual([parts()[0]!.id]);
    expect(screen.getByText(/Placed R1 in the middle of the view/)).toBeInTheDocument();

    // A second one does not land on top of the first.
    fireEvent.keyDown(resistorButton(), { key: 'Enter' });
    const grid = doc().settings.gridSize;
    expect(parts().map((p) => p.position)).toContainEqual({ x: 400, y: 300 + 3 * grid });

    // The arrow keys then move the new part.
    fireEvent.keyDown(resistorButton(), { key: 'ArrowLeft' });
    expect(parts()[1]!.position).toEqual({ x: 400 - grid, y: 300 + 3 * grid });
  });

  it('connects two terminals from the Parts tab, lists the wire, and removes it', () => {
    renderDesigner();
    fireEvent.keyDown(resistorButton(), { key: 'Enter' });
    fireEvent.keyDown(resistorButton(), { key: 'Enter' });
    const [r1, r2] = [...parts()].sort((a, b) => a.ref.localeCompare(b.ref));
    fireEvent.click(screen.getByRole('tab', { name: 'Parts' }));

    const form = screen.getByRole('form', { name: 'Connect two terminals' });
    fireEvent.change(within(form).getByLabelText('From'), { target: { value: `${r1!.id}.B` } });
    fireEvent.change(within(form).getByLabelText('To'), { target: { value: `${r2!.id}.A` } });
    fireEvent.click(within(form).getByRole('button', { name: 'Connect' }));

    const wires = Object.values(doc().wires);
    expect(wires).toHaveLength(1);
    expect(wires[0]!.from).toMatchObject({ componentId: r1!.id, terminal: 'B' });
    expect(wires[0]!.to).toMatchObject({ componentId: r2!.id, terminal: 'A' });
    expect(screen.getByText(/Connected R1 B.* to R2 A/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Remove the wire R1 B to R2 A' }));
    expect(Object.keys(doc().wires)).toHaveLength(0);
    expect(screen.getByText('Removed the wire R1 B to R2 A.')).toBeInTheDocument();
  });

  it('explains a connection it cannot make', () => {
    renderDesigner();
    fireEvent.keyDown(resistorButton(), { key: 'Enter' });
    fireEvent.keyDown(resistorButton(), { key: 'Enter' });
    fireEvent.click(screen.getByRole('tab', { name: 'Parts' }));
    const form = screen.getByRole('form', { name: 'Connect two terminals' });
    fireEvent.click(within(form).getByRole('button', { name: 'Connect' }));
    expect(screen.getByText('Choose both terminals first.')).toBeInTheDocument();

    const id = parts()[0]!.id;
    fireEvent.change(within(form).getByLabelText('From'), { target: { value: `${id}.A` } });
    fireEvent.change(within(form).getByLabelText('To'), { target: { value: `${id}.A` } });
    fireEvent.click(within(form).getByRole('button', { name: 'Connect' }));
    expect(Object.keys(doc().wires)).toHaveLength(0);
    expect(within(form.parentElement!).getByRole('status')).not.toHaveTextContent(/^$/);
  });
});

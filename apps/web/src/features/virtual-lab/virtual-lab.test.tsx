import {
  CATALOGUE,
  EMPTY_PREFS,
  LIBRARY,
  holeWorld,
  parseSeatLabel,
  seatPoint,
  wirePolyline,
} from '@eee/lab-core';
import type {
  AnalogDisplay,
  AnalyzerDisplay,
  BenchDocument,
  DmmDisplay,
  Edit,
  LcrDisplay,
  ScopeDisplay,
} from '@eee/lab-core';
import type { LabSessionDetail, User } from '@eee/schemas';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/App';
import { en } from '../../i18n/en';
import { api } from '../../services/apiClient';
import { useAuthStore } from '../../stores/authStore';
import { InstrumentArt } from './bench/art/InstrumentArt';
import { WireView } from './bench/WireView';
import { DRAG_TYPE } from './bench/BenchCanvas';
import { CATEGORY_NAME, OBJECT_NAME, PARAM_NAME } from './names';
import { newBench, useBenchStore } from './state/benchStore';
import { LIBRARY_PREFS_KEY, loadPrefs, useLibraryPrefs } from './state/libraryPrefs';
import { PartArt } from './bench/art/PartArt';

/**
 * The bench as a page. jsdom has no layout, so the canvas sits at (0, 0) and the view is set to { x: 0, y: 0, zoom: 1 }:
 * a pointer at client (x, y) is at table point (x, y) millimetres.
 */

/**
 * Most of the tests of this page take 5 to 20 seconds on a CI runner, because every query searches the whole page, library included, and the library
 * has grown with each phase (the wire-request test went from 3 s to 19 s, with 20 s the limit). The limit is raised so that the
 * size of the library does not decide whether a test passes. Scoping the queries to the panel they are about would make them fast.
 */
vi.setConfig({ testTimeout: 60_000 });

const state = () => useBenchStore.getState();
const doc = (): BenchDocument => state().history.present;

const user: User = {
  id: 'u1',
  email: 'ann@example.com',
  displayName: 'Ann',
  role: 'student',
  institution: null,
  theme: 'system',
  symbolStandard: 'ANSI',
  emailVerified: true,
  createdAt: '2026-01-01T00:00:00.000Z',
};

function renderLab(path = '/virtual-lab') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
  return screen.getByRole('application', { name: /Laboratory bench/ });
}

const pointer = (x: number, y: number, extra: Record<string, unknown> = {}) => ({
  button: 0,
  pointerId: 1,
  clientX: x,
  clientY: y,
  ...extra,
});

beforeEach(() => {
  Element.prototype.setPointerCapture ??= () => undefined;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.hasPointerCapture ??= () => false;
  window.localStorage.clear();
  useLibraryPrefs.setState({ prefs: EMPTY_PREFS });
  useAuthStore.setState({ status: 'signedOut', user: null });
  state().load(newBench('Untitled bench'), null);
  state().markStarted();
  state().setView({ x: 0, y: 0, zoom: 1 });
  state().clearLog();
  // The aids are switches on the bench, and a test must not inherit the last one's.
  useBenchStore.setState({
    ui: { ...state().ui, snap: true, grid: true, pinLabels: false },
    helpOpen: false,
    notice: null,
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('the Virtual Lab page', () => {
  it('shows the bench with its breadboard, the library and the properties of the bench', () => {
    const canvas = renderLab();
    expect(canvas).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Virtual Lab: Untitled bench' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Library' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Resistor/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Digital multimeter/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Bench' })).toBeInTheDocument();
    expect(screen.getByText('0 parts and 0 instruments on the bench.')).toBeInTheDocument();
  });

  it('is in the sidebar, and is the only place the bench is reached from', () => {
    renderLab();
    expect(screen.getByRole('link', { name: 'Virtual Lab' })).toHaveAttribute(
      'href',
      '/virtual-lab',
    );
  });

  it('puts a part down with Enter on a library item, selects it, and lists it', () => {
    renderLab();
    const item = screen.getByRole('button', { name: /^Resistor/ });
    item.focus();
    fireEvent.keyDown(item, { key: 'Enter' });
    expect(doc().parts).toHaveLength(1);
    expect(doc().parts[0]!.ref).toBe('R1');
    expect(state().ui.selection).toHaveLength(1);
    fireEvent.click(screen.getByRole('tab', { name: 'Objects' }));
    const list = screen.getByRole('table', { name: 'Objects on the bench' });
    expect(within(list).getByRole('button', { name: 'R1' })).toBeInTheDocument();
  });

  it('picks a part up with a click and puts it where the bench is clicked', () => {
    const canvas = renderLab();
    fireEvent.click(screen.getByRole('button', { name: /^LED/ }));
    expect(state().ui.armed).toBe('led');
    fireEvent.pointerDown(canvas, pointer(200, -150));
    fireEvent.pointerUp(canvas, pointer(200, -150));
    expect(doc().parts).toHaveLength(1);
    expect(doc().parts[0]).toMatchObject({ type: 'led', ref: 'D1' });
    expect(state().ui.armed).toBeNull();
  });

  it('takes a part dragged from the library and dropped on the bench', () => {
    const canvas = renderLab();
    fireEvent.drop(canvas, {
      clientX: 300,
      clientY: 100,
      dataTransfer: {
        types: [DRAG_TYPE],
        getData: (type: string) => (type === DRAG_TYPE ? 'capacitor' : ''),
      },
    });
    expect(doc().parts[0]).toMatchObject({ type: 'capacitor' });
  });

  it('ignores a drop that carries something else', () => {
    const canvas = renderLab();
    fireEvent.drop(canvas, {
      clientX: 1,
      clientY: 1,
      dataTransfer: { types: ['text/plain'], getData: () => '' },
    });
    expect(doc().parts).toHaveLength(0);
  });

  it('moves a part with a drag, and the move can be undone', () => {
    const canvas = renderLab();
    act(() => state().send({ type: 'drop', objectType: 'resistor', world: { x: -300, y: -200 } }));
    const start = { x: doc().parts[0]!.x, y: doc().parts[0]!.y };
    act(() => state().send({ type: 'select', refs: [], additive: false }));
    fireEvent.pointerDown(canvas, pointer(start.x, start.y));
    fireEvent.pointerMove(canvas, pointer(start.x + 60, start.y + 30));
    fireEvent.pointerUp(canvas, pointer(start.x + 60, start.y + 30));
    expect(doc().parts[0]!.x).toBeGreaterThan(start.x + 50);
    fireEvent.click(screen.getByRole('button', { name: /^Undo/ }));
    expect(doc().parts[0]!.x).toBe(start.x);
  });

  it('selects with a marquee, and turns and deletes with the toolbar', () => {
    const canvas = renderLab();
    act(() => {
      state().send({ type: 'drop', objectType: 'resistor', world: { x: -300, y: -200 } });
      state().send({ type: 'drop', objectType: 'led', world: { x: -270, y: -200 } });
      state().send({ type: 'select', refs: [], additive: false });
    });
    fireEvent.pointerDown(canvas, pointer(-330, -230));
    fireEvent.pointerMove(canvas, pointer(-240, -170));
    fireEvent.pointerUp(canvas, pointer(-240, -170));
    expect(state().ui.selection).toHaveLength(2);
    expect(screen.getByRole('heading', { name: '2 objects selected' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Rotate (R)' }));
    expect(doc().parts.map((p) => p.rotation)).toEqual([90, 90]);
    fireEvent.click(screen.getByRole('button', { name: /^Delete \(Del\)/ }));
    expect(doc().parts).toHaveLength(0);
  });

  it('works from the keyboard on the canvas: arrows, R, Ctrl+D, Delete, Ctrl+Z', () => {
    const canvas = renderLab();
    act(() => state().send({ type: 'drop', objectType: 'resistor', world: { x: 0, y: -200 } }));
    const x = doc().parts[0]!.x;
    fireEvent.keyDown(canvas, { key: 'ArrowRight' });
    expect(doc().parts[0]!.x).toBeGreaterThan(x);
    fireEvent.keyDown(canvas, { key: 'r' });
    expect(doc().parts[0]!.rotation).toBe(90);
    fireEvent.keyDown(canvas, { key: 'd', ctrlKey: true });
    expect(doc().parts).toHaveLength(2);
    fireEvent.keyDown(canvas, { key: 'Delete' });
    expect(doc().parts).toHaveLength(1);
    fireEvent.keyDown(canvas, { key: 'z', ctrlKey: true });
    expect(doc().parts).toHaveLength(2);
  });

  it('zooms and fits from the toolbar', () => {
    renderLab();
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in (+)' }));
    expect(state().ui.view.zoom).toBeCloseTo(1.25);
    fireEvent.click(screen.getByRole('button', { name: /fit the bench to the window/ }));
    expect(state().ui.view.zoom).not.toBeCloseTo(1.25);
  });

  it('resets the bench after asking', () => {
    renderLab();
    act(() => state().send({ type: 'drop', objectType: 'resistor', world: { x: 0, y: -200 } }));
    const confirm = vi
      .spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    fireEvent.click(screen.getByRole('button', { name: 'Reset bench' }));
    expect(doc().parts).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Reset bench' }));
    expect(doc().parts).toHaveLength(0);
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('shows what happened in the console', () => {
    renderLab();
    act(() => state().send({ type: 'drop', objectType: 'resistor', world: { x: 0, y: -200 } }));
    expect(
      within(screen.getByRole('log', { name: 'Bench log' })).getByText('Added R1.'),
    ).toBeInTheDocument();
  });
});

describe('the properties of what is selected', () => {
  function placeResistor() {
    const canvas = renderLab();
    act(() => state().send({ type: 'drop', objectType: 'resistor', world: { x: 0, y: -200 } }));
    return canvas;
  }

  it('edits a value in engineering notation, and says when it is not a number', () => {
    placeResistor();
    const field = screen.getByLabelText(/^Resistance/);
    expect(field).toHaveValue('1k');
    fireEvent.change(field, { target: { value: '4.7k' } });
    fireEvent.blur(field);
    expect(doc().parts[0]!.params['resistance']).toBe(4700);
    fireEvent.change(field, { target: { value: 'lots' } });
    fireEvent.blur(field);
    expect(
      screen.getByText('Enter a number, such as 4.7k.', { selector: '.invalid-feedback' }),
    ).toBeInTheDocument();
    expect(doc().parts[0]!.params['resistance']).toBe(4700);
  });

  it('refuses a value the part cannot have', () => {
    placeResistor();
    const field = screen.getByLabelText(/^Tolerance/);
    fireEvent.change(field, { target: { value: '90' } });
    fireEvent.blur(field);
    expect(
      screen.getByText('That value is not allowed here.', { selector: '.invalid-feedback' }),
    ).toBeInTheDocument();
    expect(doc().parts[0]!.params['tolerance']).toBe(5);
  });

  it('renames the reference, and refuses one that is taken', () => {
    placeResistor();
    act(() => state().send({ type: 'drop', objectType: 'resistor', world: { x: 30, y: -200 } }));
    const field = screen.getByLabelText('Reference');
    fireEvent.change(field, { target: { value: 'R1' } });
    fireEvent.blur(field);
    expect(
      screen.getByText('Another part already has that reference.', {
        selector: '.invalid-feedback',
      }),
    ).toBeInTheDocument();
    fireEvent.change(field, { target: { value: 'RLOAD' } });
    fireEvent.blur(field);
    expect(doc().parts[1]!.ref).toBe('RLOAD');
  });

  it('puts a part somewhere exact with the position fields', () => {
    placeResistor();
    const x = screen.getByLabelText(/^X/);
    fireEvent.change(x, { target: { value: '120' } });
    fireEvent.blur(x);
    expect(doc().parts[0]!.x).toBe(120);
  });

  it('chooses a colour for an LED, and sets a switch', () => {
    renderLab();
    act(() => state().send({ type: 'drop', objectType: 'led', world: { x: 0, y: -200 } }));
    fireEvent.change(screen.getByLabelText('Colour'), { target: { value: 'blue' } });
    expect(doc().parts[0]!.params['colour']).toBe('blue');
    act(() => state().send({ type: 'drop', objectType: 'switch', world: { x: 50, y: -200 } }));
    fireEvent.click(screen.getByLabelText('Closed'));
    expect(doc().parts[1]!.params['closed']).toBe(true);
  });

  it('says what a part is in the calculation, and says so for one that is left out', () => {
    renderLab();
    act(() => state().send({ type: 'drop', objectType: 'resistor', world: { x: 0, y: -200 } }));
    expect(screen.getByText(/In the calculation as a DC part/)).toBeInTheDocument();
    act(() => state().send({ type: 'drop', objectType: 'ic-dip8', world: { x: 30, y: -200 } }));
    expect(screen.getByText(/no electrical behaviour yet/)).toBeInTheDocument();
  });

  it('says that the meter, the scope and the generator show what the solver calculates', () => {
    renderLab();
    act(() => state().send({ type: 'drop', objectType: 'scope', world: { x: -300, y: 0 } }));
    expect(screen.getByText(/calculated by the circuit solver/)).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: /Oscilloscope screen, 1 ms per division/ }),
    ).toBeInTheDocument();
    act(() => state().send({ type: 'drop', objectType: 'fgen', world: { x: 300, y: -250 } }));
    expect(screen.getByRole('button', { name: 'Output off' })).toBeInTheDocument();
    act(() => state().send({ type: 'drop', objectType: 'dmm', world: { x: -300, y: -250 } }));
    expect(screen.getByText(/calculated by the circuit solver/)).toBeInTheDocument();
  });

  it('changes the breadboard model', () => {
    renderLab();
    act(() =>
      state().send({ type: 'select', refs: [{ kind: 'board', id: 'b1' }], additive: false }),
    );
    fireEvent.change(screen.getByLabelText('Breadboard model'), {
      target: { value: 'bb-830-split' },
    });
    expect(doc().boards[0]!.model).toBe('bb-830-split');
  });

  it('renames the bench when nothing is selected', () => {
    renderLab();
    const field = screen.getByLabelText('Bench name');
    fireEvent.change(field, { target: { value: 'Ohm' } });
    fireEvent.blur(field);
    expect(doc().meta.name).toBe('Ohm');
    expect(screen.getByRole('heading', { level: 1, name: 'Virtual Lab: Ohm' })).toBeInTheDocument();
  });
});

describe('keeping the bench', () => {
  it('keeps it in the browser while nothing else is asked, and offers the account', () => {
    renderLab();
    expect(screen.getByText('Kept in this browser')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Sign in to save to your account' }),
    ).toBeInTheDocument();
  });

  it('puts a bench into the account for a signed-in person, and keeps saving it there', async () => {
    useAuthStore.setState({ status: 'signedIn', user });
    const created: LabSessionDetail = {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Untitled bench',
      experimentSlug: null,
      mode: 'learning',
      status: 'in-progress',
      revision: 1,
      partCount: 0,
      createdAt: '2026-12-14T00:00:00.000Z',
      updatedAt: '2026-12-14T00:00:00.000Z',
      document: newBench('Untitled bench'),
    };
    vi.spyOn(api, 'listLabSessions').mockResolvedValue({
      data: [],
      total: 0,
      page: 1,
      pageSize: 50,
    });
    const create = vi.spyOn(api, 'createLabSession').mockResolvedValue(created);
    renderLab();
    fireEvent.click(screen.getByRole('button', { name: 'Save to my account' }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText('Saved to your account')).toBeInTheDocument());
    expect(state().session).toEqual({ id: created.id, revision: 1 });
  });

  it('lists the saved benches of a signed-in person, and opens one', async () => {
    useAuthStore.setState({ status: 'signedIn', user });
    const id = '22222222-2222-4222-8222-222222222222';
    vi.spyOn(api, 'listLabSessions').mockResolvedValue({
      data: [
        {
          id,
          name: 'Week 1',
          experimentSlug: null,
          mode: 'learning',
          status: 'in-progress',
          revision: 3,
          partCount: 2,
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-02T00:00:00.000Z',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 50,
    });
    renderLab();
    fireEvent.click(screen.getByRole('tab', { name: 'My benches' }));
    const link = await screen.findByRole('link', { name: 'Week 1' });
    expect(link).toHaveAttribute('href', `/virtual-lab?session=${id}`);
    expect(screen.getByText(/2 parts/)).toBeInTheDocument();
  });

  it('opens the saved bench named in the address', async () => {
    useAuthStore.setState({ status: 'signedIn', user });
    const id = '33333333-3333-4333-8333-333333333333';
    const saved = newBench('Saved bench');
    saved.parts.push({
      id: 'p1',
      type: 'resistor',
      ref: 'R1',
      x: 10,
      y: 10,
      rotation: 0,
      params: { resistance: 330, tolerance: 5 },
    });
    vi.spyOn(api, 'listLabSessions').mockResolvedValue({
      data: [],
      total: 0,
      page: 1,
      pageSize: 50,
    });
    vi.spyOn(api, 'getLabSession').mockResolvedValue({
      id,
      name: 'Saved bench',
      experimentSlug: null,
      mode: 'learning',
      status: 'in-progress',
      revision: 7,
      partCount: 1,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-02T00:00:00.000Z',
      document: saved,
    });
    renderLab(`/virtual-lab?session=${id}`);
    await waitFor(() => expect(doc().parts).toHaveLength(1));
    expect(state().session).toEqual({ id, revision: 7 });
    expect(
      screen.getByRole('heading', { level: 1, name: 'Virtual Lab: Saved bench' }),
    ).toBeInTheDocument();
  });

  it('asks a signed-out visitor to sign in for a saved bench', () => {
    renderLab('/virtual-lab?session=33333333-3333-4333-8333-333333333333');
    expect(screen.getByRole('alert')).toHaveTextContent('Sign in to open this saved bench.');
  });

  it('says so when the saved bench cannot be opened', async () => {
    useAuthStore.setState({ status: 'signedIn', user });
    vi.spyOn(api, 'listLabSessions').mockResolvedValue({
      data: [],
      total: 0,
      page: 1,
      pageSize: 50,
    });
    vi.spyOn(api, 'getLabSession').mockRejectedValue(new Error('nope'));
    renderLab('/virtual-lab?session=33333333-3333-4333-8333-333333333333');
    expect(await screen.findByRole('alert')).toHaveTextContent('This bench could not be opened.');
  });

  it('offers a choice when the bench was saved somewhere else', () => {
    useAuthStore.setState({ status: 'signedIn', user });
    vi.spyOn(api, 'listLabSessions').mockResolvedValue({
      data: [],
      total: 0,
      page: 1,
      pageSize: 50,
    });
    renderLab();
    act(() => {
      state().load(newBench('Saved'), { id: 's1', revision: 2 });
      state().setAccountStatus('conflict', 5);
    });
    expect(screen.getByRole('button', { name: 'Keep my version' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Load the saved version' })).toBeInTheDocument();
    expect(screen.getByText('Not saved: changed elsewhere')).toBeInTheDocument();
  });
});

describe('the pictures', () => {
  it('draws the bands of a resistor from its value', () => {
    const { container } = render(
      <svg>
        <PartArt type="resistor" params={{ resistance: 4700, tolerance: 5 }} />
      </svg>,
    );
    const fills = [...container.querySelectorAll('rect')].map((r) => r.getAttribute('fill'));
    // The body, then yellow, violet, red and gold.
    expect(fills).toEqual(['#d8c9a3', '#f1c40f', '#7d3c98', '#c0392b', '#c9a227']);
  });

  it('colours an LED from its property', () => {
    const { container } = render(
      <svg>
        <PartArt type="led" params={{ colour: 'green' }} />
      </svg>,
    );
    expect(container.innerHTML).toContain('#3fb950');
  });
});

describe('the words', () => {
  it('has a name for every part, instrument, category and property in the catalogue', () => {
    for (const def of CATALOGUE) {
      expect(en[OBJECT_NAME[def.type]], def.type).toBeTruthy();
      expect(en[CATEGORY_NAME[def.category]], def.category).toBeTruthy();
      for (const param of def.params)
        expect(PARAM_NAME[param.key], `${def.type}.${param.key}`).toBeDefined();
    }
  });
});

/** The table point of a hole, by its printed name, for a pointer to go to. */
function holePoint(label: string) {
  const seat = parseSeatLabel(doc(), label);
  if (seat === undefined || seat.kind !== 'hole') throw new Error(`no hole ${label}`);
  const board = doc().boards.find((b) => b.id === seat.boardId)!;
  return holeWorld(board, seat.hole)!;
}

describe('the breadboard: parts in holes and jumper wires', () => {
  function seatResistor(hole = 'e10') {
    act(() => state().send({ type: 'drop', objectType: 'resistor', world: { x: -300, y: -200 } }));
    const field = screen.getByLabelText('Hole for lead A');
    fireEvent.change(field, { target: { value: hole } });
    fireEvent.blur(field);
  }

  it('draws a wire with the wire tool: one click in a hole, another in the next', () => {
    const canvas = renderLab();
    fireEvent.click(screen.getByRole('button', { name: 'Wire (W)' }));
    expect(state().ui.tool).toBe('wire');
    const a = holePoint('a10');
    const b = holePoint('a20');
    fireEvent.pointerDown(canvas, pointer(a.x, a.y));
    fireEvent.pointerUp(canvas, pointer(a.x, a.y));
    expect(doc().wires).toHaveLength(0);
    fireEvent.pointerMove(canvas, pointer(b.x, b.y));
    fireEvent.pointerDown(canvas, pointer(b.x, b.y));
    fireEvent.pointerUp(canvas, pointer(b.x, b.y));
    expect(doc().wires).toHaveLength(1);
    expect(doc().wires[0]).toMatchObject({
      a: { kind: 'hole', boardId: 'b1' },
      b: { kind: 'hole', boardId: 'b1' },
      length: 50,
    });
    expect(
      within(screen.getByRole('log', { name: 'Bench log' })).getByText('Wire from a10 to a20.'),
    ).toBeInTheDocument();
  });

  it('turns the wire tool on with W, and chooses the colour of the next wire', () => {
    const canvas = renderLab();
    fireEvent.keyDown(canvas, { key: 'w' });
    expect(state().ui.tool).toBe('wire');
    fireEvent.click(screen.getByRole('button', { name: 'Blue wire' }));
    expect(state().ui.wireColour).toBe('blue');
    const a = holePoint('b3');
    const b = holePoint('b9');
    for (const p of [a, b]) {
      fireEvent.pointerDown(canvas, pointer(p.x, p.y));
      fireEvent.pointerUp(canvas, pointer(p.x, p.y));
    }
    expect(doc().wires[0]!.colour).toBe('blue');
  });

  it('puts a part into holes from its properties, and says where its leads are', () => {
    renderLab();
    seatResistor('e10');
    expect(doc().parts[0]!.seating?.holes).toEqual({
      A: expect.any(String),
      B: expect.any(String),
    });
    expect(screen.getByText(/In the breadboard: A e10, B e14/)).toBeInTheDocument();
    expect(
      within(screen.getByRole('log', { name: 'Bench log' })).getByText(/R1 is in the breadboard/),
    ).toBeInTheDocument();
  });

  it('refuses a name that is not a hole, and a hole that does not fit', () => {
    renderLab();
    seatResistor('e10');
    const field = screen.getByLabelText('Hole for lead A');
    fireEvent.change(field, { target: { value: 'zz99' } });
    fireEvent.blur(field);
    expect(
      screen.getByText(/That is not a hole name/, { selector: '.invalid-feedback' }),
    ).toBeInTheDocument();
    fireEvent.change(field, { target: { value: 'j63' } });
    fireEvent.blur(field);
    expect(document.querySelector('.invalid-feedback')).not.toBeNull();
    expect(screen.getByText(/In the breadboard: A e10, B e14/)).toBeInTheDocument();
  });

  it('adds a wire between two holes by their names, and lists the groups that result', () => {
    renderLab();
    seatResistor('e10');
    fireEvent.click(screen.getByRole('tab', { name: 'Connections' }));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: 'a14' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'T+5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add wire' }));
    expect(doc().wires).toHaveLength(1);
    expect(screen.getByText('Wire added from a14 to T+5.')).toBeInTheDocument();
    const nets = screen.getByRole('heading', { name: 'Connected groups' }).parentElement!;
    expect(within(nets).getByText(/R1\.B/)).toBeInTheDocument();
    expect(within(nets).getByText(/1 wire/)).toBeInTheDocument();
  });

  it('says what is wrong with a wire request, in words', () => {
    renderLab();
    seatResistor('e10');
    fireEvent.click(screen.getByRole('tab', { name: 'Connections' }));
    const add = () => fireEvent.click(screen.getByRole('button', { name: 'Add wire' }));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: 'a10' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'nowhere' } });
    add();
    expect(
      screen.getByText('One of those is not the name of a hole, a socket or a lead.'),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'a10' } });
    add();
    expect(screen.getByText('A wire needs two different places.')).toBeInTheDocument();
    // e10 has the lead of the resistor in it.
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'e10' } });
    add();
    expect(screen.getByText('That hole is already taken.')).toBeInTheDocument();
    expect(doc().wires).toHaveLength(0);
  });

  it('warns when a strip shorts a part, and selects it on request', () => {
    renderLab();
    seatResistor('e10');
    act(() => state().send({ type: 'select', refs: [], additive: false }));
    fireEvent.click(screen.getByRole('tab', { name: 'Connections' }));
    expect(screen.getByText('Nothing is wrong with how things are connected.')).toBeInTheDocument();
    // A wire from the strip of lead A to the strip of lead B joins the two ends of the resistor.
    fireEvent.change(screen.getByLabelText('From'), { target: { value: 'a10' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'a14' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add wire' }));
    const finding = screen.getByText(/has leads \(A, B\) in the same strip/);
    expect(finding).toBeInTheDocument();
    fireEvent.click(within(finding.closest('li')!).getByRole('button', { name: 'Select' }));
    expect(state().ui.selection).toEqual([{ kind: 'part', id: doc().parts[0]!.id }]);
  });

  it('shows the properties of a wire, recolours it, and removes it', () => {
    renderLab();
    fireEvent.click(screen.getByRole('tab', { name: 'Connections' }));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: 'a10' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'a20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add wire' }));
    expect(screen.getByRole('heading', { name: 'Jumper wire' })).toBeInTheDocument();
    expect(screen.getByText('From a10 to a20')).toBeInTheDocument();
    expect(screen.getByText('Length 5 cm')).toBeInTheDocument();
    fireEvent.change(screen.getAllByLabelText('Colour')[0]!, { target: { value: 'green' } });
    expect(doc().wires[0]!.colour).toBe('green');
    fireEvent.click(screen.getByRole('button', { name: 'Remove the wire a10 → a20' }));
    expect(doc().wires).toHaveLength(0);
  });

  it('lists wires among the objects', () => {
    renderLab();
    act(() => {
      state().edit({
        type: 'addWire',
        a: parseSeatLabel(doc(), 'a10')!,
        b: parseSeatLabel(doc(), 'a20')!,
        colour: 'red',
      });
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Objects' }));
    const list = screen.getByRole('table', { name: 'Objects on the bench' });
    expect(within(list).getByText('Jumper wire')).toBeInTheDocument();
  });

  it('logs that a part was taken out of the breadboard when it is moved away', () => {
    renderLab();
    seatResistor('e10');
    act(() => {
      state().edit({
        type: 'move',
        targets: [{ kind: 'part', id: doc().parts[0]!.id }],
        dx: 0,
        dy: -300,
      });
    });
    expect(doc().parts[0]!.seating).toBeUndefined();
    expect(
      within(screen.getByRole('log', { name: 'Bench log' })).getByText(
        'R1 was taken out of the breadboard.',
      ),
    ).toBeInTheDocument();
  });
});

/** Builds a bench through the store, the way the page would: the edits are the same ones its controls make. */
const put = (edit: Edit) => {
  const error = state().edit(edit);
  if (error !== undefined) throw new Error(`${edit.type}: ${error}`);
};
const seat = (label: string) => {
  const found = parseSeatLabel(doc(), label);
  if (found === undefined) throw new Error(`no place called ${label}`);
  return found;
};
function setPanel(ref: string, key: string, value: number | string | boolean) {
  const target = doc().instruments.find((i) => i.ref === ref)!;
  put({ type: 'setParam', target: { kind: 'instrument', id: target.id }, key, value });
}
function setPart(ref: string, key: string, value: number | string | boolean) {
  const target = doc().parts.find((p) => p.ref === ref)!;
  put({ type: 'setParam', target: { kind: 'part', id: target.id }, key, value });
}
function resistor(at: string, ohms: number) {
  put({ type: 'add', objectType: 'resistor', x: -500, y: -300 });
  const part = doc().parts.at(-1)!;
  const hole = seat(at);
  if (hole.kind !== 'hole') throw new Error('not a hole');
  put({ type: 'seatPart', partId: part.id, boardId: hole.boardId, hole: hole.hole });
  setPart(part.ref, 'resistance', ohms);
}
function lead(from: string, to: string) {
  put({ type: 'addWire', a: seat(from), b: seat(to), colour: 'red' });
}

/** 10 V across two 1 MΩ resistors in series, and the meter across the lower one: the loaded 4.76 V. */
function divider() {
  put({ type: 'add', objectType: 'psu', x: -400, y: -250 });
  put({ type: 'add', objectType: 'dmm', x: -150, y: -250 });
  setPanel('PSU1', 'power', true);
  setPanel('PSU1', 'output', true);
  setPanel('PSU1', 'voltage', 10);
  resistor('e1', 1e6);
  resistor('d5', 1e6);
  lead('PSU1.POS', 'a1');
  lead('PSU1.NEG', 'a9');
  lead('DMM1.VΩ', 'b5');
  lead('DMM1.COM', 'b9');
}

describe('the semiconductors', () => {
  it('the meter on the diode test reads the forward drop of a diode, and OL the other way round', () => {
    renderLab();
    act(() => {
      put({ type: 'add', objectType: 'diode', x: -500, y: -300 });
      const part = doc().parts.at(-1)!;
      const hole = seat('e1');
      if (hole.kind !== 'hole') throw new Error('not a hole');
      put({ type: 'seatPart', partId: part.id, boardId: hole.boardId, hole: hole.hole });
      put({ type: 'add', objectType: 'dmm', x: -150, y: -250 });
      setPanel('DMM1', 'mode', 'diode');
      lead('DMM1.VΩ', 'a1');
      lead('DMM1.COM', 'a5');
    });
    const target = doc().instruments.find((i) => i.ref === 'DMM1')!;
    act(() =>
      state().send({
        type: 'select',
        refs: [{ kind: 'instrument', id: target.id }],
        additive: false,
      }),
    );
    expect(screen.getByLabelText('Function')).toHaveValue('diode');
    expect(screen.getByText(/^0\.[56]\d\d V$/)).toBeInTheDocument();
  });

  it('an LED is drawn lit in proportion to its current, and dark with none', () => {
    const lit = render(
      <svg>
        <PartArt type="led" params={{ colour: 'red' }} level={1} />
      </svg>,
    );
    const halo = lit.container.querySelectorAll('circle').length;
    lit.unmount();
    const dark = render(
      <svg>
        <PartArt type="led" params={{ colour: 'red' }} level={0} />
      </svg>,
    );
    expect(halo).toBe(1);
    expect(dark.container.querySelectorAll('circle')).toHaveLength(0);
  });
});

describe('the generator, the scope and the meter on AC', () => {
  const select = (ref: string) => {
    const target = doc().instruments.find((i) => i.ref === ref)!;
    act(() =>
      state().send({
        type: 'select',
        refs: [{ kind: 'instrument', id: target.id }],
        additive: false,
      }),
    );
  };

  /** The generator into the scope: a 1 kHz sine of 2 V peak on column 1, and the clip of the scope on the chassis. */
  function generatorIntoScope() {
    put({ type: 'add', objectType: 'fgen', x: 350, y: -250 });
    put({ type: 'add', objectType: 'scope', x: 100, y: -250 });
    setPanel('FG1', 'output', true);
    setPanel('FG1', 'amplitude', 2);
    setPanel('OSC1', 'timeDiv', 5e-4);
    lead('FG1.OUT', 'a1');
    lead('OSC1.CH1', 'b1');
    lead('OSC1.CH1G', 'a2');
  }

  it('the generator: an output switch, a waveform, a frequency, and a duty cycle for the shapes that have one', () => {
    renderLab();
    act(() => put({ type: 'add', objectType: 'fgen', x: 350, y: -250 }));
    select('FG1');
    expect(screen.queryByLabelText(/^Duty cycle/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Waveform'), { target: { value: 'square' } });
    expect(doc().instruments[0]!.panel['shape']).toBe('square');
    expect(screen.getByLabelText(/^Duty cycle/)).toBeInTheDocument();
    const frequency = screen.getByLabelText(/^Frequency/);
    fireEvent.change(frequency, { target: { value: '2k' } });
    fireEvent.blur(frequency);
    expect(doc().instruments[0]!.panel['frequency']).toBe(2000);
    fireEvent.click(screen.getByRole('button', { name: 'Output off' }));
    expect(doc().instruments[0]!.panel['output']).toBe(true);
    expect(screen.getByRole('button', { name: 'Output on' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('the scope draws the solved trace and measures it, and its readout is text', () => {
    renderLab();
    act(() => generatorIntoScope());
    select('OSC1');
    const screenSvg = screen.getByTestId('scope-screen');
    expect(screenSvg.querySelector('path[stroke="#e6d62a"]')).not.toBeNull();
    expect(screen.getByText('Peak to peak')).toBeInTheDocument();
    expect(screen.getByText('Frequency')).toBeInTheDocument();
    expect(screen.getByText(/Solved in \d+ steps of/)).toBeInTheDocument();
  });

  it('stop holds the screen, and run lets it go', () => {
    renderLab();
    act(() => generatorIntoScope());
    select('OSC1');
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(doc().instruments[1]!.panel['run']).toBe(false);
    expect(screen.getByText(/The screen is held/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(doc().instruments[1]!.panel['run']).toBe(true);
  });

  it('autoset puts a 1 kHz signal of 4 V peak to peak on the screen', () => {
    renderLab();
    act(() => {
      generatorIntoScope();
      setPanel('FG1', 'offset', 1);
      setPanel('OSC1', 'timeDiv', 5e-3);
      setPanel('OSC1', 'ch1Scale', 5);
    });
    select('OSC1');
    fireEvent.click(screen.getByRole('button', { name: 'Autoset' }));
    expect(doc().instruments[1]!.panel['timeDiv']).toBe(2e-4);
    expect(doc().instruments[1]!.panel['ch1Scale']).toBe(1);
  });

  it('the scope finds a ground loop: the clip and the generator ground on two points', () => {
    renderLab();
    act(() => {
      generatorIntoScope();
      lead('FG1.GND', 'a5');
    });
    expect(state().solution!.findings.map((f) => f.code)).toContain('SCOPE_GROUND_LOOP');
  });

  it('the meter on AC volts reads the RMS and says how it was found', () => {
    renderLab();
    act(() => {
      put({ type: 'add', objectType: 'fgen', x: 350, y: -250 });
      put({ type: 'add', objectType: 'dmm', x: -150, y: -250 });
      setPanel('FG1', 'output', true);
      setPanel('FG1', 'amplitude', 2);
      setPanel('DMM1', 'mode', 'vac');
      lead('FG1.OUT', 'a1');
      lead('FG1.GND', 'a2');
      lead('DMM1.VΩ', 'b1');
      lead('DMM1.COM', 'b2');
    });
    select('DMM1');
    expect(screen.getByText('1.414 V')).toBeInTheDocument();
    expect(screen.getByText(/from the phasors of the circuit at 1 kHz/)).toBeInTheDocument();
  });
});

describe('the instruments', () => {
  const select = (ref: string) => {
    const target = doc().instruments.find((i) => i.ref === ref)!;
    act(() =>
      state().send({
        type: 'select',
        refs: [{ kind: 'instrument', id: target.id }],
        additive: false,
      }),
    );
  };

  it('the meter shows the loaded reading that the solver calculates, as text', () => {
    renderLab();
    act(() => divider());
    select('DMM1');
    expect(screen.getByText('4.76 V')).toBeInTheDocument();
    expect(screen.getByText(/Auto range: 40 V/)).toBeInTheDocument();
  });

  it('the supply: power and output are switches, the settings are numbers, and the readout says what it does', () => {
    renderLab();
    act(() => put({ type: 'add', objectType: 'psu', x: -400, y: -250 }));
    select('PSU1');
    expect(screen.getByText('The supply is switched off.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Power' }));
    expect(doc().instruments[0]!.panel['power']).toBe(true);
    expect(screen.getByText('Output off. Set to 5.00 V, limit 1 A.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Output off' }));
    expect(doc().instruments[0]!.panel['output']).toBe(true);
    expect(screen.getByRole('button', { name: 'Output on' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const volts = screen.getByLabelText(/^Voltage/);
    fireEvent.change(volts, { target: { value: '12' } });
    fireEvent.blur(volts);
    expect(doc().instruments[0]!.panel['voltage']).toBe(12);
    expect(screen.getByText('Output 12.00 V and 0.000 A. Constant voltage.')).toBeInTheDocument();
    fireEvent.change(volts, { target: { value: '31' } });
    fireEvent.blur(volts);
    expect(
      screen.getByText('That value is not allowed here.', { selector: '.invalid-feedback' }),
    ).toBeInTheDocument();
    expect(doc().instruments[0]!.panel['voltage']).toBe(12);
  });

  it('the meter: a function and a range, and going back to another function goes back to auto', () => {
    renderLab();
    act(() => put({ type: 'add', objectType: 'dmm', x: -150, y: -250 }));
    select('DMM1');
    expect(screen.getByLabelText('Function')).toHaveValue('vdc');
    fireEvent.change(screen.getByLabelText('Range'), { target: { value: '1' } });
    expect(doc().instruments[0]!.panel['range']).toBe('1');
    fireEvent.change(screen.getByLabelText('Function'), { target: { value: 'ohm' } });
    expect(doc().instruments[0]!.panel['mode']).toBe('ohm');
    expect(doc().instruments[0]!.panel['range']).toBe('auto');
    // A function with one range has nothing to choose.
    fireEvent.change(screen.getByLabelText('Function'), { target: { value: 'adc' } });
    expect(screen.queryByLabelText('Range')).toBeNull();
    fireEvent.change(screen.getByLabelText('Function'), { target: { value: 'off' } });
    expect(screen.getByText('The meter is switched off.')).toBeInTheDocument();
  });

  it('says ---- and why when the leads are in the wrong sockets, and OL when the value is over a fixed range', () => {
    renderLab();
    act(() => {
      divider();
      put({ type: 'add', objectType: 'dmm', x: 0, y: -250 });
      setPanel('DMM2', 'mode', 'madc');
      lead('DMM2.VΩ', 'c1');
      lead('DMM2.COM', 'c9');
      setPanel('DMM1', 'range', '1');
    });
    select('DMM2');
    expect(
      screen.getByText('---- The leads are not in the sockets this function uses.'),
    ).toBeInTheDocument();
    select('DMM1');
    expect(screen.getByText('OL: the value is above the range.')).toBeInTheDocument();
  });

  it('an ammeter across the supply blows its fuse once, the console says so, and the fuse is part of the saved bench', () => {
    renderLab();
    act(() => {
      put({ type: 'add', objectType: 'psu', x: -400, y: -250 });
      put({ type: 'add', objectType: 'dmm', x: -150, y: -250 });
      setPanel('PSU1', 'power', true);
      setPanel('PSU1', 'output', true);
      setPanel('PSU1', 'currentLimit', 0.5);
      setPanel('DMM1', 'mode', 'madc');
      lead('PSU1.POS', 'a1');
      lead('PSU1.NEG', 'a5');
      lead('DMM1.MA', 'b1');
      lead('DMM1.COM', 'b5');
    });
    expect(doc().instruments[1]!.panel['fuseMa']).toBe('blown');
    const log = within(screen.getByRole('log', { name: 'Bench log' }));
    expect(
      log.getByText('The mA fuse of DMM1 blew at 0.500 A. It is rated for 0.4 A.'),
    ).toBeInTheDocument();
    select('DMM1');
    expect(screen.getByText('The mA fuse is blown.')).toBeInTheDocument();
    // It was written into the bench without a step of its own: one undo takes back the lead that caused it.
    act(() => state().undo());
    expect(doc().wires).toHaveLength(3);
    expect(doc().instruments[1]!.panel['fuseMa']).toBe('ok');
    act(() => state().redo());
    expect(doc().wires).toHaveLength(4);
    expect(doc().instruments[1]!.panel['fuseMa']).toBe('blown');
  });

  it('a fuse that is replaced while the cause is still there blows again', () => {
    renderLab();
    act(() => {
      put({ type: 'add', objectType: 'psu', x: -400, y: -250 });
      put({ type: 'add', objectType: 'dmm', x: -150, y: -250 });
      setPanel('PSU1', 'power', true);
      setPanel('PSU1', 'output', true);
      setPanel('DMM1', 'mode', 'madc');
      lead('PSU1.POS', 'a1');
      lead('PSU1.NEG', 'a5');
      lead('DMM1.MA', 'b1');
      lead('DMM1.COM', 'b5');
    });
    select('DMM1');
    fireEvent.click(screen.getByRole('button', { name: 'Replace fuse' }));
    expect(doc().instruments[1]!.panel['fuseMa']).toBe('blown');
    const blew = state().log.filter((l) => l.key === 'vlab.log.fuseBlown');
    expect(blew).toHaveLength(2);
  });

  it('the Connections tab explains each problem with its numbers and what to do', () => {
    renderLab();
    act(() => {
      put({ type: 'add', objectType: 'psu', x: -400, y: -250 });
      put({ type: 'add', objectType: 'dmm', x: -150, y: -250 });
      setPanel('PSU1', 'power', true);
      setPanel('PSU1', 'output', true);
      setPanel('PSU1', 'currentLimit', 0.5);
      setPanel('DMM1', 'mode', 'madc');
      lead('PSU1.POS', 'a1');
      lead('PSU1.NEG', 'a5');
      lead('DMM1.MA', 'b1');
      lead('DMM1.COM', 'b5');
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Connections' }));
    expect(screen.getByText(/DMM1 is across two points with only/)).toBeInTheDocument();
    expect(screen.getByText(/An ammeter goes in series/)).toBeInTheDocument();
    expect(screen.getByText(/The mA fuse of DMM1 is blown/)).toBeInTheDocument();
  });

  it('the Connections tab names a reference and shows the potential of the other groups', () => {
    renderLab();
    act(() => divider());
    fireEvent.click(screen.getByRole('tab', { name: 'Connections' }));
    expect(screen.getAllByText(/reference, 0 V/).length).toBeGreaterThan(0);
    // There is no Worker in the test browser, so it is calculated on the page, and it says so.
    expect(screen.getByText('Calculated on this page.')).toBeInTheDocument();
    expect(screen.getAllByText(/\b10(\.0+)? V/).length).toBeGreaterThan(0);
  });

  it('a lead from a socket to a hole is added by name, and it is a banana lead', () => {
    renderLab();
    act(() => put({ type: 'add', objectType: 'psu', x: -400, y: -250 }));
    fireEvent.click(screen.getByRole('tab', { name: 'Connections' }));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: 'PSU1.POS' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'a10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add wire' }));
    expect(doc().wires[0]).toMatchObject({ kind: 'banana' });
    expect(screen.getByText('Wire added from PSU1.POS to a10.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Test lead' })).toBeInTheDocument();
  });

  it('a lead is drawn with the wire tool from a socket to a hole, and clipped to the lead of a part', () => {
    const canvas = renderLab();
    act(() => {
      put({ type: 'add', objectType: 'dmm', x: -300, y: -200 });
      put({ type: 'add', objectType: 'resistor', x: -200, y: -150 });
    });
    fireEvent.click(screen.getByRole('button', { name: 'Wire (W)' }));
    const click = (p: { x: number; y: number }) => {
      fireEvent.pointerDown(canvas, pointer(p.x, p.y));
      fireEvent.pointerUp(canvas, pointer(p.x, p.y));
    };
    click(seatPoint(doc(), seat('DMM1.COM'))!);
    click(holePoint('a10'));
    expect(doc().wires[0]).toMatchObject({ kind: 'banana' });
    click(seatPoint(doc(), seat('DMM1.VΩ'))!);
    click(seatPoint(doc(), seat('R1.A'))!);
    expect(doc().wires[1]).toMatchObject({ kind: 'alligator' });
  });
});

describe('protection, settings and short circuits', () => {
  const pick = (ref: string) => {
    const target = doc().instruments.find((i) => i.ref === ref)!;
    act(() =>
      state().send({
        type: 'select',
        refs: [{ kind: 'instrument', id: target.id }],
        additive: false,
      }),
    );
  };

  it('the overcurrent trip switches the output off, says PROT, and pressing Output tries again', () => {
    renderLab();
    act(() => {
      put({ type: 'add', objectType: 'psu', x: -400, y: -250 });
      setPanel('PSU1', 'power', true);
      setPanel('PSU1', 'output', true);
      setPanel('PSU1', 'currentLimit', 0.5);
      setPanel('PSU1', 'protect', true);
      resistor('e1', 1);
      lead('PSU1.POS', 'a1');
      lead('PSU1.NEG', 'a5');
    });
    expect(doc().instruments[0]!.panel).toMatchObject({ tripped: true, output: false });
    pick('PSU1');
    expect(
      screen.getByText(/PROT: the overcurrent trip has switched the output off/),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('log', { name: 'Bench log' })).getByText(
        'The overcurrent trip of PSU1 switched its output off at 0.5 A.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Output off' }));
    // The cause is still there, so it trips again.
    expect(doc().instruments[0]!.panel).toMatchObject({ tripped: true, output: false });
    expect(state().log.filter((l) => l.key === 'vlab.log.tripped')).toHaveLength(2);
  });

  it('a short circuit is named in the Connections tab with its numbers', () => {
    renderLab();
    act(() => {
      put({ type: 'add', objectType: 'psu', x: -400, y: -250 });
      setPanel('PSU1', 'power', true);
      setPanel('PSU1', 'output', true);
      lead('PSU1.POS', 'a1');
      lead('PSU1.NEG', 'b1');
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Connections' }));
    expect(screen.getByText(/PSU1 has only .* across its output/)).toBeInTheDocument();
    expect(
      screen.getByText(/Remove the lead or the part that joins its two terminals/),
    ).toBeInTheDocument();
  });

  it('the settings of the bench are on the properties when nothing is selected', () => {
    renderLab();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Fuses can open' }));
    expect(doc().settings.damage).toBe(false);
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Show the worst the stated accuracy allows' }),
    );
    expect(doc().settings.instrumentAccuracy).toBe(true);
    fireEvent.change(screen.getByLabelText('Values of parts'), { target: { value: 'sampled' } });
    expect(doc().settings.toleranceMode).toBe('sampled');
    const contact = screen.getByLabelText(/^Resistance of each contact/);
    fireEvent.change(contact, { target: { value: '5' } });
    fireEvent.blur(contact);
    expect(doc().settings.contactResistance).toBe(5);
    fireEvent.change(contact, { target: { value: '50' } });
    fireEvent.blur(contact);
    expect(
      screen.getByText('That value is not allowed here.', { selector: '.invalid-feedback' }),
    ).toBeInTheDocument();
  });

  it('with the stated accuracy applied the meter shows its worst case, and says so', () => {
    renderLab();
    act(() => {
      divider();
      put({ type: 'setSetting', key: 'instrumentAccuracy', value: true });
    });
    pick('DMM1');
    expect(screen.getByText('4.81 V')).toBeInTheDocument();
    expect(screen.getByText(/The worst of the stated accuracy/)).toBeInTheDocument();
  });
});

describe('the drawings of the instruments and the leads', () => {
  it('the meter and the supply show on their displays what the solver gave them', () => {
    renderLab();
    act(() => divider());
    const solution = state().solution!;
    const meter = render(
      <svg>
        <InstrumentArt type="dmm" display={solution.displays[doc().instruments[1]!.id]} />
      </svg>,
    );
    expect(meter.container.textContent).toContain('4.76');
    expect(meter.container.textContent).toContain('V');
    const supply = render(
      <svg>
        <InstrumentArt type="psu" display={solution.displays[doc().instruments[0]!.id]} />
      </svg>,
    );
    expect(supply.container.textContent).toContain('10.00');
  });

  it('a display whose number did not verify carries a mark, and one that did not', () => {
    renderLab();
    act(() => divider());
    const ok = state().solution!.displays[doc().instruments[1]!.id] as DmmDisplay;
    const marked = render(
      <svg>
        <InstrumentArt type="dmm" display={{ ...ok, unverified: true }} />
      </svg>,
    );
    expect(marked.container.textContent).toContain('!');
    const clean = render(
      <svg>
        <InstrumentArt type="dmm" display={ok} />
      </svg>,
    );
    expect(clean.container.textContent).not.toContain('!');
  });

  it('with nothing to show they show dashes, and an instrument with no model shows nothing it did not get', () => {
    const meter = render(
      <svg>
        <InstrumentArt type="dmm" />
      </svg>,
    );
    expect(meter.container.textContent).toContain('----');
    const scope = render(
      <svg>
        <InstrumentArt type="scope" />
      </svg>,
    );
    expect(scope.container.textContent).not.toMatch(/\d\.\d/);
  });

  it('a lead has a plug at a socket and jaws on a lead, a jumper only its pins', () => {
    renderLab();
    act(() => {
      put({ type: 'add', objectType: 'dmm', x: -300, y: -200 });
      put({ type: 'add', objectType: 'resistor', x: -200, y: -150 });
      lead('DMM1.COM', 'a10');
      lead('DMM1.VΩ', 'R1.A');
      lead('a12', 'a20');
    });
    const drawn = doc().wires.map(
      (wire) =>
        render(
          <svg>
            <WireView wire={wire} points={wirePolyline(doc(), wire)} selected={false} />
          </svg>,
        ).container,
    );
    expect(drawn[0]!.querySelector('.vlab-plug')).not.toBeNull();
    expect(drawn[0]!.querySelector('.vlab-clip')).toBeNull();
    expect(drawn[1]!.querySelector('.vlab-plug')).not.toBeNull();
    expect(drawn[1]!.querySelector('.vlab-clip')).not.toBeNull();
    expect(drawn[2]!.querySelector('.vlab-plug')).toBeNull();
    expect(drawn[2]!.querySelector('.vlab-wire-pin')).not.toBeNull();
  });
});

describe('the workspace: menu, aids, status and data sheet', () => {
  const dropPart = (type: string, x: number, y: number) =>
    act(() => state().send({ type: 'drop', objectType: type, world: { x, y } }));

  it('a right click on a part selects it and offers rotate, duplicate and delete', () => {
    const canvas = renderLab();
    dropPart('resistor', -300, -200);
    act(() => state().send({ type: 'select', refs: [], additive: false }));
    const at = { x: doc().parts[0]!.x, y: doc().parts[0]!.y };
    fireEvent.contextMenu(canvas, { clientX: at.x, clientY: at.y });
    expect(state().ui.selection).toEqual([{ kind: 'part', id: doc().parts[0]!.id }]);
    const menu = screen.getByRole('menu', { name: 'Bench actions' });
    expect(within(menu).getByRole('menuitem', { name: 'Rotate (R)' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Duplicate (Ctrl+D)' })).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole('menuitem', { name: /^Delete/ }));
    expect(doc().parts).toHaveLength(0);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('a right click on the bare table offers the view aids, and the entries switch them', () => {
    const canvas = renderLab();
    fireEvent.contextMenu(canvas, { clientX: -300, clientY: 250 });
    const menu = screen.getByRole('menu', { name: 'Bench actions' });
    expect(within(menu).getByRole('menuitem', { name: 'Select everything' })).toBeInTheDocument();
    const grid = within(menu).getByRole('menuitemcheckbox', { name: 'Show grid (G)' });
    expect(grid).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(grid);
    expect(state().ui.grid).toBe(false);
  });

  it('Escape closes the menu and the arrow keys move through it', () => {
    const canvas = renderLab();
    fireEvent.contextMenu(canvas, { clientX: -300, clientY: 250 });
    const menu = screen.getByRole('menu');
    const items = [...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(items[1]).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('the toolbar and the keys G, S and P switch the grid, the snap and the lead names', () => {
    const canvas = renderLab();
    const grid = screen.getByRole('button', { name: 'Show grid (G)' });
    expect(grid).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(grid);
    expect(state().ui.grid).toBe(false);
    fireEvent.keyDown(canvas, { key: 's' });
    expect(state().ui.snap).toBe(false);
    dropPart('resistor', -300, -200);
    expect(canvas.querySelectorAll('.vlab-pin')).toHaveLength(0);
    fireEvent.keyDown(canvas, { key: 'p' });
    expect([...canvas.querySelectorAll('.vlab-pin')].map((n) => n.textContent)).toEqual(['A', 'B']);
  });

  it('? opens the list of shortcuts and Escape closes it', () => {
    const canvas = renderLab();
    fireEvent.keyDown(canvas, { key: '?' });
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(dialog).getByText('Ctrl+D')).toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull();
  });

  it('shows the data sheet of a part: its pins, and the limits of the real part', () => {
    renderLab();
    dropPart('led', -300, -200);
    fireEvent.click(screen.getByText(/^Data sheet: LED/));
    const table = screen.getByRole('table', { name: 'Pins' });
    expect(within(table).getByText('Anode')).toBeInTheDocument();
    expect(
      within(table).getByText('The longer lead: goes to the positive side.'),
    ).toBeInTheDocument();
    expect(within(table).getByText('Cathode')).toBeInTheDocument();
    expect(screen.getByText('25 mA')).toBeInTheDocument();
    expect(screen.getByText('Opens when the current is twice 25 mA.')).toBeInTheDocument();
  });

  it('puts a badge on an object with a warning, and says how many in the status', () => {
    renderLab();
    expect(screen.getByText('Nothing on the bench to check')).toBeInTheDocument();
    act(() => {
      state().edit({
        type: 'addWire',
        a: { kind: 'hole', boardId: 'b1', hole: 't/10/a' },
        b: { kind: 'free', x: 0, y: 120 },
        colour: 'red',
      });
    });
    expect(document.querySelector('[data-badge="wire:w1"]')).not.toBeNull();
    expect(screen.getByText('1 problem to look at')).toBeInTheDocument();
  });

  it('does not make a wire across a supply, says why, and makes it when Shift is held', () => {
    const canvas = renderLab();
    act(() => {
      state().edit({ type: 'add', objectType: 'psu', x: -300, y: -200 });
    });
    const psu = doc().instruments[0]!;
    const jack = (name: string) =>
      seatPoint(doc(), { kind: 'jack', instrumentId: psu.id, jack: name })!;
    fireEvent.click(screen.getByRole('button', { name: 'Wire (W)' }));
    const from = jack('POS');
    const to = jack('NEG');
    fireEvent.pointerDown(canvas, pointer(from.x, from.y));
    fireEvent.pointerMove(canvas, pointer(to.x, to.y));
    fireEvent.pointerUp(canvas, pointer(to.x, to.y));
    expect(doc().wires).toHaveLength(0);
    expect(screen.getByRole('alert')).toHaveTextContent(/short across the supply/);
    fireEvent.pointerDown(canvas, pointer(from.x, from.y));
    fireEvent.pointerMove(canvas, pointer(to.x, to.y));
    fireEvent.pointerUp(canvas, pointer(to.x, to.y, { shiftKey: true }));
    expect(doc().wires).toHaveLength(1);
  });

  it('draws a wire in one drag from one hole to another', () => {
    const canvas = renderLab();
    fireEvent.click(screen.getByRole('button', { name: 'Wire (W)' }));
    const a = holePoint('a10');
    const b = holePoint('a20');
    fireEvent.pointerDown(canvas, pointer(a.x, a.y));
    fireEvent.pointerMove(canvas, pointer(b.x, b.y));
    fireEvent.pointerUp(canvas, pointer(b.x, b.y));
    expect(doc().wires).toHaveLength(1);
  });

  it('lines up two selected parts from the properties', () => {
    renderLab();
    dropPart('resistor', -300, -200);
    dropPart('led', -200, -150);
    act(() =>
      state().send({
        type: 'select',
        refs: doc().parts.map((p) => ({ kind: 'part' as const, id: p.id })),
        additive: false,
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Align left' }));
    const xs = doc().parts.map((p) => p.x);
    expect(xs[0]).toBe(xs[1]);
  });
});

describe('the component library', () => {
  const list = () => document.querySelector('.vlab-tray') as HTMLElement;
  const buttonNamed = (name: string) => within(list()).getByRole('button', { name });
  const type = (text: string) =>
    fireEvent.change(screen.getByPlaceholderText('Search the library'), {
      target: { value: text },
    });

  it('has an entry for every part: the whole library is listed, grouped', () => {
    renderLab();
    expect(within(list()).getByText(`${LIBRARY.length} components`)).toBeInTheDocument();
    expect(within(list()).getByRole('heading', { name: 'Logic ICs' })).toBeInTheDocument();
    expect(within(list()).getByRole('heading', { name: 'Semiconductors' })).toBeInTheDocument();
  });

  it('searches by part number, by a word for what it is, and by a pin', () => {
    renderLab();
    type('op amp');
    for (const name of [
      'LM741 operational amplifier',
      'LM358 dual operational amplifier',
      'LM324 quad operational amplifier',
    ])
      expect(buttonNamed(name)).toBeInTheDocument();
    expect(within(list()).queryByRole('button', { name: 'Resistor' })).toBeNull();
    type('discharge');
    expect(buttonNamed('NE555 timer')).toBeInTheDocument();
    type('zzz');
    expect(within(list()).getByText(/Nothing matches/)).toBeInTheDocument();
  });

  it('narrows by group and by how the part is modelled, from the filters', () => {
    renderLab();
    fireEvent.change(screen.getByLabelText('All groups'), { target: { value: 'logic-ic' } });
    expect(within(list()).queryByRole('button', { name: 'Resistor' })).toBeNull();
    expect(buttonNamed('7400 quad 2-input NAND')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('All groups'), { target: { value: 'all' } });
    fireEvent.click(screen.getByLabelText('Not complete'));
    expect(buttonNamed('NE555 timer')).toBeInTheDocument();
    expect(within(list()).queryByRole('button', { name: 'Resistor' })).toBeNull();
  });

  it('keeps favourites: a star, a view of the starred, and the star kept in the browser', () => {
    renderLab();
    fireEvent.click(screen.getByRole('button', { name: 'Star NE555 timer' }));
    expect(useLibraryPrefs.getState().prefs.favourites).toEqual(['ne555']);
    expect(JSON.parse(window.localStorage.getItem(LIBRARY_PREFS_KEY)!).favourites).toEqual([
      'ne555',
    ]);
    fireEvent.click(within(list()).getByRole('button', { name: 'Favourites' }));
    expect(buttonNamed('NE555 timer')).toBeInTheDocument();
    expect(within(list()).queryByRole('button', { name: 'Resistor' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove the star from NE555 timer' }));
    expect(within(list()).getByText(/Nothing starred yet/)).toBeInTheDocument();
  });

  it('lists what was put on the bench last, most recent first', () => {
    renderLab();
    fireEvent.click(within(list()).getByRole('button', { name: 'Recent' }));
    expect(within(list()).getByText(/Nothing used yet/)).toBeInTheDocument();
    fireEvent.click(within(list()).getByRole('button', { name: 'All' }));
    fireEvent.keyDown(buttonNamed('Resistor'), { key: 'Enter' });
    fireEvent.keyDown(buttonNamed('NE555 timer'), { key: 'Enter' });
    expect(useLibraryPrefs.getState().prefs.recent).toEqual(['ne555', 'resistor']);
    fireEvent.click(within(list()).getByRole('button', { name: 'Recent' }));
    // The thumbnail of a chip has its part number printed on it, so the labels are read, not the buttons.
    const names = [...list().querySelectorAll('.vlab-tray__label')].map((n) => n.textContent);
    expect(names).toEqual(['NE555 timer', 'Resistor']);
  });

  it('puts an entry on the bench with its settings: an LM741 is an 8-pin IC set to LM741', () => {
    renderLab();
    fireEvent.keyDown(buttonNamed('LM741 operational amplifier'), { key: 'Enter' });
    expect(doc().parts[0]).toMatchObject({ type: 'ic-dip8', params: { device: 'LM741' } });
    expect(screen.getByText(/^Data sheet: LM741/)).toBeInTheDocument();
  });

  it('puts down an entry that is dragged onto the bench, and one that is picked up and clicked', () => {
    const canvas = renderLab();
    fireEvent.drop(canvas, {
      clientX: 300,
      clientY: 100,
      dataTransfer: {
        types: [DRAG_TYPE],
        getData: (t: string) => (t === DRAG_TYPE ? 'zener-9v1' : ''),
      },
    });
    expect(doc().parts[0]).toMatchObject({ type: 'zener', params: { breakdownVoltage: 9.1 } });
    fireEvent.click(buttonNamed('NE555 timer'));
    expect(state().ui.armed).toBe('ne555');
    fireEvent.pointerDown(canvas, pointer(200, -150));
    fireEvent.pointerUp(canvas, pointer(200, -150));
    expect(doc().parts[1]).toMatchObject({ type: 'ic-dip8', params: { device: 'NE555' } });
  });

  it('opens the data sheet of an entry from the list: pinout, pins, limits, the model and what it leaves out', () => {
    renderLab();
    fireEvent.click(screen.getByRole('button', { name: 'Data sheet of NE555 timer' }));
    const sheet = within(list()).getByRole('region', { name: 'Data sheet of NE555 timer' });
    expect(within(sheet).getByRole('img', { name: 'Pinout of NE555 timer' })).toBeInTheDocument();
    const pins = within(sheet).getByRole('table', { name: 'Pins' });
    expect(within(pins).getAllByRole('row')).toHaveLength(9);
    expect(within(pins).getByText('DISCH')).toBeInTheDocument();
    expect(within(sheet).getByText('Partly built')).toBeInTheDocument();
    expect(within(sheet).getByText(/cannot run as an astable/)).toBeInTheDocument();
    expect(within(sheet).getByText('Not modelled')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close the data sheet of NE555 timer' }));
    expect(within(list()).queryByRole('region')).toBeNull();
  });

  it('marks every pin of a package in the pinout picture, with the number printed on the package', () => {
    renderLab();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Data sheet of 74138 3-to-8 line decoder / demultiplexer',
      }),
    );
    const picture = within(list()).getByRole('img', { name: /Pinout of 74138/ });
    expect(picture.querySelectorAll('[data-pin]')).toHaveLength(16);
    expect(picture.querySelector('[data-pin="16"] text')?.textContent).toBe('16');
  });

  it('reads stored preferences with suspicion', () => {
    window.localStorage.setItem(LIBRARY_PREFS_KEY, '{not json');
    expect(loadPrefs()).toEqual(EMPTY_PREFS);
    window.localStorage.setItem(
      LIBRARY_PREFS_KEY,
      JSON.stringify({ favourites: ['ne555', 'nope'], recent: 4 }),
    );
    expect(loadPrefs()).toEqual({ favourites: ['ne555'], recent: [] });
  });
});

describe('the drawings of the library parts', () => {
  const draw = (type: string, params: Record<string, string | number | boolean> = {}, extra = {}) =>
    render(
      <svg>
        <PartArt type={type} params={params} {...extra} />
      </svg>,
    ).container;

  it('draws every part of the catalogue as something', () => {
    for (const def of CATALOGUE.filter((d) => d.kind === 'part')) {
      expect(
        draw(def.type, { device: 'generic', model: '7805' }).querySelector('svg')!.children.length,
        def.type,
      ).toBeGreaterThan(0);
    }
  });

  it('draws the armature of a relay where it is: pulled in or let go', () => {
    const pulled = draw('relay', { coil: '5V', state: 1 });
    const out = draw('relay', { coil: '5V', state: 0 });
    expect(pulled.innerHTML).not.toBe(out.innerHTML);
    expect(pulled.innerHTML).toContain('#3fb950');
  });

  it('lights the segments of a display from the current in each', () => {
    const lit = draw(
      'seven-segment',
      { colour: 'red' },
      { segments: { A: 0.01, B: 0.01, G: 0.01 } },
    );
    const lampOn = [...lit.querySelectorAll('[data-segment]')].filter(
      (n) => n.getAttribute('fill') === '#ff3b30',
    );
    expect(lampOn.map((n) => n.getAttribute('data-segment')).sort()).toEqual(['A', 'B', 'G']);
  });

  it('lights a logic probe by what it reads', () => {
    expect(
      draw('logic-probe', {}, { probe: 'high' })
        .querySelector('[data-probe]')!
        .getAttribute('fill'),
    ).toBe('#ff3b30');
    expect(
      draw('logic-probe', {}, { probe: 'low' }).querySelector('[data-probe]')!.getAttribute('fill'),
    ).toBe('#3fe35d');
  });
});

describe('the instruments of Phase 5', () => {
  const select = (ref: string) => {
    const target = doc().instruments.find((i) => i.ref === ref)!;
    act(() =>
      state().send({
        type: 'select',
        refs: [{ kind: 'instrument', id: target.id }],
        additive: false,
      }),
    );
  };
  const seatPart = (type: string, at: string, key: string, value: number) => {
    put({ type: 'add', objectType: type, x: -500, y: -300 });
    const part = doc().parts.at(-1)!;
    const hole = seat(at);
    if (hole.kind !== 'hole') throw new Error('not a hole');
    put({ type: 'seatPart', partId: part.id, boardId: hole.boardId, hole: hole.hole });
    setPart(part.ref, key, value);
  };
  /** 10 V across two 10 kohm resistors, and the analog voltmeter across the lower one. */
  function analogDivider() {
    put({ type: 'add', objectType: 'psu', x: -400, y: -250 });
    put({ type: 'add', objectType: 'avm', x: -150, y: -250 });
    setPanel('PSU1', 'power', true);
    setPanel('PSU1', 'output', true);
    setPanel('PSU1', 'voltage', 10);
    resistor('e1', 1e4);
    resistor('d5', 1e4);
    lead('PSU1.POS', 'a1');
    lead('PSU1.NEG', 'a9');
    lead('AV1.+', 'b5');
    lead('AV1.-', 'b9');
  }

  it('are in the library, and a person can find each of them by what it measures', () => {
    renderLab();
    for (const id of ['avm', 'aam', 'lcr', 'la'])
      expect(LIBRARY.find((e) => e.id === id)).toBeDefined();
    expect(screen.getByRole('button', { name: /^Analog voltmeter/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Analog ammeter/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^LCR meter/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Logic analyzer/ })).toBeInTheDocument();
  });

  it('the analog voltmeter reads the loaded value as text, and its sensitivity changes the loading', () => {
    renderLab();
    act(() => analogDivider());
    select('AV1');
    // 10 kohm across 200 kohm: 4.878 V on a scale read to 0.04 V.
    expect(screen.getByText('4.88 V')).toBeInTheDocument();
    expect(screen.getByText(/The meter changed it by -2\.44 %/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Sensitivity'), { target: { value: '1k' } });
    expect(doc().instruments.find((i) => i.ref === 'AV1')!.panel['sensitivity']).toBe('1k');
    expect(screen.getByText('3.32 V')).toBeInTheDocument();
    expect(screen.getByText(/The meter changed it by -33\.33 %/)).toBeInTheDocument();
  });

  it('the analog voltmeter with its leads reversed says the pointer is against its pin, and the console lists the mistake', () => {
    renderLab();
    act(() => {
      put({ type: 'add', objectType: 'psu', x: -400, y: -250 });
      put({ type: 'add', objectType: 'avm', x: -150, y: -250 });
      setPanel('PSU1', 'power', true);
      setPanel('PSU1', 'output', true);
      lead('PSU1.POS', 'a1');
      lead('PSU1.NEG', 'a5');
      lead('AV1.+', 'b5');
      lead('AV1.-', 'b1');
    });
    select('AV1');
    expect(screen.getByText(/The pointer is against its pin/)).toBeInTheDocument();
    expect(state().solution!.findings.map((f) => f.code)).toContain('ANALOG_REVERSED');
  });

  it('the analog ammeter has the burden of its shunt on the range, as text', () => {
    renderLab();
    act(() => {
      put({ type: 'add', objectType: 'psu', x: -400, y: -250 });
      put({ type: 'add', objectType: 'aam', x: -150, y: -250 });
      setPanel('PSU1', 'power', true);
      setPanel('PSU1', 'output', true);
      setPanel('PSU1', 'voltage', 10);
      setPanel('AA1', 'range', '0.01');
      resistor('e1', 1000);
      lead('PSU1.POS', 'a1');
      lead('PSU1.NEG', 'a9');
      lead('AA1.+', 'b5');
      lead('AA1.-', 'b9');
    });
    select('AA1');
    expect(screen.getByText('9.96 mA')).toBeInTheDocument();
    expect(screen.getByText(/Burden voltage: 49\.8 mV/)).toBeInTheDocument();
  });

  it('the LCR meter reads an inductor, with the function, the frequency and the equivalent circuit as controls', () => {
    renderLab();
    act(() => {
      put({ type: 'add', objectType: 'lcr', x: -150, y: -250 });
      seatPart('inductor', 'e1', 'inductance', 0.01);
      lead('LCR1.HI', 'a1');
      lead('LCR1.LO', 'a5');
    });
    select('LCR1');
    expect(screen.getByText(/Inductance 10\.00 mH/)).toBeInTheDocument();
    expect(screen.getByText(/Impedance 62\.83 Ω, phase 90\.00°/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Frequency'), { target: { value: '10000' } });
    expect(screen.getByText(/Impedance 628\.3 Ω/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Measures'), { target: { value: 'C' } });
    expect(doc().instruments[0]!.panel['function']).toBe('C');
  });

  it('the LCR meter on a circuit with a supply on it says so, and reads nothing', () => {
    renderLab();
    act(() => {
      put({ type: 'add', objectType: 'psu', x: -400, y: -250 });
      put({ type: 'add', objectType: 'lcr', x: -150, y: -250 });
      setPanel('PSU1', 'power', true);
      setPanel('PSU1', 'output', true);
      resistor('e1', 1000);
      lead('PSU1.POS', 'a1');
      lead('PSU1.NEG', 'a5');
      lead('LCR1.HI', 'b1');
      lead('LCR1.LO', 'b5');
    });
    select('LCR1');
    expect(screen.getByText(/Err: the circuit has a source of its own/)).toBeInTheDocument();
    expect(state().solution!.findings.map((f) => f.code)).toContain('LCR_ENERGISED');
  });

  it('the logic analyzer in state mode lists the states it sees, without repeating one, and clears them', () => {
    renderLab();
    act(() => {
      put({ type: 'add', objectType: 'psu', x: -400, y: -250 });
      put({ type: 'add', objectType: 'la', x: -150, y: -250 });
      setPanel('PSU1', 'power', true);
      setPanel('PSU1', 'output', true);
      setPanel('PSU1', 'voltage', 5);
      setPanel('LA1', 'mode', 'state');
      lead('PSU1.POS', 'a1');
      lead('PSU1.NEG', 'a9');
      lead('LA1.CH0', 'b1');
      lead('LA1.CH1', 'b9');
      lead('LA1.GND', 'c9');
    });
    select('LA1');
    expect(screen.getByText('Inputs 7 to 0: ------LH')).toBeInTheDocument();
    const list = screen.getByTestId('analyzer-history');
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    act(() => setPanel('PSU1', 'voltage', 0.5));
    expect(within(screen.getByTestId('analyzer-history')).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Clear the states' }));
    expect(screen.getByText('No state yet.')).toBeInTheDocument();
  });

  it('the logic analyzer in timing mode draws a lane for each input that is connected', () => {
    renderLab();
    act(() => {
      put({ type: 'add', objectType: 'fgen', x: 350, y: -250 });
      put({ type: 'add', objectType: 'la', x: -150, y: -250 });
      setPanel('FG1', 'shape', 'square');
      setPanel('FG1', 'amplitude', 2.5);
      setPanel('FG1', 'offset', 2.5);
      setPanel('FG1', 'output', true);
      setPanel('LA1', 'trigChannel', '0');
      lead('FG1.OUT', 'a1');
      lead('LA1.CH0', 'b1');
      lead('LA1.GND', 'a9');
    });
    select('LA1');
    const screenEl = screen.getByTestId('analyzer-screen');
    expect(screenEl.querySelectorAll('[data-lane]')).toHaveLength(1);
    expect(screen.getByText(/Triggered\./)).toBeInTheDocument();
    expect(screen.getByText(/1 kHz, period 1 ms, high 50\.0 %/)).toBeInTheDocument();
    const display = state().solution!.displays[
      doc().instruments.find((i) => i.ref === 'LA1')!.id
    ] as AnalyzerDisplay;
    expect(display.channels[0]!.frequency).toBeCloseTo(1000, 3);
  });

  it('the scope keeps the earlier screens faint when persistence is on, and shows the peak', () => {
    renderLab();
    act(() => {
      put({ type: 'add', objectType: 'fgen', x: 350, y: -250 });
      put({ type: 'add', objectType: 'scope', x: 100, y: -250 });
      setPanel('FG1', 'output', true);
      setPanel('FG1', 'amplitude', 1);
      setPanel('FG1', 'offset', 0.5);
      setPanel('OSC1', 'timeDiv', 5e-4);
      setPanel('OSC1', 'persistence', 'short');
      lead('FG1.OUT', 'a1');
      lead('OSC1.CH1', 'b1');
      lead('OSC1.CH1G', 'a2');
    });
    const scopeId = doc().instruments.find((i) => i.ref === 'OSC1')!.id;
    const ghosts = () => (state().solution!.displays[scopeId] as ScopeDisplay).ghosts ?? [];
    act(() => setPanel('FG1', 'amplitude', 2));
    expect(ghosts().length).toBeGreaterThan(0);
    select('OSC1');
    expect(screen.getByLabelText('Persistence')).toHaveValue('short');
    expect(screen.getAllByText('Peak').length).toBeGreaterThan(0);
    act(() => setPanel('OSC1', 'persistence', 'off'));
    act(() => setPanel('FG1', 'amplitude', 3));
    expect(ghosts()).toHaveLength(0);
  });

  it('the generator has an output impedance, which the readout says', () => {
    renderLab();
    act(() => put({ type: 'add', objectType: 'fgen', x: 350, y: -250 }));
    select('FG1');
    expect(screen.getByText('Output impedance 50 Ω.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Output impedance'), { target: { value: '600' } });
    expect(doc().instruments[0]!.panel['outputImpedance']).toBe('600');
    expect(screen.getByText('Output impedance 600 Ω.')).toBeInTheDocument();
  });

  it('draw their fronts from what the solver gave them: a pointer, a value, the lanes of a diagram', () => {
    renderLab();
    act(() => analogDivider());
    const id = doc().instruments.find((i) => i.ref === 'AV1')!.id;
    const analog = state().solution!.displays[id] as AnalogDisplay;
    const face = render(
      <svg>
        <InstrumentArt type="avm" display={analog} />
      </svg>,
    );
    expect(face.container.querySelector('[data-pointer]')?.getAttribute('data-pointer')).toBe(
      analog.pointer.toFixed(4),
    );
    expect(face.container.querySelector('[data-jack="+"]')).not.toBeNull();
    const lcr: LcrDisplay = {
      kind: 'lcr',
      state: 'ok',
      function: 'L',
      auto: true,
      circuit: 'series',
      frequency: 1000,
      value: 0.01,
      unit: 'H',
      text: '10.00 mH',
      impedance: 62.83,
      phase: 90,
      rangeOhms: 100,
      accuracyPercent: 0.5,
      inBand: true,
      accuracyApplied: false,
      unverified: false,
    };
    const meter = render(
      <svg>
        <InstrumentArt type="lcr" display={lcr} />
      </svg>,
    );
    expect(meter.container.textContent).toContain('10.00 mH');
    const empty = render(
      <svg>
        <InstrumentArt type="lcr" />
      </svg>,
    );
    expect(empty.container.textContent).toContain('----');
  });
});

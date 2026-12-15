import { CATALOGUE, holeWorld, parseSeatLabel } from '@eee/lab-core';
import type { BenchDocument } from '@eee/lab-core';
import type { LabSessionDetail, User } from '@eee/schemas';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/App';
import { en } from '../../i18n/en';
import { api } from '../../services/apiClient';
import { useAuthStore } from '../../stores/authStore';
import { PartArt } from './bench/art/PartArt';
import { DRAG_TYPE } from './bench/BenchCanvas';
import { CATEGORY_NAME, OBJECT_NAME, PARAM_NAME } from './names';
import { newBench, useBenchStore } from './state/benchStore';

/**
 * The bench as a page. jsdom has no layout, so the canvas sits at (0, 0) and the view is set to { x: 0, y: 0, zoom: 1 }:
 * a pointer at client (x, y) is at table point (x, y) millimetres.
 */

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
  useAuthStore.setState({ status: 'signedOut', user: null });
  state().load(newBench('Untitled bench'), null);
  state().markStarted();
  state().setView({ x: 0, y: 0, zoom: 1 });
  state().clearLog();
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
    fireEvent.click(screen.getByRole('button', { name: /show the whole table/ }));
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

  it('says that a part has no behaviour yet, and that an instrument shows no readings', () => {
    renderLab();
    act(() => state().send({ type: 'drop', objectType: 'resistor', world: { x: 0, y: -200 } }));
    expect(screen.getByText(/no electrical behaviour yet/)).toBeInTheDocument();
    act(() => state().send({ type: 'drop', objectType: 'dmm', world: { x: -300, y: 0 } }));
    expect(screen.getByText(/shows no readings yet/)).toBeInTheDocument();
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
    fireEvent.change(screen.getByLabelText('From hole'), { target: { value: 'a14' } });
    fireEvent.change(screen.getByLabelText('To hole'), { target: { value: 'T+5' } });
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
    fireEvent.change(screen.getByLabelText('From hole'), { target: { value: 'a10' } });
    fireEvent.change(screen.getByLabelText('To hole'), { target: { value: 'nowhere' } });
    add();
    expect(screen.getByText('One of those is not a hole name.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('To hole'), { target: { value: 'a10' } });
    add();
    expect(screen.getByText('A wire needs two different holes.')).toBeInTheDocument();
    // e10 has the lead of the resistor in it.
    fireEvent.change(screen.getByLabelText('To hole'), { target: { value: 'e10' } });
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
    fireEvent.change(screen.getByLabelText('From hole'), { target: { value: 'a10' } });
    fireEvent.change(screen.getByLabelText('To hole'), { target: { value: 'a14' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add wire' }));
    const finding = screen.getByText(/has leads \(A, B\) in the same strip/);
    expect(finding).toBeInTheDocument();
    fireEvent.click(within(finding.closest('li')!).getByRole('button', { name: 'Select' }));
    expect(state().ui.selection).toEqual([{ kind: 'part', id: doc().parts[0]!.id }]);
  });

  it('shows the properties of a wire, recolours it, and removes it', () => {
    renderLab();
    fireEvent.click(screen.getByRole('tab', { name: 'Connections' }));
    fireEvent.change(screen.getByLabelText('From hole'), { target: { value: 'a10' } });
    fireEvent.change(screen.getByLabelText('To hole'), { target: { value: 'a20' } });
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

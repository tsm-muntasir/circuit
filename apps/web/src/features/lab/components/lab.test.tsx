import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { compile, createRcStepDocument, solveTransient } from '@eee/circuit-engine';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../../app/App';
import { api } from '../../../services/apiClient';
import { useAuthStore } from '../../../stores/authStore';
import { useCloudProjectStore } from '../../projects/store/cloudProjectStore';
import { useDesignerStore } from '../../designer/store/designerStore';
import { useLabStore } from '../store/labStore';

function renderLab() {
  return render(
    <MemoryRouter initialEntries={['/simulation']}>
      <App />
    </MemoryRouter>,
  );
}

/** matchMedia that says the user has not asked for reduced motion. */
function allowMotion(): void {
  window.matchMedia = vi.fn().mockReturnValue({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }) as unknown as typeof window.matchMedia;
}

const runButton = () => screen.getByRole('button', { name: /^(Run|Resume)$/ });

async function solveRc(): Promise<void> {
  renderLab();
  fireEvent.click(await screen.findByRole('button', { name: 'Suggest from circuit' }));
  await waitFor(() => expect(runButton()).toBeEnabled());
  fireEvent.click(runButton());
  await screen.findByRole('heading', { name: 'Transient run' });
}

beforeEach(() => {
  useLabStore.getState().reset();
  useLabStore.setState({ stop: '', step: '', note: null, speed: 1, loop: false, animate: true });
  localStorage.clear();
  useDesignerStore.getState().openSample('rc-step');
});

afterEach(() => {
  vi.restoreAllMocks();
  // Stop the playback clock between tests.
  act(() => useLabStore.getState().reset());
  delete (window as { matchMedia?: unknown }).matchMedia;
});

describe('Simulation Lab', () => {
  it('offers an example when the Designer has no circuit, and opens it', async () => {
    useDesignerStore.getState().newCircuit();
    renderLab();
    expect(
      await screen.findByRole('heading', { name: 'There is no circuit to simulate yet' }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Open an example circuit'), {
      target: { value: 'rc-step' },
    });
    expect(await screen.findByLabelText('Stop time')).toBeInTheDocument();
  });

  it('refuses to run without a time scale and says what to enter', async () => {
    renderLab();
    await waitFor(() => expect(runButton()).toBeEnabled());
    fireEvent.click(runButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(/stop time/i);
  });

  it('solves the RC step and shows a verified run with every part in a table', async () => {
    await solveRc();
    expect(screen.getAllByText('Verified').length).toBeGreaterThan(0);
    const table = screen.getByRole('table', { name: /Voltage, current and power of each part/ });
    for (const part of ['C1', 'R1', 'V1']) {
      expect(within(table).getByRole('rowheader', { name: part })).toBeInTheDocument();
    }
    expect(screen.getByText(/Stored in capacitors and inductors/)).toBeInTheDocument();
    expect(screen.getByText(/Estimated error/)).toBeInTheDocument();
  });

  it('shows the state at the time chosen on the slider, from the stored result', async () => {
    await solveRc();
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    const slider = screen.getByLabelText(/^Time:/);
    const stop = Number(slider.getAttribute('max'));
    fireEvent.change(slider, { target: { value: String(stop) } });
    const table = screen.getByRole('table', { name: /Voltage, current and power/ });
    const row = within(table).getByRole('rowheader', { name: 'C1' }).closest('tr')!;
    // After five time constants the capacitor is at 5 V (1 - e^-5) = 4.966 V.
    expect(within(row).getByText(/^4\.9\d* V$/)).toBeInTheDocument();
    fireEvent.change(slider, { target: { value: '0' } });
    expect(within(row).getByText(/^0 V$|^0\.0*\d* V$|µV|nV|mV/)).toBeInTheDocument();
  });

  it('pauses, resumes where it stopped, and stops back at the start', async () => {
    await solveRc();
    act(() => useLabStore.getState().advance(2));
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    const paused = useLabStore.getState().time;
    expect(paused).toBeGreaterThan(0);
    expect(useLabStore.getState().playing).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(useLabStore.getState().playing).toBe(true);
    expect(useLabStore.getState().time).toBe(paused);
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(useLabStore.getState().time).toBe(0);
    expect(useLabStore.getState().playing).toBe(false);
  });

  it('draws static arrows when the system asks for reduced motion, and says why animation is off', async () => {
    await solveRc();
    expect(document.querySelectorAll('.flow__arrow').length).toBeGreaterThan(0);
    expect(document.querySelectorAll('.flow__marks')).toHaveLength(0);
    const animate = screen.getByLabelText(/Animate current flow/);
    expect(animate).toBeDisabled();
    expect(animate.closest('.form-check')).toHaveTextContent(/reduced motion/);
  });

  it('animates the flow along the wires when motion is allowed, and can turn it off', async () => {
    allowMotion();
    await solveRc();
    expect(document.querySelectorAll('.flow__marks').length).toBeGreaterThan(0);
    const first = document.querySelector('.flow__marks')!.getAttribute('stroke-dashoffset');
    act(() => useLabStore.getState().advance(1));
    await waitFor(() =>
      expect(document.querySelector('.flow__marks')!.getAttribute('stroke-dashoffset')).not.toBe(
        first,
      ),
    );
    fireEvent.click(screen.getByLabelText(/Animate current flow/));
    expect(document.querySelectorAll('.flow__marks')).toHaveLength(0);
    expect(document.querySelectorAll('.flow__arrow').length).toBeGreaterThan(0);
  });

  it('labels the schematic with node voltages, currents and powers', async () => {
    await solveRc();
    const labels = document.querySelector('.schematic__annotations');
    expect(labels).not.toBeNull();
    expect(labels!.querySelectorAll('.annotation--voltage').length).toBeGreaterThan(0);
    expect(labels!.querySelectorAll('.annotation--current').length).toBeGreaterThan(0);
    expect(labels!.querySelectorAll('.annotation--power').length).toBeGreaterThan(0);
  });

  it('chooses curves to plot from the table and from the list, and plots each unit once', async () => {
    await solveRc();
    expect(screen.getByText('Voltage against time')).toBeInTheDocument();
    expect(screen.queryByText('Current against time')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Plot R1'));
    expect(await screen.findByText('Current against time')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Choose curves to plot'));
    fireEvent.click(screen.getByLabelText('P(R1)'));
    expect(await screen.findByText('Power against time')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Plot R1'));
    expect(screen.queryByText('Current against time')).not.toBeInTheDocument();
  });

  it('says the run is out of date when the circuit changes, and discards it on request', async () => {
    await solveRc();
    act(() => useDesignerStore.getState().openSample('divider'));
    expect(await screen.findByText(/The circuit in the Designer has changed/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Discard this run' }));
    expect(useLabStore.getState().result).toBeNull();
    expect(screen.queryByText(/has changed since this run/)).not.toBeInTheDocument();
  });

  it('keeps the run when the speed, repeat and animation settings change', async () => {
    await solveRc();
    fireEvent.change(screen.getByLabelText('Speed'), { target: { value: '2' } });
    fireEvent.click(screen.getByLabelText('Repeat'));
    expect(useLabStore.getState().speed).toBe(2);
    expect(useLabStore.getState().loop).toBe(true);
    expect(useLabStore.getState().result).not.toBeNull();
  });
});

describe('Simulation Lab: saved runs', () => {
  const signedIn = {
    id: 'u1',
    email: 'a@b.co',
    displayName: 'A',
    role: 'student' as const,
    institution: null,
    theme: 'system' as const,
    symbolStandard: 'ANSI' as const,
    emailVerified: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  function savedRun(kind = 'transient') {
    const { doc } = createRcStepDocument();
    const result = solveTransient(compile(doc).circuit!, {
      stopTime: 5e-3,
      timeStep: 2e-5,
      initial: 'zero',
    });
    return {
      doc,
      run: {
        id: 'r1',
        projectId: 'p1',
        versionId: 'v1',
        kind,
        status: 'completed' as const,
        verified: true,
        engineVersion: '0.0.1',
        durationMs: 5,
        createdAt: '2026-03-01T10:00:00.000Z',
        config: { options: { stopTime: 5e-3, timeStep: 2e-5, initial: 'zero' } },
        result,
        diagnostics: [],
      },
    };
  }

  beforeEach(() => {
    useAuthStore.setState({ status: 'signedIn', user: signedIn });
    useCloudProjectStore.setState({ project: null });
  });
  afterEach(() => {
    useAuthStore.setState({ status: 'signedOut', user: null });
    useCloudProjectStore.setState({ project: null });
  });

  it('opens a saved run from the address, drawn from the saved version and paused at the start', async () => {
    const { doc, run } = savedRun();
    vi.spyOn(api, 'getRun').mockResolvedValue(run as never);
    const version = vi.spyOn(api, 'getVersion').mockResolvedValue({ document: doc } as never);
    render(
      <MemoryRouter initialEntries={['/simulation?run=r1']}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { name: 'Transient run' })).toBeInTheDocument();
    expect(version).toHaveBeenCalledWith('p1', 'v1');
    expect(useLabStore.getState().playing).toBe(false);
    expect(useLabStore.getState().time).toBe(0);
    expect(screen.getAllByText('Verified').length).toBeGreaterThan(0);
    expect(await screen.findByText('Opened a saved run.')).toBeInTheDocument();
  });

  it('says so when the run cannot be played in the Lab', async () => {
    const { run } = savedRun('dc');
    vi.spyOn(api, 'getRun').mockResolvedValue(run as never);
    render(
      <MemoryRouter initialEntries={['/simulation?run=r1']}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByText('The saved run could not be opened.')).toBeInTheDocument();
    expect(useLabStore.getState().result).toBeNull();
  });

  it('offers to save the run once a project is open, with the settings that were solved', async () => {
    vi.spyOn(api, 'listRuns').mockResolvedValue([]);
    const save = vi.spyOn(api, 'saveRun').mockResolvedValue({ ...savedRun().run } as never);
    useCloudProjectStore.setState({ project: { id: 'p1', name: 'RC' } as never });
    await solveRc();
    fireEvent.click(await screen.findByRole('button', { name: 'Save this run' }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    const [projectId, body] = save.mock.calls[0]!;
    expect(projectId).toBe('p1');
    expect(body).toMatchObject({ kind: 'transient', options: { initial: 'zero' } });
    expect((body.options as { stopTime: number }).stopTime).toBeGreaterThan(0);
  });

  it('asks to open a project when none is open, and offers nothing to save', async () => {
    vi.spyOn(api, 'listRuns').mockResolvedValue([]);
    await solveRc();
    expect(
      await screen.findByText('Open a project from My Projects to save runs.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save this run' })).not.toBeInTheDocument();
  });
});

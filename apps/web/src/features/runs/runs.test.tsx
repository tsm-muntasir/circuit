import type { RunComparison, RunSummary } from '@eee/schemas';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api } from '../../services/apiClient';
import { useAuthStore } from '../../stores/authStore';
import { SavedRunsPanel } from './SavedRunsPanel';
import { runRequestFor } from './runRequest';

const run = (id: string, over: Partial<RunSummary> = {}): RunSummary => ({
  id,
  projectId: 'p1',
  versionId: 'v1',
  kind: 'transient',
  status: 'completed',
  verified: true,
  engineVersion: '0.0.1',
  durationMs: 12,
  createdAt: '2026-03-01T10:00:00.000Z',
  config: { options: { stopTime: 0.005 } },
  ...over,
});

const comparison = (over: Partial<RunComparison> = {}): RunComparison => ({
  runId: 'r1',
  engineVersionThen: '0.0.1',
  engineVersionNow: '0.0.1',
  sameEngineVersion: true,
  identical: true,
  maxRelativeDifference: 0,
  verifiedThen: true,
  verifiedNow: true,
  mismatches: [],
  ...over,
});

beforeEach(() => {
  useAuthStore.setState({
    status: 'signedIn',
    user: {
      id: 'u1',
      email: 'a@b.co',
      displayName: 'A',
      role: 'student',
      institution: null,
      theme: 'system',
      symbolStandard: 'ANSI',
      emailVerified: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('what can be saved as a run', () => {
  it('maps each analysis to a request the server understands', () => {
    expect(runRequestFor({ kind: 'dc' })).toEqual({ kind: 'dc', options: {} });
    expect(
      runRequestFor({
        kind: 'transient',
        options: { stopTime: 1, timeStep: 0.1, initial: 'zero' },
      }),
    ).toEqual({
      kind: 'transient',
      options: { stopTime: 1, timeStep: 0.1, initial: 'zero' },
    });
    expect(runRequestFor({ kind: 'ac', options: { frequencyHz: 50 } as never })).toEqual({
      kind: 'ac',
      options: { frequencyHz: 50 },
    });
    expect(runRequestFor({ kind: 'ac-sweep', options: { startHz: 1 } as never })?.kind).toBe(
      'ac-sweep',
    );
  });

  it('splits a theorem or a method into its name and its options', () => {
    expect(
      runRequestFor({
        kind: 'theorem',
        request: { theorem: 'thevenin', positive: 'n2', negative: '0' } as never,
      }),
    ).toEqual({ kind: 'theorem', name: 'thevenin', options: { positive: 'n2', negative: '0' } });
    expect(runRequestFor({ kind: 'method', request: { method: 'nodal' } as never })).toEqual({
      kind: 'method',
      name: 'nodal',
      options: {},
    });
  });

  it('leaves the closed-form fundamentals out, since they have no circuit', () => {
    expect(runRequestFor({ kind: 'fundamental', request: { topic: 'ohm' } as never })).toBeNull();
  });
});

describe('saved runs panel', () => {
  it('asks a signed-out visitor to sign in, and a signed-in one with no project to open one', () => {
    useAuthStore.setState({ status: 'signedOut', user: null });
    const { rerender } = render(<SavedRunsPanel projectId={null} pending={null} />);
    expect(screen.getByText('Sign in to save runs.')).toBeInTheDocument();
    useAuthStore.setState({ status: 'signedIn', user: useAuthStore.getState().user });
    rerender(<SavedRunsPanel projectId={null} pending={null} />);
    expect(screen.queryByText('Sign in to save runs.')).not.toBeInTheDocument();
  });

  it('lists a project’s runs with their verdict, engine and a button to open a transient one', async () => {
    vi.spyOn(api, 'listRuns').mockResolvedValue([
      run('r1'),
      run('r2', { kind: 'dc', verified: false, config: { options: {} } }),
      run('r3', {
        kind: 'theorem',
        status: 'failed',
        verified: null,
        config: { name: 'thevenin', options: {} },
      }),
    ]);
    const onOpen = vi.fn();
    render(<SavedRunsPanel projectId="p1" pending={null} onOpen={onOpen} />);
    expect(await screen.findByText('Transient response')).toBeInTheDocument();
    expect(screen.getByText('DC operating point')).toBeInTheDocument();
    expect(screen.getByText('Theorem (thevenin)')).toBeInTheDocument();
    expect(screen.getByText('Verified')).toBeInTheDocument();
    expect(screen.getByText('Not verified')).toBeInTheDocument();
    expect(screen.getByText('Failed')).toBeInTheDocument();
    // Only the completed transient run can be played.
    const open = screen.getAllByRole('button', { name: 'Open in the Lab' });
    expect(open).toHaveLength(1);
    fireEvent.click(open[0]!);
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }));
  });

  it('says when a project has no runs, and when they cannot be loaded', async () => {
    vi.spyOn(api, 'listRuns').mockResolvedValueOnce([]);
    const { unmount } = render(<SavedRunsPanel projectId="p1" pending={null} />);
    expect(await screen.findByText('No saved runs yet.')).toBeInTheDocument();
    unmount();
    vi.spyOn(api, 'listRuns').mockRejectedValueOnce(new Error('offline'));
    render(<SavedRunsPanel projectId="p2" pending={null} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
  });

  it('saves what is on screen, then reloads the list', async () => {
    const list = vi.spyOn(api, 'listRuns').mockResolvedValue([]);
    const save = vi
      .spyOn(api, 'saveRun')
      .mockResolvedValue({ ...run('r9'), result: {}, diagnostics: [] });
    render(
      <SavedRunsPanel
        projectId="p1"
        pending={{ kind: 'transient', options: { stopTime: 0.005 } }}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Save this run' }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith('p1', { kind: 'transient', options: { stopTime: 0.005 } }),
    );
    expect(await screen.findByText('Run saved.')).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('shows no save button when there is nothing to save', async () => {
    vi.spyOn(api, 'listRuns').mockResolvedValue([]);
    render(<SavedRunsPanel projectId="p1" pending={null} />);
    await screen.findByText('No saved runs yet.');
    expect(screen.queryByRole('button', { name: 'Save this run' })).not.toBeInTheDocument();
  });

  it('shows the server’s reason when a run cannot be saved', async () => {
    vi.spyOn(api, 'listRuns').mockResolvedValue([]);
    vi.spyOn(api, 'saveRun').mockRejectedValue(
      new ApiError(409, {
        type: 'x',
        title: 'Conflict',
        status: 409,
        code: 'RUN_LIMIT',
        detail: 'A project can keep at most 50 saved runs.',
      }),
    );
    render(<SavedRunsPanel projectId="p1" pending={{ kind: 'dc', options: {} }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Save this run' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('at most 50');
  });

  it('solves a run again and says the answer is the same, with the engine', async () => {
    vi.spyOn(api, 'listRuns').mockResolvedValue([run('r1')]);
    const compare = vi.spyOn(api, 'compareRun').mockResolvedValue(comparison());
    render(<SavedRunsPanel projectId="p1" pending={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Solve again' }));
    const status = await screen.findByText(/The same answer/);
    expect(status.closest('[role="status"]')).toHaveTextContent('Same engine version.');
    expect(compare).toHaveBeenCalledWith('r1');
  });

  it('says how the answer differs, with where, and names a different engine', async () => {
    vi.spyOn(api, 'listRuns').mockResolvedValue([run('r1')]);
    vi.spyOn(api, 'compareRun').mockResolvedValue(
      comparison({
        identical: false,
        sameEngineVersion: false,
        engineVersionThen: '0.0.0',
        maxRelativeDifference: 0.001,
        mismatches: [{ path: 'nodeVoltages.n2', then: 6.667, now: 6.673 }],
      }),
    );
    render(<SavedRunsPanel projectId="p1" pending={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Solve again' }));
    expect(await screen.findByText(/The answer is different/)).toHaveTextContent('1E-3');
    expect(
      screen.getByText(/Solved before with engine 0\.0\.0, now with 0\.0\.1/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Differs at nodeVoltages\.n2: was 6\.667, is now 6\.673/),
    ).toBeInTheDocument();
  });

  it('deletes a run only after asking', async () => {
    vi.spyOn(api, 'listRuns').mockResolvedValue([run('r1')]);
    const remove = vi.spyOn(api, 'deleteRun').mockResolvedValue(undefined);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<SavedRunsPanel projectId="p1" pending={null} />);
    const item = (await screen.findByText('Transient response')).closest('li')!;
    fireEvent.click(within(item).getByRole('button', { name: 'Delete' }));
    expect(remove).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(within(item).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith('r1'));
    await waitFor(() => expect(screen.queryByText('Transient response')).not.toBeInTheDocument());
  });
});

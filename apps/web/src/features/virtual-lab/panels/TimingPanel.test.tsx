import { applySteps, findExperiment, startBench } from '@eee/lab-experiments';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { newBench, useBenchStore } from '../state/benchStore';
import { TimingPanel } from './TimingPanel';

/** The timing diagram as a panel: the bench of an experiment run in time, its signals and cursors, and its violations. */

const NOW = '2026-12-16T00:00:00.000Z';
const state = () => useBenchStore.getState();

beforeEach(() => {
  window.localStorage.clear();
  act(() => state().load(newBench('Untitled bench'), null));
});

describe('the timing diagram panel', () => {
  it('says that there is nothing to show on a bench without logic', async () => {
    render(<TimingPanel />);
    expect(
      await screen.findByText('There is no logic IC on the bench to show in time.'),
    ).toBeInTheDocument();
  });

  it('shows the clock and the outputs of the flip-flop of the experiment, with no violation', async () => {
    const e = findExperiment('flip-flop')!;
    act(() => state().load(applySteps(e, startBench(e, 't', NOW), e.solution), null));
    render(<TimingPanel />);
    expect(await screen.findByText(/^Showing /, {}, { timeout: 15000 })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'CK1' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'U1 1Q' })).toBeInTheDocument();
    expect(
      screen.getByText('No set-up, hold or pulse-width violation in this run.'),
    ).toBeInTheDocument();
  }, 30000);

  it('measures the time between two cursors, and the frequency of a signal with that period', async () => {
    const e = findExperiment('flip-flop')!;
    act(() => state().load(applySteps(e, startBench(e, 't', NOW), e.solution), null));
    render(<TimingPanel />);
    await screen.findByText(/^Showing /, {}, { timeout: 15000 });
    fireEvent.change(screen.getByLabelText('Cursor A (ns)'), { target: { value: '500' } });
    fireEvent.change(screen.getByLabelText('Cursor B (ns)'), { target: { value: '1500' } });
    expect(screen.getByText(/^Between the cursors: 1 µs\./)).toBeInTheDocument();
    expect(screen.getByText(/frequency 1 MHz/)).toBeInTheDocument();
  }, 30000);
});

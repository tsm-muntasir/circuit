import { applySteps, findExperiment, startBench } from '@eee/lab-experiments';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { newBench, useBenchStore } from '../state/benchStore';
import { ResponsePanel } from './ResponsePanel';

/** The frequency response of the bench as a panel: the probes to choose, the curve, and what is measured on it. */

const NOW = '2026-12-16T00:00:00.000Z';
const state = () => useBenchStore.getState();

beforeEach(() => {
  window.localStorage.clear();
  act(() => state().load(newBench('Untitled bench'), null));
});

describe('the frequency response panel', () => {
  it('says that there is nothing to sweep on an empty bench', async () => {
    render(<ResponsePanel />);
    expect(await screen.findByText(/Choose the input and the output/)).toBeInTheDocument();
  });

  it('sweeps the RC filter of the experiment: the passband gain is 1 and the upper cutoff is near 1.6 kHz', async () => {
    const rc = findExperiment('rc-circuit')!;
    act(() => state().load(applySteps(rc, startBench(rc, 't', NOW), rc.solution), null));
    render(<ResponsePanel />);
    fireEvent.change(screen.getByLabelText('Output'), { target: { value: 'C1:across' } });
    const cutoff = await screen.findByText('Upper −3 dB frequency', {}, { timeout: 15000 });
    const row = cutoff.closest('tr')!;
    // 1 / (2 pi R C) is 1.59 kHz, and 1.52 kHz with the 50 ohm of the generator in the resistance.
    expect(row.textContent).toMatch(/1\.[56]\d* kHz/);
    const reference = screen.getByText('Gain in the passband').closest('tr')!;
    expect(reference.textContent).toMatch(/^Gain in the passband(0\.9|1\.0)/);
    // The curve is drawn: a figure with the gain and the phase.
    expect(screen.getAllByRole('img', { name: /frequency/ }).length).toBeGreaterThan(0);
  }, 30000);

  it('does not offer the generator as its own output, and a range that is backwards is refused', async () => {
    const rc = findExperiment('rc-circuit')!;
    act(() => state().load(applySteps(rc, startBench(rc, 't', NOW), rc.solution), null));
    render(<ResponsePanel />);
    const output = screen.getByLabelText('Output') as HTMLSelectElement;
    expect([...output.options].some((o) => /generator/i.test(o.textContent ?? ''))).toBe(false);
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '10000' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '1000' } });
    expect(
      await screen.findByText('The sweep has to start below where it stops.'),
    ).toBeInTheDocument();
  });
});

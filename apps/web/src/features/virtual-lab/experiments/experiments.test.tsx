import {
  EXPERIMENTS,
  applyStep,
  applySteps,
  findExperiment,
  startBench,
} from '@eee/lab-experiments';
import type { Experiment } from '@eee/lab-experiments';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../../app/App';
import { useAuthStore } from '../../../stores/authStore';
import { newBench, useBenchStore } from '../state/benchStore';
import { startExperiment, useExperimentStore } from '../state/experimentStore';
import { DiagramSvg } from './DiagramSvg';

/** The experiments as pages and as a panel beside the bench. The readings come from the bench, as in the lab. */

const NOW = '2026-12-16T00:00:00.000Z';
const state = () => useBenchStore.getState();
const doc = () => state().history.present;
const ohms = findExperiment('ohms-law')!;

function show(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

/** The bench of an experiment, with the first `count` steps of its solution done. */
function progressTo(experiment: Experiment, count: number): void {
  let next = startBench(experiment, 'test', NOW);
  for (const step of experiment.solution.slice(0, count)) next = applyStep(experiment, next, step);
  act(() => state().load(next, null));
}

beforeEach(() => {
  window.localStorage.clear();
  useAuthStore.setState({ status: 'signedOut', user: null });
  act(() => state().load(newBench('Untitled bench'), null));
  state().markStarted();
});
afterEach(() => vi.restoreAllMocks());

describe('the list of experiments', () => {
  it('shows each one in its group, with its level and time, as a link to its page', () => {
    show('/virtual-lab/experiments');
    expect(screen.getByRole('heading', { level: 1, name: 'Experiments' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Basic circuits' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Circuit theorems' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Digital' })).toBeInTheDocument();
    for (const e of EXPERIMENTS)
      expect(screen.getByRole('link', { name: e.title })).toHaveAttribute(
        'href',
        `/virtual-lab/experiments/${e.slug}`,
      );
    expect(screen.getAllByText(/minutes/)).toHaveLength(EXPERIMENTS.length);
    expect(screen.getByRole('link', { name: 'Open the bench' })).toHaveAttribute(
      'href',
      '/virtual-lab',
    );
  });
});

describe('the page of an experiment', () => {
  it('shows what it is for, what it needs, the theory, the circuit, the procedure and the questions', () => {
    show('/virtual-lab/experiments/ohms-law');
    expect(screen.getByRole('heading', { level: 1, name: "Ohm's law" })).toBeInTheDocument();
    for (const name of [
      'Objective',
      'What you need',
      'Theory',
      'The circuit',
      'Procedure',
      'Readings to take',
      'Questions',
    ])
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: "Circuit diagram of Ohm's law" })).toBeInTheDocument();
    expect(screen.getByText(ohms.steps[0]!.text)).toBeInTheDocument();
    expect(screen.getByText(ohms.tasks[0]!.label)).toBeInTheDocument();
    expect(document.querySelector('.katex')).not.toBeNull();
  });

  it('says so for an experiment that is not there', () => {
    show('/virtual-lab/experiments/nope');
    expect(
      screen.getByRole('heading', { name: 'There is no such experiment.' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See all experiments' })).toBeInTheDocument();
  });

  it('starts the experiment: the bench has its instruments and its parts, and the steps are beside it', () => {
    show('/virtual-lab/experiments/ohms-law');
    fireEvent.click(screen.getByRole('button', { name: 'Start the experiment' }));
    expect(doc().experiment?.slug).toBe('ohms-law');
    expect(doc().instruments.map((i) => i.ref)).toEqual(['PSU1', 'DMM1', 'DMM2']);
    expect(doc().parts.map((p) => p.ref)).toEqual(['R1']);
    expect(screen.getByRole('heading', { level: 1, name: /Virtual Lab/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Experiment', selected: true })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Observations' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Report' })).toBeInTheDocument();
    expect(screen.getByText(ohms.steps[0]!.text)).toBeInTheDocument();
  });

  it('asks before it replaces a bench that has work on it, and keeps the bench when the answer is no', () => {
    act(() => {
      state().edit({ type: 'add', objectType: 'resistor', x: 0, y: -200 });
    });
    const confirm = vi
      .spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    show('/virtual-lab/experiments/ohms-law');
    fireEvent.click(screen.getByRole('button', { name: 'Start the experiment' }));
    expect(doc().experiment).toBeUndefined();
    expect(doc().parts).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Start the experiment' }));
    expect(doc().experiment?.slug).toBe('ohms-law');
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('offers to continue an experiment that is under way, or to start it again', () => {
    act(() => void startExperiment('ohms-law'));
    show('/virtual-lab/experiments/ohms-law');
    expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start again' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('tab', { name: 'Experiment' })).toBeInTheDocument();
  });
});

describe('the experiment beside the bench', () => {
  it('ticks the steps that are done, as the bench is built, and says which is next', () => {
    progressTo(ohms, 0);
    show('/virtual-lab');
    const items = screen.getAllByRole('listitem').filter((li) => li.closest('.vlab-steps'));
    expect(items).toHaveLength(ohms.steps.length);
    expect(items[0]).toHaveAttribute('aria-current', 'step');
    expect(within(items[0]!).getByText('To do:')).toBeInTheDocument();
    act(() => progressTo(ohms, 1));
    const after = screen.getAllByRole('listitem').filter((li) => li.closest('.vlab-steps'));
    expect(within(after[0]!).getByText('Done:')).toBeInTheDocument();
    expect(after[1]).toHaveAttribute('aria-current', 'step');
  });

  it('gives the reason when a reading cannot be taken yet, and records it when it can, in the table', () => {
    progressTo(
      ohms,
      ohms.solution.findIndex((s) => s.do === 'record'),
    );
    show('/virtual-lab');
    const record = screen.getByRole('button', {
      name: 'Record: Voltage across R1 with the supply at 3 V',
    });
    expect(record).toBeEnabled();
    fireEvent.click(record);
    expect(doc().experiment?.records[0]).toMatchObject({
      task: 'v3',
      unit: 'V',
      instrument: 'DMM1',
    });
    expect(
      screen.getByRole('button', {
        name: 'Record again: Voltage across R1 with the supply at 3 V',
      }),
    ).toHaveTextContent('Record again');
    expect(
      within(screen.getByRole('log', { name: 'Bench log' })).getByText(/Recorded .* V from DMM1\./),
    ).toBeInTheDocument();
    // The reading for 6 V cannot be taken: the supply is at 3 V. The words say what to set.
    const six = screen.getByRole('button', {
      name: 'Record: Voltage across R1 with the supply at 6 V',
    });
    expect(six).toBeDisabled();
    expect(screen.getAllByText('Set the supply to 6 V.').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('tab', { name: 'Observations' }));
    const table = screen.getByRole('table', { name: 'Voltage, current and resistance' });
    expect(within(table).getByText(/^2\.9\d\d V$/)).toBeInTheDocument();
  });

  it('names a supply minus that goes nowhere, with what to do about it, and nothing before anything is joined', () => {
    progressTo(ohms, 0);
    show('/virtual-lab');
    expect(screen.getByText('The circuit joins up as the experiment says.')).toBeInTheDocument();
    // Everything but the lead from the supply minus: there is no ground, which is said instead of the connection it lacks.
    const upTo = ohms.solution.findIndex((s) => s.do === 'lead' && s.from === 'PSU1.NEG');
    progressTo(ohms, upTo);
    expect(
      screen.getByText(
        /The minus of PSU1 is not connected to anything, so the circuit has no return path/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/Connect the minus of the supply to the circuit/)).toBeInTheDocument();
  });

  it('names a lead that is missing between two parts, with what to do about it', () => {
    // Everything but the lead from the ammeter's common to R1.
    const upTo = ohms.solution.findIndex((s) => s.do === 'lead' && s.from === 'DMM2.COM');
    progressTo(ohms, upTo);
    show('/virtual-lab');
    expect(
      screen.getByText(
        /The circuit needs (PSU1\.POS joined to R1\.A|R1\.A joined to PSU1\.POS), and it is not\./,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/Add the lead or the wire that joins them\./)).toBeInTheDocument();
  });

  it('is finished by the whole solution: every reading is in the table, and the report has them', () => {
    act(() => state().load(applySteps(ohms, startBench(ohms, 't', NOW), ohms.solution), null));
    show('/virtual-lab');
    expect(screen.getByText('Every step is done and every reading is taken.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Observations' }));
    const table = screen.getByRole('table', { name: 'Voltage, current and resistance' });
    // R = V / I, from the readings that were displayed: 1 kΩ in each row, to the digits of the table.
    expect(within(table).getAllByText('1 kΩ')).toHaveLength(3);
  });

  it('leaves the experiment after asking, and keeps what is on the bench', () => {
    progressTo(ohms, 3);
    show('/virtual-lab');
    const confirm = vi
      .spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    fireEvent.click(screen.getByRole('button', { name: 'Leave the experiment' }));
    expect(doc().experiment).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Leave the experiment' }));
    expect(doc().experiment).toBeUndefined();
    expect(doc().parts).toHaveLength(1);
    expect(screen.queryByRole('tab', { name: 'Observations' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Library', selected: true })).toBeInTheDocument();
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('starts again from the beginning after asking', () => {
    act(() => state().load(applySteps(ohms, startBench(ohms, 't', NOW), ohms.solution), null));
    show('/virtual-lab');
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Start again' }));
    expect(doc().experiment?.records).toEqual([]);
    expect(doc().wires).toHaveLength(0);
  });
});

describe('the report', () => {
  function finish() {
    act(() => state().load(applySteps(ohms, startBench(ohms, 't', NOW), ohms.solution), null));
    show('/virtual-lab');
    fireEvent.click(screen.getByRole('tab', { name: 'Report' }));
  }
  const frame = () => screen.getByTitle('Preview of the report') as HTMLIFrameElement;

  it('is previewed as a page with the readings, the student and the diagram', () => {
    useAuthStore.setState({
      status: 'signedIn',
      user: { id: 'u', email: 'a@b.c', displayName: 'Ann Lee', role: 'student' } as never,
    });
    finish();
    const html = frame().getAttribute('srcdoc') ?? '';
    expect(html).toContain('Laboratory report: Ohm&#39;s law');
    expect(html).toContain('Student: Ann Lee');
    expect(html).toContain('<svg');
    expect(html).toMatch(/Voltage across R1 with the supply at 9 V/);
    expect(frame().getAttribute('sandbox')).toBe('allow-same-origin allow-modals');
  });

  it('takes the answers and the conclusion into the bench, and into the page', () => {
    finish();
    const answer = screen.getByLabelText(
      /What happened to the current when the voltage was doubled/,
    );
    fireEvent.change(answer, { target: { value: 'It doubled.' } });
    fireEvent.blur(answer);
    expect(doc().experiment?.answers['q1']).toBe('It doubled.');
    const conclusion = screen.getByLabelText('Conclusion');
    fireEvent.change(conclusion, { target: { value: 'V = IR holds.' } });
    fireEvent.blur(conclusion);
    expect(doc().experiment?.conclusion).toBe('V = IR holds.');
    expect(frame().getAttribute('srcdoc')).toContain('V = IR holds.');
    expect(frame().getAttribute('srcdoc')).toContain('It doubled.');
  });

  it('does not write what the student typed as markup', () => {
    finish();
    fireEvent.change(screen.getByLabelText('Your name, for the report'), {
      target: { value: '<img src=x onerror=alert(1)>' },
    });
    const html = frame().getAttribute('srcdoc') ?? '';
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('is saved as a file, and printed from the preview', () => {
    finish();
    const created: Blob[] = [];
    URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      created.push(blob as Blob);
      return 'blob:report';
    });
    URL.revokeObjectURL = vi.fn();
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Download the report' }));
    expect(click).toHaveBeenCalledTimes(1);
    expect(created[0]!.type).toBe('text/html;charset=utf-8');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:report');
    const print = vi.spyOn(frame().contentWindow!, 'print').mockImplementation(() => undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Print' }));
    expect(print).toHaveBeenCalledTimes(1);
  });
});

describe('assessment', () => {
  const finished = () =>
    act(() => state().load(applySteps(ohms, startBench(ohms, 't', NOW), ohms.solution), null));

  it('hides the ticks, the hints and the checks while it is in progress, and offers to hand in', () => {
    finished();
    show('/virtual-lab');
    expect(screen.getByText('Every step is done and every reading is taken.')).toBeInTheDocument();
    expect(screen.queryAllByText('Done:').length).toBeGreaterThan(0);
    expect(screen.queryAllByText('Hint:').length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Mode'), { target: { value: 'assessment' } });
    expect(doc().settings.mode).toBe('assessment');
    expect(screen.queryByText('Every step is done and every reading is taken.')).toBeNull();
    expect(screen.queryAllByText('Done:')).toHaveLength(0);
    expect(screen.queryAllByText('Hint:')).toHaveLength(0);
    expect(
      screen.getByText(
        'In assessment mode the checks are not shown until the experiment is handed in.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hand in' })).toBeInTheDocument();
  });

  it('hands in after asking: the result is shown with the marks, and the bench can no longer be changed', () => {
    finished();
    show('/virtual-lab');
    fireEvent.change(screen.getByLabelText('Mode'), { target: { value: 'assessment' } });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByRole('button', { name: 'Hand in' }));
    expect(doc().experiment?.submission).toBeUndefined();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Hand in' }));
    const submission = doc().experiment!.submission!;
    expect(submission.max).toBe(100);
    expect(submission.score).toBeGreaterThanOrEqual(90);
    expect(screen.getByRole('heading', { name: 'Result' })).toBeInTheDocument();
    expect(screen.getByText(/of 100 marks/)).toBeInTheDocument();
    expect(screen.getByText('It joins up as the reference says.')).toBeInTheDocument();
    // The bench is the record of what was done, so it refuses an edit.
    const refused = state().edit({ type: 'setConclusion', text: 'changed' });
    expect(refused).toBe('submitted');
  });

  it('the report is also a PDF file', () => {
    finished();
    show('/virtual-lab');
    fireEvent.click(screen.getByRole('tab', { name: 'Report' }));
    const created: Blob[] = [];
    URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      created.push(blob as Blob);
      return 'blob:pdf';
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(created[0]!.type).toBe('application/pdf');
    expect(created[0]!.size).toBeGreaterThan(1000);
  });
});

/** The polylines of the symbols of the parts: those that are not the wires. */
const symbolLines = (container: HTMLElement): number =>
  [...container.querySelectorAll('polyline')].filter(
    (p) => !p.parentElement?.hasAttribute('data-wires'),
  ).length;

describe('the diagrams', () => {
  it('draw every part and every wire of every experiment, and name the circuit', () => {
    for (const e of EXPERIMENTS) {
      const { container, unmount } = render(<DiagramSvg doc={e.diagram} title={e.title} />);
      expect(container.querySelector('svg')?.getAttribute('aria-label')).toBe(e.title);
      expect(container.querySelectorAll('[data-wires] > polyline')).toHaveLength(
        Object.keys(e.diagram.wires).length,
      );
      const text = container.textContent ?? '';
      for (const c of Object.values(e.diagram.components))
        if (c.type !== 'ground') expect(text, `${e.slug}: ${c.ref}`).toContain(c.ref);
      unmount();
    }
  });

  it('draw a capacitor, an inductor, an AC source and a pair of coupled windings, with their values', () => {
    const rc = findExperiment('rc-circuit')!;
    const rl = findExperiment('rl-circuit')!;
    const rectifier = findExperiment('half-wave-rectifier')!;
    const first = render(<DiagramSvg doc={rc.diagram} title="rc" />);
    expect(first.container.textContent).toContain('100 nF');
    expect(first.container.textContent).toContain('V1');
    // The two plates of the capacitor and the sine inside the source: lines and a polyline that the wires do not account for.
    expect(symbolLines(first.container)).toBeGreaterThan(0);
    first.unmount();
    const second = render(<DiagramSvg doc={rl.diagram} title="rl" />);
    expect(second.container.textContent).toContain('100 mH');
    second.unmount();
    const third = render(<DiagramSvg doc={rectifier.diagram} title="hw" />);
    expect(third.container.textContent).toContain('K1');
    // Two coils, four leads: more than the wires alone.
    expect(symbolLines(third.container)).toBeGreaterThanOrEqual(6);
  });

  it('give the values of the parts in the units a person reads', () => {
    const { container } = render(<DiagramSvg doc={ohms.diagram} title="d" />);
    expect(container.textContent).toContain('1 kΩ');
    expect(container.textContent).toContain('5 V');
  });
});

describe('the progress of the experiment', () => {
  it('follows the bench and is empty with no experiment', () => {
    expect(useExperimentStore.getState().experiment).toBeNull();
    act(() => void startExperiment('ohms-law'));
    expect(useExperimentStore.getState().experiment?.slug).toBe('ohms-law');
    expect(useExperimentStore.getState().progress?.complete).toBe(false);
    act(() => {
      state().edit({ type: 'setExperiment', slug: null });
    });
    expect(useExperimentStore.getState().progress).toBeNull();
  });

  it('knows no experiment it was not given', () => {
    expect(startExperiment('nope')).toBeUndefined();
    act(() => {
      state().edit({ type: 'setExperiment', slug: 'nope' });
    });
    expect(useExperimentStore.getState().experiment).toBeNull();
  });
});

describe('the waveforms of the bench', () => {
  it('say what is missing when nothing on the bench varies', async () => {
    show('/virtual-lab');
    fireEvent.click(screen.getByRole('tab', { name: 'Waveforms' }));
    expect(
      await screen.findByText(/Wire a part between two points to see the voltage across it/),
    ).toBeInTheDocument();
  });

  it('draw the generator and the capacitor of a finished RC circuit, and measure them from the samples', async () => {
    const rc = findExperiment('rc-circuit')!;
    act(() => state().load(applySteps(rc, startBench(rc, 't', NOW), rc.solution), null));
    show('/virtual-lab');
    fireEvent.click(screen.getByRole('tab', { name: 'Waveforms' }));
    const plot = await screen.findByRole(
      'img',
      { name: 'FG1: output voltage' },
      { timeout: 20_000 },
    );
    expect(plot).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'C1: voltage across' })).toBeInTheDocument();
    // The table is what is measured from the same samples: the frequency of the generator, 5 kHz.
    const table = screen.getByRole('table', { name: /Measured from the samples/ });
    expect(within(table).getByRole('columnheader', { name: 'Peak to peak' })).toBeInTheDocument();
    expect(within(table).getAllByText(/5 kHz/).length).toBeGreaterThan(0);
    // The phase of the capacitor's voltage against the generator's: about -72 degrees at 5 kHz.
    fireEvent.change(screen.getByLabelText('First trace (the reference)'), {
      target: { value: 'FG1:supply' },
    });
    fireEvent.change(screen.getByLabelText('Second trace'), { target: { value: 'C1:across' } });
    await waitFor(() => expect(screen.getByText(/ahead of the first/)).toBeInTheDocument());
    expect(screen.getByText(/ahead of the first/).textContent).toMatch(/-7[0-4]\.\d°/);
  }, 60_000);
});

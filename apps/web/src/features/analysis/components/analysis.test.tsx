import {
  compile,
  createRcStepDocument,
  createVoltageDividerDocument,
  parseValue,
} from '@eee/circuit-engine';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { runAnalysis, summarise } from '../logic/run';
import { useAnalysisStore } from '../store/analysisStore';
import { AnalysisPanel } from './AnalysisPanel';
import { ResultsView } from './ResultsView';
import { TimePlot } from './TimePlot';

const { doc } = createVoltageDividerDocument();
const circuit = compile(doc).circuit!;

beforeEach(() => {
  useAnalysisStore.getState().clear();
  useAnalysisStore.getState().select('dc');
});

describe('AnalysisPanel', () => {
  it('lists the analyses in groups', () => {
    render(<AnalysisPanel circuit={circuit} document={doc} />);
    const select = screen.getByLabelText('What to find');
    for (const group of ['Basic', 'Frequency domain', 'Time domain', 'Methods', 'Theorems'])
      expect(within(select).getByRole('group', { name: group })).toBeInTheDocument();
    expect(within(select).getByRole('option', { name: "Thevenin's theorem" })).toBeInTheDocument();
  });

  it('shows the inputs of the chosen analysis, and fills the terminals in when a load is chosen', () => {
    render(<AnalysisPanel circuit={circuit} document={doc} />);
    fireEvent.change(screen.getByLabelText('What to find'), { target: { value: 'thevenin' } });
    expect(screen.getByLabelText('Terminal a (positive)')).toBeInTheDocument();
    expect(screen.getByLabelText(/Load resistor/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Load resistor/), { target: { value: 'R2' } });
    expect(useAnalysisStore.getState().values).toMatchObject({
      load: 'R2',
      positive: 'n2',
      negative: '0',
    });
  });

  it('offers only the right kind of element in each list', () => {
    render(<AnalysisPanel circuit={circuit} document={doc} />);
    fireEvent.change(screen.getByLabelText('What to find'), { target: { value: 'reciprocity' } });
    const ammeter = screen.getByLabelText('Ammeter (short circuit)');
    expect(within(ammeter).queryByRole('option', { name: /R1/ })).not.toBeInTheDocument();
    const source = screen.getByLabelText('Voltage source');
    expect(within(source).getByRole('option', { name: /V1/ })).toBeInTheDocument();
  });

  it('starts and stops picking from the canvas', () => {
    render(<AnalysisPanel circuit={circuit} document={doc} />);
    fireEvent.change(screen.getByLabelText('What to find'), { target: { value: 'millman' } });
    const pick = screen.getAllByRole('button', { name: /Pick Terminal a/ })[0]!;
    fireEvent.click(pick);
    expect(useAnalysisStore.getState().picking?.key).toBe('positive');
    fireEvent.click(pick);
    expect(useAnalysisStore.getState().picking).toBeNull();
  });

  it('cannot solve while the drawing has errors, and says why', () => {
    render(<AnalysisPanel circuit={undefined} document={doc} />);
    expect(screen.getByRole('button', { name: /Solve/ })).toBeDisabled();
    expect(screen.getByText(/The drawing has errors/)).toBeInTheDocument();
  });

  it('solves, and stores a verified result', async () => {
    render(<AnalysisPanel circuit={circuit} document={doc} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Solve/ }));
    });
    await waitFor(() => expect(useAnalysisStore.getState().status).toBe('done'));
    const outcome = useAnalysisStore.getState().outcome!;
    expect(summarise(outcome).verification?.verified).toBe(true);
  });

  it('shows what is missing when an input has not been chosen', async () => {
    render(<AnalysisPanel circuit={circuit} document={doc} />);
    fireEvent.change(screen.getByLabelText('What to find'), { target: { value: 'kcl' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Solve/ }));
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a node.');
  });
});

describe('AnalysisPanel: frequency and time analyses', () => {
  const rcDoc = createRcStepDocument().doc;
  const rcCircuit = compile(rcDoc).circuit!;

  it('shows the sweep inputs with their defaults, and lists only AC sources as the input', () => {
    render(<AnalysisPanel circuit={circuit} document={doc} />);
    fireEvent.change(screen.getByLabelText('What to find'), { target: { value: 'ac-sweep' } });
    expect(screen.getByLabelText('Start frequency')).toHaveValue('10');
    expect(screen.getByLabelText('Stop frequency')).toHaveValue('100k');
    expect(screen.getByLabelText('Spacing')).toHaveValue('log');
    const input = screen.getByLabelText('Input source');
    expect(within(input).queryByRole('option', { name: /V1/ })).not.toBeInTheDocument();
  });

  it('"Suggest from circuit" fills in a stop time and step that read back as the circuit\'s time scale', () => {
    render(<AnalysisPanel circuit={rcCircuit} document={rcDoc} />);
    fireEvent.change(screen.getByLabelText('What to find'), { target: { value: 'transient' } });
    fireEvent.click(screen.getByRole('button', { name: /Suggest from circuit/ }));
    const { values } = useAnalysisStore.getState();
    // R = 1 kOhm and C = 1 uF give tau = 1 ms: run for 5 tau in steps of tau/50.
    expect(parseValue(values['stop']!, { unit: 's' })).toEqual({ ok: true, value: 5e-3 });
    expect(parseValue(values['step']!, { unit: 's' })).toEqual({ ok: true, value: 2e-5 });
    expect(screen.getByText(/Time constants: C1/)).toBeInTheDocument();
  });

  it('says there is nothing to suggest for a circuit with no time scale', () => {
    render(<AnalysisPanel circuit={circuit} document={doc} />);
    fireEvent.change(screen.getByLabelText('What to find'), { target: { value: 'transient' } });
    fireEvent.click(screen.getByRole('button', { name: /Suggest from circuit/ }));
    expect(screen.getByText(/no time scale/)).toBeInTheDocument();
  });

  it('runs a transient analysis end to end and stores a verified result', async () => {
    render(<AnalysisPanel circuit={rcCircuit} document={rcDoc} />);
    fireEvent.change(screen.getByLabelText('What to find'), { target: { value: 'transient' } });
    fireEvent.click(screen.getByRole('button', { name: /Suggest from circuit/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Solve/ }));
    });
    await waitFor(() => expect(useAnalysisStore.getState().status).toBe('done'));
    const outcome = useAnalysisStore.getState().outcome!;
    expect(outcome.kind).toBe('transient');
    expect(summarise(outcome).verification?.verified).toBe(true);
  });
});

describe('ResultsView: plots', () => {
  const rcCircuit = compile(createRcStepDocument().doc).circuit!;
  const transient = summarise(
    runAnalysis(rcCircuit, {
      kind: 'transient',
      options: { stopTime: 1e-3, timeStep: 1e-5, initial: 'zero' },
    }),
  );

  it('offers each signal as a checkbox, with the node voltages ticked first', () => {
    render(
      <ResultsView analysisId="transient" summary={transient} circuit={rcCircuit} stale={false} />,
    );
    expect(screen.getByText('Response against time')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'V(n1)' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'I(C1)' })).not.toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: 'I(C1)' }));
    expect(screen.getByRole('checkbox', { name: 'I(C1)' })).toBeChecked();
  });

  it('says so when no signal is chosen', () => {
    render(
      <ResultsView analysisId="transient" summary={transient} circuit={rcCircuit} stale={false} />,
    );
    for (const box of screen.getAllByRole('checkbox'))
      if ((box as HTMLInputElement).checked) fireEvent.click(box);
    expect(screen.getByText(/Choose at least one signal/)).toBeInTheDocument();
  });

  it('shows the Bode plot caption with the units of the response', () => {
    const bode = {
      ...transient,
      series: null,
      bode: {
        points: [
          { frequencyHz: 10, magnitudeDb: 0, phaseDeg: 0 },
          { frequencyHz: 100, magnitudeDb: -3, phaseDeg: -45 },
        ],
        cutoffs: [100],
        peakFrequencyHz: 10,
        unit: 'V/V',
      },
    };
    render(<ResultsView analysisId="ac-sweep" summary={bode} circuit={rcCircuit} stale={false} />);
    expect(screen.getByText('Frequency response (V/V)')).toBeInTheDocument();
    expect(screen.getByText(/Dashed lines mark/)).toBeInTheDocument();
  });
});

describe('ResultsView', () => {
  const thevenin = summarise(
    runAnalysis(circuit, {
      kind: 'theorem',
      request: { theorem: 'thevenin', positive: 'n2', negative: '0', loadElementId: 'R2' },
    }),
  );

  it('shows the verdict, the answers and the steps with typeset maths', () => {
    const { container } = render(
      <ResultsView analysisId="thevenin" summary={thevenin} circuit={circuit} stale={false} />,
    );
    expect(screen.getByText('Verified')).toBeInTheDocument();
    expect(screen.getByText('Vth')).toBeInTheDocument();
    expect(screen.getByText('Open-circuit voltage Vth')).toBeInTheDocument();
    expect(container.querySelector('.katex')).not.toBeNull();
  });

  it('warns when the drawing has changed since the result was computed', () => {
    render(<ResultsView analysisId="thevenin" summary={thevenin} circuit={circuit} stale={true} />);
    expect(screen.getByText(/The circuit has changed/)).toBeInTheDocument();
  });

  it('shows a refusal with its reasons and no answers', () => {
    const refused = summarise(
      runAnalysis(circuit, {
        kind: 'theorem',
        request: { theorem: 'thevenin', positive: 'nope', negative: '0' },
      }),
    );
    render(<ResultsView analysisId="thevenin" summary={refused} circuit={circuit} stale={false} />);
    expect(screen.getByRole('alert')).toHaveTextContent('does not apply');
    expect(screen.getByRole('alert')).toHaveTextContent('nope');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('says plainly when a result did not pass verification', () => {
    const unverified = {
      ...thevenin,
      verification: {
        verified: false,
        checks: [{ id: 'x', label: 'A check', passed: false, error: 1, tolerance: 0 }],
      },
    };
    render(
      <ResultsView analysisId="thevenin" summary={unverified} circuit={circuit} stale={false} />,
    );
    expect(screen.getByText('Not verified')).toBeInTheDocument();
  });

  it('does not run LaTeX commands that fetch things: a link command renders as plain text', () => {
    const hostile = {
      ...thevenin,
      steps: [
        {
          id: 'x',
          kind: 'note' as const,
          title: 'T',
          text: 't',
          latex: ['\\href{https://evil.example}{click}'],
        },
      ],
    };
    const { container } = render(
      <ResultsView analysisId="thevenin" summary={hostile} circuit={circuit} stale={false} />,
    );
    expect(container.querySelector('a[href]')).toBeNull();
  });
});

describe('TimePlot: long runs', () => {
  const series = (samples: number) => ({
    time: Array.from({ length: samples }, (_, i) => i * 1e-6),
    signals: [
      {
        id: 'v:n1',
        label: 'V(n1)',
        unit: 'V' as const,
        values: Array.from({ length: samples }, (_, i) => Math.sin(i / 1000)),
      },
    ],
  });

  it('says how many samples it draws when a run is decimated', () => {
    render(<TimePlot data={series(100_000)} />);
    expect(screen.getByText(/Drawing [\d,]+ of 100,000 samples/)).toBeInTheDocument();
  });

  it('draws every sample of a short run and says nothing about it', () => {
    render(<TimePlot data={series(500)} />);
    expect(screen.queryByText(/Drawing .* samples/)).not.toBeInTheDocument();
  });
});

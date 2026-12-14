import { compile, createVoltageDividerDocument } from '@eee/circuit-engine';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { runAnalysis, summarise } from '../logic/run';
import { useAnalysisStore } from '../store/analysisStore';
import { AnalysisPanel } from './AnalysisPanel';
import { ResultsView } from './ResultsView';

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
    for (const group of ['Basic', 'Methods', 'Theorems'])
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

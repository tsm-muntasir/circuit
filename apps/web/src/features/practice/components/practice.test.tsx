import { answerText, generateProblem, solveProblem } from '@eee/circuit-engine';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../../app/App';
import { useProgressStore } from '../../learning/store/progressStore';

const TEMPLATE = 'voltage-divider';
const UNKNOWN = 'vout';
const SEED = 5;

function expected() {
  const problem = generateProblem({ template: TEMPLATE, unknown: UNKNOWN, seed: SEED })!;
  const solved = solveProblem({ template: TEMPLATE, unknown: UNKNOWN, values: problem.values });
  if (solved.status !== 'ok') throw new Error('The test problem could not be solved.');
  return { problem, answer: solved.answer };
}

function renderPractice(query = `?template=${TEMPLATE}&unknown=${UNKNOWN}&seed=${SEED}`) {
  return render(
    <MemoryRouter initialEntries={[`/practice${query}`]}>
      <App />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  useProgressStore.getState().reset();
});

describe('Practice page', () => {
  it('shows the problem for the seed in the link, with its values and what to find', () => {
    const { problem } = expected();
    renderPractice();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Practice Problems' }),
    ).toBeInTheDocument();
    expect(screen.getByText(problem.statement)).toBeInTheDocument();
    expect(screen.getByText(/Find: Voltage across R2/)).toBeInTheDocument();
    expect(screen.getByLabelText('Diagram of the circuit')).toBeInTheDocument();
  });

  it('marks the right answer correct, and records it on the topic', () => {
    const { answer } = expected();
    renderPractice();
    fireEvent.change(screen.getByLabelText('Your answer'), {
      target: { value: answerText(answer) },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(within(screen.getByLabelText('Result')).getByRole('status')).toHaveTextContent(
      'Correct.',
    );
    expect(useProgressStore.getState().practice[`${TEMPLATE}/${UNKNOWN}`]).toEqual({
      attempts: 1,
      correct: 1,
    });
    expect(screen.getByText(/1 of 1 right the first time/)).toBeInTheDocument();
  });

  it('gives a hint for a wrong answer without revealing the value, and counts only the first try', () => {
    const { answer } = expected();
    renderPractice();
    fireEvent.change(screen.getByLabelText('Your answer'), {
      target: { value: String(answer.value * 1000) },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/1000 times too large/);
    expect(alert).not.toHaveTextContent(answerText(answer));
    // A second, correct attempt works but does not turn the first miss into a score.
    fireEvent.change(screen.getByLabelText('Your answer'), {
      target: { value: String(answer.value) },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(screen.getByRole('status')).toHaveTextContent('Correct.');
    expect(useProgressStore.getState().practice[`${TEMPLATE}/${UNKNOWN}`]).toEqual({
      attempts: 1,
      correct: 0,
    });
  });

  it('says when an answer cannot be read, without counting it', () => {
    renderPractice();
    fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: 'about six' } });
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Could not read/);
    expect(useProgressStore.getState().practice).toEqual({});
  });

  it('shows the verified solution only when asked', () => {
    renderPractice();
    expect(screen.queryByRole('heading', { name: 'Working' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show the solution' }));
    expect(screen.getByRole('heading', { name: 'Working' })).toBeInTheDocument();
    expect(screen.getByText('Verified')).toBeInTheDocument();
    expect(screen.getByTestId('answer')).toBeInTheDocument();
  });

  it('a new problem has new values and an empty answer box', () => {
    renderPractice();
    fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: '5' } });
    const before = screen.getByText(/The values are:/).textContent;
    let different = false;
    for (let i = 0; i < 5 && !different; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'New problem' }));
      different = screen.getByText(/The values are:/).textContent !== before;
    }
    expect(different).toBe(true);
    expect(screen.getByLabelText('Your answer')).toHaveValue('');
  });

  it('changing the topic starts a problem on that topic', () => {
    renderPractice();
    fireEvent.change(screen.getByLabelText('Topic'), {
      target: { value: 'series-parallel/itotal' },
    });
    expect(screen.getByText(/Find: Current from the source/)).toBeInTheDocument();
  });

  it('falls back to the first topic for a link that names none that exists', () => {
    renderPractice('?template=nope&unknown=x');
    expect(screen.getByLabelText('Topic')).toHaveValue(`${TEMPLATE}/${UNKNOWN}`);
  });
});

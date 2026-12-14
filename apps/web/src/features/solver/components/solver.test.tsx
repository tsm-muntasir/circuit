import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../../app/App';

function renderSolver() {
  return render(
    <MemoryRouter initialEntries={['/solver']}>
      <App />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
});

describe('Circuit Solver page', () => {
  it('shows the circuit, its values and what can be found', () => {
    renderSolver();
    expect(screen.getByRole('heading', { level: 1, name: 'Circuit Solver' })).toBeInTheDocument();
    expect(screen.getByLabelText('Diagram of the circuit')).toBeInTheDocument();
    expect(screen.getByLabelText('Source voltage')).toHaveValue('10');
    expect(
      within(screen.getByLabelText('Find')).getByRole('option', { name: 'Voltage across R2' }),
    ).toBeInTheDocument();
  });

  it('solves, names the method and why, and says the result is verified', () => {
    renderSolver();
    fireEvent.click(screen.getByRole('button', { name: /Solve/ }));
    expect(screen.getByTestId('answer')).toHaveTextContent('6.667 V');
    expect(screen.getByText(/Method: Voltage divider\./)).toBeInTheDocument();
    expect(screen.getByText('Verified')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Working' })).toBeInTheDocument();
  });

  it('accepts values in engineering notation and finds a different quantity', () => {
    renderSolver();
    fireEvent.change(screen.getByLabelText('R1'), { target: { value: '4.7k' } });
    fireEvent.change(screen.getByLabelText('R2'), { target: { value: '10k' } });
    fireEvent.change(screen.getByLabelText('Find'), { target: { value: 'current' } });
    fireEvent.click(screen.getByRole('button', { name: /Solve/ }));
    expect(screen.getByTestId('answer')).toHaveTextContent('680.3 µA');
  });

  it('changing the circuit resets the values and the result', () => {
    renderSolver();
    fireEvent.click(screen.getByRole('button', { name: /Solve/ }));
    fireEvent.change(screen.getByLabelText('Circuit'), { target: { value: 'series-rlc' } });
    expect(screen.queryByTestId('answer')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Frequency')).toHaveValue('1000');
    fireEvent.click(screen.getByRole('button', { name: /Solve/ }));
    expect(screen.getByTestId('answer')).toBeInTheDocument();
    expect(screen.getByText('Verified')).toBeInTheDocument();
  });

  it('marks a value that cannot be read and does not solve', () => {
    renderSolver();
    fireEvent.change(screen.getByLabelText('R1'), { target: { value: 'lots' } });
    fireEvent.click(screen.getByRole('button', { name: /Solve/ }));
    expect(screen.getByLabelText('R1')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Some values need fixing.');
    expect(screen.queryByTestId('answer')).not.toBeInTheDocument();
  });

  it('refuses a resistance of zero in the solver, with the field named', () => {
    renderSolver();
    fireEvent.change(screen.getByLabelText('R1'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: /Solve/ }));
    expect(screen.getByLabelText('R1')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getAllByText(/R1 must be above zero/).length).toBeGreaterThan(0);
  });

  it('every circuit and every quantity solves from the page with its default values', () => {
    renderSolver();
    const circuits = within(screen.getByLabelText('Circuit'))
      .getAllByRole('option')
      .map((o) => (o as HTMLOptionElement).value);
    expect(circuits.length).toBeGreaterThanOrEqual(8);
    for (const circuit of circuits) {
      fireEvent.change(screen.getByLabelText('Circuit'), { target: { value: circuit } });
      const unknowns = within(screen.getByLabelText('Find'))
        .getAllByRole('option')
        .map((o) => (o as HTMLOptionElement).value);
      for (const unknown of unknowns) {
        fireEvent.change(screen.getByLabelText('Find'), { target: { value: unknown } });
        fireEvent.click(screen.getByRole('button', { name: /Solve/ }));
        expect(screen.getByTestId('answer'), `${circuit}/${unknown}`).toBeInTheDocument();
        expect(screen.getByText('Verified'), `${circuit}/${unknown}`).toBeInTheDocument();
      }
    }
  }, 60_000);
});

describe('learning mode', () => {
  it('hides the working until the student has answered or asked, then reveals one step at a time', () => {
    renderSolver();
    fireEvent.click(screen.getByRole('button', { name: /Solve/ }));
    fireEvent.click(screen.getByRole('switch', { name: /Learning mode/ }));
    // The first step has nothing to ask, so it is shown, and the later ones are not yet there.
    expect(screen.getByText('What is known')).toBeInTheDocument();
    expect(screen.queryByText('Answer')).not.toBeInTheDocument();
    // The answer is not on the page anywhere while the student works.
    expect(screen.queryByTestId('answer')).not.toBeInTheDocument();
    expect(screen.queryByText(/6\.667/)).not.toBeInTheDocument();

    for (let guard = 0; guard < 30; guard += 1) {
      if (screen.queryByText(/Finished\./) !== null) break;
      const input = screen.queryByLabelText(/What do you get for this step/);
      if (input !== null) {
        if (screen.queryByText('Answer') !== null) {
          // The final step: its working is not on show before the student answers.
          expect(screen.queryByText(/Voltage across R2 = /)).not.toBeInTheDocument();
          fireEvent.change(input, { target: { value: '1' } });
          fireEvent.click(screen.getByRole('button', { name: 'Check' }));
          expect(screen.getByRole('alert')).toBeInTheDocument();
          fireEvent.change(input, { target: { value: '6.67' } });
          fireEvent.click(screen.getByRole('button', { name: 'Check' }));
          expect(screen.getByText('Correct.')).toBeInTheDocument();
        } else {
          fireEvent.click(screen.getByRole('button', { name: 'Show working' }));
        }
      }
      fireEvent.click(screen.getByRole('button', { name: /Next step|Finish/ }));
    }
    expect(screen.getByText(/Finished\./)).toHaveTextContent('answers on the first try');
  });
});

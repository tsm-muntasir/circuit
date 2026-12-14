import { CALCULATORS } from '@eee/calculators';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { App } from '../../../app/App';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe('Calculators page', () => {
  it('lists all twenty calculators in groups, each linking to its own page', () => {
    renderAt('/calculators');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Engineering Calculators' }),
    ).toBeInTheDocument();
    for (const group of ['Basic circuits', 'Components', 'AC circuits', 'Power', 'Conversions']) {
      expect(screen.getByRole('heading', { name: group })).toBeInTheDocument();
    }
    const links = screen
      .getAllByRole('link')
      .filter((link) => link.getAttribute('href')?.startsWith('/calculators/'));
    expect(links).toHaveLength(CALCULATORS.length);
    expect(links).toHaveLength(20);
    expect(screen.getByRole('link', { name: /Resistor colour code/ })).toHaveAttribute(
      'href',
      '/calculators/color-code',
    );
  });

  it('filters by what is typed and says when nothing matches', () => {
    renderAt('/calculators');
    fireEvent.change(screen.getByLabelText('Search calculators'), {
      target: { value: 'resonance' },
    });
    expect(screen.getByRole('link', { name: /Resonance/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Ohm/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search calculators'), { target: { value: 'zzzz' } });
    expect(screen.getByRole('status')).toHaveTextContent('No calculator matches');
  });
});

describe('Calculator page', () => {
  it('calculates, shows the answer with its working, and says the result is verified', () => {
    renderAt('/calculators/ohm');
    fireEvent.change(screen.getByLabelText(/^Voltage/), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText(/^Resistance/), { target: { value: '470' } });
    fireEvent.click(screen.getByRole('button', { name: /Calculate/ }));
    expect(screen.getByText('25.53 mA')).toBeInTheDocument();
    expect(screen.getByText('Verified')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Working' })).toBeInTheDocument();
  });

  it('marks the field that is wrong and says why, without a result', () => {
    renderAt('/calculators/ohm');
    fireEvent.change(screen.getByLabelText(/^Voltage/), { target: { value: 'lots' } });
    fireEvent.change(screen.getByLabelText(/^Resistance/), { target: { value: '470' } });
    fireEvent.click(screen.getByRole('button', { name: /Calculate/ }));
    expect(screen.getByLabelText(/^Voltage/)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getAllByText(/Voltage: /).length).toBeGreaterThan(0);
    expect(screen.getByRole('alert')).toHaveTextContent('This could not be calculated.');
    expect(screen.queryByText('Verified')).not.toBeInTheDocument();
  });

  it('a calculator with a choice shows only the fields that choice needs', () => {
    renderAt('/calculators/capacitor');
    expect(screen.getByLabelText('Capacitors')).toBeInTheDocument();
    expect(screen.queryByLabelText('Plate area')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('What to calculate'), { target: { value: 'physical' } });
    expect(screen.getByLabelText('Plate area')).toBeInTheDocument();
    expect(screen.queryByLabelText('Capacitors')).not.toBeInTheDocument();
  });

  it('"Try an example" fills the form and calculates', () => {
    renderAt('/calculators/resonance');
    fireEvent.click(screen.getByRole('button', { name: 'Try an example' }));
    expect(screen.getByLabelText(/^Inductance/)).toHaveValue('10m');
    expect(screen.getByText('1.592 kHz')).toBeInTheDocument();
    expect(screen.getByText('Verified')).toBeInTheDocument();
  });

  it('shows the formulas before anything is calculated, typeset', () => {
    const { container } = renderAt('/calculators/time-constant');
    expect(screen.getByRole('heading', { name: 'Formulas' })).toBeInTheDocument();
    expect(container.querySelector('.katex')).not.toBeNull();
  });

  it('each calculator runs from its page with its example (a smoke test of all twenty)', () => {
    for (const calculator of CALCULATORS) {
      const { unmount } = renderAt(`/calculators/${calculator.id}`);
      fireEvent.click(screen.getByRole('button', { name: 'Try an example' }));
      const result = screen.getByRole('heading', { name: 'Result' }).closest('section')!;
      expect(within(result).getByText('Verified'), calculator.id).toBeInTheDocument();
      unmount();
    }
  });

  it('an unknown calculator is the not-found page', () => {
    renderAt('/calculators/nope');
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });
});

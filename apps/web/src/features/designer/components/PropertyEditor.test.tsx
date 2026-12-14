import { createEmptyDocument } from '@eee/circuit-engine';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useDesignerStore } from '../store/designerStore';
import { PropertyEditor } from './PropertyEditor';

function reset(): void {
  const empty = createEmptyDocument('d', 'Test');
  const store = useDesignerStore.getState();
  store.openDocument(empty);
}

describe('PropertyEditor', () => {
  beforeEach(reset);

  it('shows the circuit settings when nothing is selected', () => {
    render(<PropertyEditor />);
    expect(screen.getByRole('heading', { name: 'Circuit' })).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveValue('Test');
  });

  it('edits a value with SI notation, committing on blur', () => {
    useDesignerStore.getState().placeComponent('resistor', { x: 100, y: 100 });
    render(<PropertyEditor />);
    const input = screen.getByLabelText(/Resistance/);
    fireEvent.change(input, { target: { value: '4.7k' } });
    fireEvent.blur(input);
    expect(
      useDesignerStore.getState().session.history.present.components['c1']!.params['resistance'],
    ).toBe(4700);
  });

  it('shows an error and restores the old value for an invalid entry', () => {
    useDesignerStore.getState().placeComponent('resistor', { x: 100, y: 100 });
    render(<PropertyEditor />);
    const input = screen.getByLabelText(/Resistance/);
    fireEvent.change(input, { target: { value: '-3' } });
    fireEvent.blur(input);
    expect(screen.getByText(/Resistance must be greater than 0/)).toBeInTheDocument();
    expect(input).toHaveValue('1k');
  });

  it('renames the reference and rejects a clash', () => {
    useDesignerStore.getState().placeComponent('resistor', { x: 100, y: 100 });
    useDesignerStore.getState().placeComponent('resistor', { x: 300, y: 100 });
    render(<PropertyEditor />);
    const ref = screen.getByLabelText('Reference');
    fireEvent.change(ref, { target: { value: 'R1' } });
    fireEvent.blur(ref);
    expect(screen.getByText(/already used/)).toBeInTheDocument();
  });
});

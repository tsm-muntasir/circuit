import { COMPONENT_DEFS } from '@eee/circuit-engine';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useDesignerStore } from '../store/designerStore';
import { Palette } from './Palette';

describe('Palette', () => {
  beforeEach(() => {
    useDesignerStore.setState({ placing: null });
  });

  it('lists the four categories and every part', () => {
    render(<Palette />);
    for (const heading of ['Basic', 'Semiconductors', 'AC', 'Advanced']) {
      expect(screen.getByRole('button', { name: heading })).toBeInTheDocument();
    }
    const items = screen.getAllByRole('button', { pressed: false });
    expect(items.length).toBeGreaterThanOrEqual(Object.keys(COMPONENT_DEFS).length);
  });

  it('filters by name', () => {
    render(<Palette />);
    fireEvent.change(screen.getByLabelText('Search components'), { target: { value: 'resistor' } });
    expect(screen.getByRole('button', { name: /^Resistor/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Diode/ })).not.toBeInTheDocument();
  });

  it('arms a part for placing on click, and disarms it on a second click', () => {
    render(<Palette />);
    const resistor = screen.getByRole('button', { name: /^Resistor/ });
    fireEvent.click(resistor);
    expect(useDesignerStore.getState().placing).toBe('resistor');
    expect(resistor).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(resistor);
    expect(useDesignerStore.getState().placing).toBeNull();
  });

  it('collapses a category', () => {
    render(<Palette />);
    fireEvent.click(screen.getByRole('button', { name: 'AC' }));
    expect(screen.queryByRole('button', { name: /^AC voltage source/ })).not.toBeInTheDocument();
  });
});

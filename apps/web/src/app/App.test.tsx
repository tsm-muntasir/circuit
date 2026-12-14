import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { App } from './App';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe('App routing', () => {
  it('shows a placeholder that names the phase for unbuilt features', () => {
    renderAt('/solver');
    expect(screen.getByRole('heading', { level: 1, name: 'Circuit Solver' })).toBeInTheDocument();
    expect(screen.getByText('Planned for Phases 4 and 6.')).toBeInTheDocument();
  });

  it('shows the not-found page for unknown routes', () => {
    renderAt('/does-not-exist');
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });

  it('provides a skip link and a main landmark', () => {
    renderAt('/settings');
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveAttribute(
      'href',
      '#main-content',
    );
    expect(screen.getByRole('main')).toBeInTheDocument();
  });
});

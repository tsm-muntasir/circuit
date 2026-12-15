import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { en } from '../../i18n/en';
import { NAV_ITEMS } from './navItems';
import { Sidebar } from './Sidebar';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Sidebar collapsed={false} open={false} onNavigate={() => undefined} />
    </MemoryRouter>,
  );
}

describe('Sidebar', () => {
  it('lists every section from the UI specification, in order', () => {
    renderAt('/');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const labels = within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(labels).toEqual(NAV_ITEMS.map((item) => en[item.labelKey]));
    expect(labels).toHaveLength(10);
  });

  it('marks only the current page', () => {
    renderAt('/designer');
    expect(screen.getByRole('link', { name: 'Circuit Designer' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current');
  });
});

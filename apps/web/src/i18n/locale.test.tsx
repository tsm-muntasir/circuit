import { render, screen, within } from '@testing-library/react';
import { act } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../app/App';
import { I18nProvider, initialLocale, useLocaleStore, useT } from './index';

function Probe() {
  const t = useT();
  return <p>{t('nav.dashboard')}</p>;
}

afterEach(() => {
  act(() => useLocaleStore.getState().setLocale('en'));
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('choosing a language', () => {
  it('starts in English without a provider, in a test or anywhere else', () => {
    render(<Probe />);
    expect(screen.getByText('Dashboard')).toBeInTheDocument();
  });

  it('switches every migrated screen to the test language, and back', () => {
    render(
      <I18nProvider>
        <MemoryRouter initialEntries={['/']}>
          <App />
        </MemoryRouter>
      </I18nProvider>,
    );
    expect(screen.getByRole('link', { name: 'Circuit Designer' })).toBeInTheDocument();

    act(() => useLocaleStore.getState().setLocale('en-XA'));
    // The navigation, the top bar and the page itself are all in the test language: nothing is left in plain English.
    const nav = document.querySelector('nav#main-nav')!;
    const labels = within(nav as HTMLElement)
      .getAllByRole('link')
      .map((l) => l.textContent ?? '');
    expect(labels).toHaveLength(10);
    for (const label of labels) {
      expect(label.startsWith('⟦')).toBe(true);
      expect(label).not.toMatch(/[A-Za-z]{2}/);
    }
    expect(screen.queryByRole('link', { name: 'Circuit Designer' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/^⟦/);
    expect(document.documentElement.lang).toBe('en');
    expect(window.localStorage.getItem('eee.locale')).toBe('en-XA');

    act(() => useLocaleStore.getState().setLocale('en'));
    expect(screen.getByRole('link', { name: 'Circuit Designer' })).toBeInTheDocument();
  });

  it('keeps the placeholders of a message in the test language', () => {
    act(() => useLocaleStore.getState().setLocale('en-XA'));
    render(
      <I18nProvider>
        <MemoryRouter initialEntries={['/no-such-page']}>
          <App />
        </MemoryRouter>
      </I18nProvider>,
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/^⟦.*⟧$/);
  });

  it('falls back to English for a language that is not offered', () => {
    act(() => useLocaleStore.getState().setLocale('fr'));
    expect(useLocaleStore.getState().locale).toBe('en');
  });

  it('reads the language from the address first, then from what was saved', () => {
    window.history.replaceState(null, '', '/?lang=en-XA');
    expect(initialLocale()).toBe('en-XA');
    window.history.replaceState(null, '', '/');
    window.localStorage.setItem('eee.locale', 'en-XA');
    expect(initialLocale()).toBe('en-XA');
    window.localStorage.clear();
    expect(initialLocale()).toBe('en');
  });
});

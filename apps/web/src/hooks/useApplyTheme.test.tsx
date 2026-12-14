import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useThemeStore } from '../stores/themeStore';
import { useApplyTheme } from './useApplyTheme';

function Probe() {
  useApplyTheme();
  return null;
}

function stubMatchMedia(prefersDark: boolean): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation(() => ({
      matches: prefersDark,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

describe('useApplyTheme', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-bs-theme');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('applies an explicit preference to <html>', () => {
    stubMatchMedia(false);
    useThemeStore.setState({ preference: 'dark' });
    render(<Probe />);
    expect(document.documentElement).toHaveAttribute('data-bs-theme', 'dark');
  });

  it('follows the operating system when set to system', () => {
    stubMatchMedia(true);
    useThemeStore.setState({ preference: 'system' });
    render(<Probe />);
    expect(document.documentElement).toHaveAttribute('data-bs-theme', 'dark');
  });
});

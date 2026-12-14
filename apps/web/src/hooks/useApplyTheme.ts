import { useEffect } from 'react';
import { useThemeStore } from '../stores/themeStore';
import { resolveTheme } from '../utils/theme';

const QUERY = '(prefers-color-scheme: dark)';

/** Keeps <html data-bs-theme> in step with the preference, and with the OS when set to "system". */
export function useApplyTheme(): void {
  const preference = useThemeStore((state) => state.preference);

  useEffect(() => {
    const media = typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : undefined;

    const apply = (): void => {
      document.documentElement.setAttribute(
        'data-bs-theme',
        resolveTheme(preference, media?.matches ?? false),
      );
    };

    apply();
    if (preference !== 'system' || media === undefined) return undefined;
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [preference]);
}

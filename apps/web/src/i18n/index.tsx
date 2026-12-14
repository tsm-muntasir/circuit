import { createContext, useContext, useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';
import { create } from 'zustand';
import { en } from './en';
import type { MessageKey } from './en';
import { DEFAULT_LOCALE, LOCALES, SUPPORTED_LOCALES } from './locales';
import { createTranslator, resolveLocale } from './translator';
import type { Translator } from './translator';

export type { MessageKey } from './en';
export type { Params } from './translator';

const STORAGE_KEY = 'eee.locale';

export function translatorFor(locale: string): Translator<MessageKey> {
  return createTranslator<MessageKey>(
    locale,
    (LOCALES[locale] ?? LOCALES[DEFAULT_LOCALE]!).catalog,
    en,
  );
}

/** The language to start in: `?lang=` in the address, then the saved choice, then the browser's, then English. */
export function initialLocale(): string {
  let fromUrl: string | null = null;
  let stored: string | null = null;
  try {
    fromUrl = new URLSearchParams(window.location.search).get('lang');
    stored = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage or the address can be unavailable; fall through to the browser's languages.
  }
  const browser =
    typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]);
  return resolveLocale([fromUrl, stored, ...browser], SUPPORTED_LOCALES, DEFAULT_LOCALE);
}

interface LocaleState {
  locale: string;
  setLocale: (locale: string) => void;
}

export const useLocaleStore = create<LocaleState>()((set) => ({
  locale: initialLocale(),
  setLocale: (requested) => {
    const locale = resolveLocale([requested], SUPPORTED_LOCALES, DEFAULT_LOCALE);
    try {
      window.localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      // The choice then lasts until the page is closed.
    }
    set({ locale });
  },
}));

const I18nContext = createContext<Translator<MessageKey>>(translatorFor(DEFAULT_LOCALE));

/** Provides the translator for the chosen language, and sets the page's `lang` for screen readers. */
export function I18nProvider({ children }: { children: ReactNode }) {
  const locale = useLocaleStore((s) => s.locale);
  const translator = useMemo(() => translatorFor(locale), [locale]);
  useEffect(() => {
    // The test language is English as far as a screen reader is concerned.
    document.documentElement.lang = locale === 'en-XA' ? 'en' : locale;
  }, [locale]);
  return <I18nContext.Provider value={translator}>{children}</I18nContext.Provider>;
}

/** The whole translator: `t`, and number and date formatting for the current language. */
export function useTranslator(): Translator<MessageKey> {
  return useContext(I18nContext);
}

/** Just `t`. Without a provider (in a test) it is English. */
export function useT(): Translator<MessageKey>['t'] {
  return useContext(I18nContext).t;
}

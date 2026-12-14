import { en } from './en';
import { pseudoCatalog } from './translator';
import type { Catalog } from './translator';

export const DEFAULT_LOCALE = 'en';

/**
 * The languages the app can show. `en-XA` is not a real language: it is English with every letter accented and the
 * text made longer, for finding text that was not put through the catalogue and layouts that will not fit a longer
 * translation. Open any page with `?lang=en-XA` to see it.
 */
export const LOCALES: Readonly<Record<string, { label: string; catalog: Catalog }>> = {
  en: { label: 'English', catalog: en },
  'en-XA': { label: 'Pseudo-language (for testing)', catalog: pseudoCatalog(en) },
};

export const SUPPORTED_LOCALES = Object.keys(LOCALES);

/** The languages a person can choose from. The test language is only reachable by `?lang=`. */
export const CHOOSABLE_LOCALES = SUPPORTED_LOCALES.filter((l) => l !== 'en-XA');

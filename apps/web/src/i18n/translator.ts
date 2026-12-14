/**
 * The one place user-visible text is looked up (NFR-16). A message is a string with `{name}` placeholders, or a set
 * of plural forms chosen by the `count` parameter. Another language is another catalogue of the same keys: nothing
 * else in the app needs to change.
 *
 * A key missing from a language falls back to English, so a half-finished translation shows English where it has no
 * text yet and never an empty gap or a raw key. A key missing everywhere shows the key itself, which a test catches.
 */

export type Params = Readonly<Record<string, string | number>>;

/** `other` is required, as in every language. The rest are the forms Intl.PluralRules can ask for. */
export interface Plural {
  zero?: string;
  one?: string;
  two?: string;
  few?: string;
  many?: string;
  other: string;
}

export type Message = string | Plural;
export type Catalog = Readonly<Record<string, Message>>;

export interface Translator<K extends string = string> {
  readonly locale: string;
  t(key: K, params?: Params): string;
  /** A number written the way this language writes it. */
  number(value: number, options?: Intl.NumberFormatOptions): string;
  /** A date and time written the way this language writes it. */
  date(value: Date | string, options?: Intl.DateTimeFormatOptions): string;
}

function fill(template: string, params: Params | undefined, count: string | undefined): string {
  return template.replace(/\{(\w+)\}|#/g, (match, name: string | undefined) => {
    if (match === '#') return count ?? '#';
    const value = params?.[name!];
    return value === undefined ? match : String(value);
  });
}

export function createTranslator<K extends string>(
  locale: string,
  catalog: Catalog,
  fallback: Catalog = catalog,
): Translator<K> {
  const plurals = new Intl.PluralRules(locale);
  const numbers = new Intl.NumberFormat(locale);
  return {
    locale,
    t(key, params) {
      const message = catalog[key] ?? fallback[key];
      if (message === undefined) return key;
      if (typeof message === 'string') return fill(message, params, undefined);
      const count = params?.['count'];
      if (typeof count !== 'number') return fill(message.other, params, undefined);
      const form = message[plurals.select(count)] ?? message.other;
      return fill(form, params, numbers.format(count));
    },
    number: (value, options) => new Intl.NumberFormat(locale, options).format(value),
    date: (value, options) =>
      new Intl.DateTimeFormat(
        locale,
        options ?? { dateStyle: 'medium', timeStyle: 'short' },
      ).format(typeof value === 'string' ? new Date(value) : value),
  };
}

const ACCENTED: Readonly<Record<string, string>> = {
  a: 'à',
  b: 'ƀ',
  c: 'ç',
  d: 'ð',
  e: 'é',
  f: 'ƒ',
  g: 'ĝ',
  h: 'ĥ',
  i: 'î',
  j: 'ĵ',
  k: 'ķ',
  l: 'ļ',
  m: 'ɱ',
  n: 'ñ',
  o: 'ö',
  p: 'þ',
  q: 'ǫ',
  r: 'ŕ',
  s: 'š',
  t: 'ţ',
  u: 'û',
  v: 'ṽ',
  w: 'ŵ',
  x: 'ẋ',
  y: 'ý',
  z: 'ž',
  A: 'Â',
  B: 'Ɓ',
  C: 'Ç',
  D: 'Ð',
  E: 'É',
  F: 'Ƒ',
  G: 'Ĝ',
  H: 'Ĥ',
  I: 'Î',
  J: 'Ĵ',
  K: 'Ķ',
  L: 'Ļ',
  M: 'Ṁ',
  N: 'Ñ',
  O: 'Ö',
  P: 'Þ',
  Q: 'Ǫ',
  R: 'Ŕ',
  S: 'Š',
  T: 'Ţ',
  U: 'Û',
  V: 'Ṽ',
  W: 'Ŵ',
  X: 'Ẋ',
  Y: 'Ý',
  Z: 'Ž',
};

/**
 * A made-up language for testing: every letter is accented, the text is longer and it is wrapped in brackets.
 * Text that comes out of a screen in plain English was not translated, text that is cut off or overflows shows
 * where a real translation, which is usually longer than English, will not fit. Placeholders are left alone.
 */
export function pseudoLocalize(text: string): string {
  let out = '';
  let rest = text;
  while (rest.length > 0) {
    const placeholder = /^\{\w+\}|^#/.exec(rest);
    if (placeholder !== null) {
      out += placeholder[0];
      rest = rest.slice(placeholder[0].length);
      continue;
    }
    const ch = rest[0]!;
    out += ACCENTED[ch] ?? ch;
    rest = rest.slice(1);
  }
  // About a third longer, like many real translations.
  const padding = '·'.repeat(Math.ceil(text.length / 3));
  return `⟦${out}${padding}⟧`;
}

export function pseudoCatalog(catalog: Catalog): Catalog {
  const out: Record<string, Message> = {};
  for (const [key, message] of Object.entries(catalog)) {
    if (typeof message === 'string') {
      out[key] = pseudoLocalize(message);
    } else {
      const forms: Plural = { other: pseudoLocalize(message.other) };
      for (const form of ['zero', 'one', 'two', 'few', 'many'] as const) {
        const text = message[form];
        if (text !== undefined) forms[form] = pseudoLocalize(text);
      }
      out[key] = forms;
    }
  }
  return out;
}

/**
 * The best supported locale for what was asked for. An exact match wins, then the same language (`en-GB` gets
 * `en`), then the first of the defaults.
 */
export function resolveLocale(
  requested: readonly (string | null | undefined)[],
  supported: readonly string[],
  defaultLocale: string,
): string {
  const lower = new Map(supported.map((s) => [s.toLowerCase(), s]));
  for (const ask of requested) {
    if (ask === null || ask === undefined || ask === '') continue;
    const exact = lower.get(ask.toLowerCase());
    if (exact !== undefined) return exact;
  }
  for (const ask of requested) {
    if (ask === null || ask === undefined || ask === '') continue;
    const language = ask.toLowerCase().split('-')[0]!;
    const match = supported.find(
      (s) => s.toLowerCase().split('-')[0] === language && !s.includes('-XA'),
    );
    if (match !== undefined) return match;
  }
  return defaultLocale;
}

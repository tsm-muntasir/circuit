/** SI prefixes used when formatting values. Ordered by exponent. */
export const FORMAT_PREFIXES = [
  { symbol: 'f', exponent: -15 },
  { symbol: 'p', exponent: -12 },
  { symbol: 'n', exponent: -9 },
  { symbol: 'µ', exponent: -6 },
  { symbol: 'm', exponent: -3 },
  { symbol: '', exponent: 0 },
  { symbol: 'k', exponent: 3 },
  { symbol: 'M', exponent: 6 },
  { symbol: 'G', exponent: 9 },
  { symbol: 'T', exponent: 12 },
] as const;

/**
 * Prefix spellings accepted when parsing. Matching is case-sensitive because
 * `m` (milli) and `M` (mega) differ. `meg` is also accepted for mega, as in SPICE.
 */
export const PARSE_PREFIXES: Readonly<Record<string, number>> = {
  f: -15,
  p: -12,
  n: -9,
  u: -6,
  '\u00B5': -6, // micro sign
  '\u03BC': -6, // Greek small letter mu
  m: -3,
  k: 3,
  K: 3,
  M: 6,
  meg: 6,
  Meg: 6,
  MEG: 6,
  G: 9,
  T: 12,
};

/** Spellings accepted for each unit when the caller says which unit it expects. */
export const UNIT_ALIASES: Readonly<Record<string, readonly string[]>> = {
  // U+03A9 Greek capital omega, U+2126 ohm sign, and plain-text forms.
  '\u03A9': ['\u03A9', '\u2126', 'ohms', 'ohm', 'Ohms', 'Ohm'],
};

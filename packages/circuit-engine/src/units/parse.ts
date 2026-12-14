import { PARSE_PREFIXES, UNIT_ALIASES } from './prefixes.ts';

export type ParseResult = { ok: true; value: number } | { ok: false; error: string };

export interface ParseOptions {
  /**
   * Unit the caller expects, for example `'F'` or `'Ω'`. When given, a trailing unit is
   * removed *before* the prefix is read, so `10F` is ten farads (not ten femto) and
   * `10 uF` is ten microfarads.
   */
  unit?: string;
}

// number = optional sign, digits with optional fraction (or fraction only), optional exponent.
const NUMBER_PATTERN = /^\s*([+-]?(?:\d+\.?\d*|\.\d+))(?:[eE]([+-]?\d+))?\s*(.*?)\s*$/u;

/**
 * Parse an engineering-notation value such as `4.7k`, `10 uF`, `1meg`, `2.2 kΩ` or `1e-3`.
 *
 * Returns a result object instead of throwing, because user typing is an expected input
 * to validate, not an exceptional event.
 *
 * The digits and the combined power of ten are handed to `Number()` together
 * (`"2.2e-6"`), so the result is the correctly rounded double. Multiplying `2.2 * 1e-6`
 * would not be.
 */
export function parseValue(text: string, options: ParseOptions = {}): ParseResult {
  const match = NUMBER_PATTERN.exec(text);
  if (match === null) {
    return { ok: false, error: `"${text}" is not a number` };
  }

  const mantissa = match[1] as string;
  const ownExponent = match[2] === undefined ? 0 : Number(match[2]);
  let suffix = match[3] ?? '';

  if (options.unit !== undefined && suffix !== '') {
    const aliases = UNIT_ALIASES[options.unit] ?? [options.unit];
    const alias = aliases.find((a) => suffix.endsWith(a));
    if (alias !== undefined) {
      suffix = suffix.slice(0, suffix.length - alias.length).trim();
    }
  }

  let prefixExponent = 0;
  if (suffix !== '') {
    const found = PARSE_PREFIXES[suffix];
    if (found === undefined) {
      const hint = options.unit === undefined ? '' : ` (expected unit ${options.unit})`;
      return { ok: false, error: `Unrecognised suffix "${suffix}"${hint}` };
    }
    prefixExponent = found;
  }

  const value = Number(`${mantissa}e${ownExponent + prefixExponent}`);
  if (!Number.isFinite(value)) {
    return { ok: false, error: `"${text}" is out of range` };
  }
  return { ok: true, value };
}

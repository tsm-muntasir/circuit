import { FORMAT_PREFIXES } from './prefixes.ts';

export interface FormatOptions {
  /** Significant digits, 1 to 15. Default 4 (UX copy rule: stored values are never rounded). */
  digits?: number;
}

const MIN_EXPONENT = FORMAT_PREFIXES[0].exponent;
const MAX_EXPONENT = FORMAT_PREFIXES[FORMAT_PREFIXES.length - 1]!.exponent;

/**
 * Format a number with an SI prefix and unit, for example `formatValue(4700, 'Ω')` is
 * `"4.7 kΩ"`. For display only. Never feed the output back into calculations.
 */
export function formatValue(value: number, unit = '', options: FormatOptions = {}): string {
  const digits = options.digits ?? 4;
  if (!Number.isInteger(digits) || digits < 1 || digits > 15) {
    throw new RangeError(`digits must be an integer from 1 to 15, got ${digits}`);
  }

  if (Number.isNaN(value)) return 'NaN';
  if (!Number.isFinite(value)) return `${value < 0 ? '-' : ''}∞${unit === '' ? '' : ` ${unit}`}`;
  if (value === 0) return unit === '' ? '0' : `0 ${unit}`; // also covers -0

  const sign = value < 0 ? '-' : '';
  const magnitude = Math.abs(value);

  const exponent = Math.floor(Math.log10(magnitude));
  let engExponent = clamp(Math.floor(exponent / 3) * 3, MIN_EXPONENT, MAX_EXPONENT);

  let mantissa = roundSignificant(magnitude / 10 ** engExponent, digits);
  // 999.96 at four digits rounds to 1000, which should read as "1 k", not "1000".
  if (mantissa >= 1000 && engExponent < MAX_EXPONENT) {
    engExponent += 3;
    mantissa = roundSignificant(magnitude / 10 ** engExponent, digits);
  }

  const prefix = FORMAT_PREFIXES.find((p) => p.exponent === engExponent)?.symbol ?? '';
  const suffix = `${prefix}${unit}`;
  return suffix === '' ? `${sign}${mantissa}` : `${sign}${mantissa} ${suffix}`;
}

function roundSignificant(x: number, digits: number): number {
  return Number(x.toPrecision(digits));
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

import { formatValue } from '../units/format.ts';

const UNIT_TEX: Record<string, string> = {
  Ω: '\\Omega',
  µ: '\\mu ',
  '°': '^{\\circ}',
};

function unitTex(text: string): string {
  return [...text].map((ch) => UNIT_TEX[ch] ?? ch).join('');
}

/**
 * A quantity as LaTeX with an SI prefix, for example `4.7\,\mathrm{k\Omega}`.
 * Display only: the value shown is rounded to `digits` significant digits.
 */
export function texQuantity(value: number, unit: string, digits = 4): string {
  const formatted = formatValue(value, unit, { digits });
  if (!Number.isFinite(value)) return value < 0 ? '-\\infty' : '\\infty';
  const space = formatted.indexOf(' ');
  if (space === -1) return formatted;
  const number = formatted.slice(0, space);
  const rest = formatted.slice(space + 1);
  return `${number}\\,\\mathrm{${unitTex(rest)}}`;
}

/** Same, as plain text: "4.7 kΩ". */
export function textQuantity(value: number, unit: string, digits = 4): string {
  return formatValue(value, unit, { digits });
}

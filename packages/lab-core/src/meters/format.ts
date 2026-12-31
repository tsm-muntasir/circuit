/** Numbers as an instrument shows them: significant digits with an SI prefix, and a fixed number of decimals. */

const PREFIXES: readonly [number, string][] = [
  [1e9, 'G'],
  [1e6, 'M'],
  [1e3, 'k'],
  [1, ''],
  [1e-3, 'm'],
  [1e-6, 'µ'],
  [1e-9, 'n'],
  [1e-12, 'p'],
];

export interface Engineering {
  /** The number as text, with the decimals that give `digits` significant figures. */
  text: string;
  /** The prefix, as a letter. */
  prefix: string;
  /** The value in the prefix's unit, as the text shows it. */
  scaled: number;
}

/** `digits` significant figures of a value, with the prefix that puts it between 1 and 1000. */
export function engineering(value: number, digits: number): Engineering {
  if (value === 0 || !Number.isFinite(value))
    return { text: (0).toFixed(digits - 1), prefix: '', scaled: 0 };
  const magnitude = Math.abs(value);
  let [factor, prefix] =
    PREFIXES.find(([f]) => magnitude >= f * (1 - 1e-12)) ?? PREFIXES[PREFIXES.length - 1]!;
  let scaled = Number((value / factor).toPrecision(12));
  // The number is rounded to its digits first: 999.96 at four digits is 1000, which is 1.000 of the next prefix up.
  const decimals = Math.max(0, digits - 1 - Math.floor(Math.log10(Math.abs(scaled))));
  if (Math.abs(Number(scaled.toFixed(decimals))) >= 1000) {
    const up = PREFIXES[PREFIXES.findIndex(([f]) => f === factor) - 1];
    if (up !== undefined) {
      // The rounded number is the thousandth of the next prefix's unit: 1000 of one is 1 of the next.
      scaled = Number(scaled.toFixed(decimals)) / (up[0] / factor);
      [factor, prefix] = up;
    }
  }
  const places = Math.max(0, digits - 1 - Math.floor(Math.log10(Math.abs(scaled))));
  return { text: scaled.toFixed(places), prefix, scaled: Number(scaled.toFixed(places)) };
}

/** A value with its prefix and unit, as `4.700 kΩ`. */
export function withUnit(value: number, unit: string, digits: number): string {
  const e = engineering(value, digits);
  return `${e.text} ${e.prefix}${unit}`;
}

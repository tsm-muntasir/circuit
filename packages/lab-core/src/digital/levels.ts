/**
 * Three-valued logic for the parts of the digital laboratory. `X` is unknown: an input that is between the thresholds, a
 * flip-flop that was clocked while its data was changing, or a result that depends on something unknown. The functions are
 * written so that an unknown does not spread where it cannot matter: 0 AND X is 0, 1 OR X is 1.
 */

export type Level = 0 | 1 | 'X';
export type LevelFn = (pin: string) => Level;

export const not = (a: Level): Level => (a === 'X' ? 'X' : a === 0 ? 1 : 0);
export const and = (a: Level, b: Level): Level =>
  a === 0 || b === 0 ? 0 : a === 1 && b === 1 ? 1 : 'X';
export const or = (a: Level, b: Level): Level =>
  a === 1 || b === 1 ? 1 : a === 0 && b === 0 ? 0 : 'X';
export const xor = (a: Level, b: Level): Level => (a === 'X' || b === 'X' ? 'X' : a === b ? 0 : 1);
export const xnor = (a: Level, b: Level): Level => not(xor(a, b));

export const andAll = (xs: readonly Level[]): Level => xs.reduce<Level>((a, b) => and(a, b), 1);
export const orAll = (xs: readonly Level[]): Level => xs.reduce<Level>((a, b) => or(a, b), 0);

/** The bit of a level, or undefined for an unknown. */
export const bitOf = (l: Level): number | undefined => (l === 'X' ? undefined : l);

/** The number that levels spell, the first the least significant, or undefined when any is unknown. */
export function numberOf(levels: readonly Level[]): number | undefined {
  let n = 0;
  for (let i = 0; i < levels.length; i += 1) {
    const b = bitOf(levels[i]!);
    if (b === undefined) return undefined;
    n += b * 2 ** i;
  }
  return n;
}

/** The bits of a number, the least significant first, as `width` levels. */
export const bitsOf = (n: number, width: number): Level[] =>
  Array.from({ length: width }, (_, i) => (Math.floor(n / 2 ** i) % 2) as Level);

/** A flip-flop's stored bit as a field: 0, 1, or 2 for unknown. */
export const fieldOf = (l: Level): number => (l === 'X' ? 2 : l);
export const levelOfField = (v: number): Level => (v === 2 ? 'X' : v === 1 ? 1 : 0);

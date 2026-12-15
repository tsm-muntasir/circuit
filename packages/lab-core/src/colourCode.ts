/**
 * The resistor colour code, so a drawn resistor always shows its value (docs/virtual-lab/01 section 9).
 * Four bands for tolerances of 5, 10 and 20 per cent (two digits, multiplier, tolerance), five bands for 2 per cent
 * and better (three digits, multiplier, tolerance). A value that the code cannot write gives no bands.
 */

export type BandColour =
  | 'black'
  | 'brown'
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'violet'
  | 'grey'
  | 'white'
  | 'gold'
  | 'silver';

const DIGIT: readonly BandColour[] = [
  'black',
  'brown',
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'violet',
  'grey',
  'white',
];

const TOLERANCE: ReadonlyMap<number, BandColour | null> = new Map([
  [0.1, 'violet'],
  [0.25, 'blue'],
  [0.5, 'green'],
  [1, 'brown'],
  [2, 'red'],
  [5, 'gold'],
  [10, 'silver'],
  [20, null],
]);

/** The colour of a multiplier of ten to the power `exponent` (from -2 to 9), or undefined. */
function multiplier(exponent: number): BandColour | undefined {
  if (exponent === -1) return 'gold';
  if (exponent === -2) return 'silver';
  return exponent >= 0 && exponent <= 9 ? DIGIT[exponent] : undefined;
}

export function resistorBands(ohms: number, tolerancePercent: number): BandColour[] {
  if (!Number.isFinite(ohms) || ohms <= 0 || !TOLERANCE.has(tolerancePercent)) return [];
  const digits = tolerancePercent <= 2 ? 3 : 2;
  let exponent = Math.floor(Math.log10(ohms)) - (digits - 1);
  let mantissa = Math.round(ohms / 10 ** exponent);
  if (mantissa >= 10 ** digits) {
    mantissa = Math.round(mantissa / 10);
    exponent += 1;
  }
  const mult = multiplier(exponent);
  if (mult === undefined) return [];
  const bands: BandColour[] = [];
  const text = String(mantissa).padStart(digits, '0');
  for (const ch of text) bands.push(DIGIT[Number(ch)]!);
  bands.push(mult);
  const tol = TOLERANCE.get(tolerancePercent);
  if (tol !== null && tol !== undefined) bands.push(tol);
  return bands;
}

import type { Quantity } from '../trace/types.ts';
import { parseValue } from '../units/parse.ts';
import { formatValue } from '../units/format.ts';

/**
 * Marks a student's typed answer against the value the solver found (docs/01-PRD.md FR-L4 and FR-L5).
 *
 * The answer is read in engineering notation with or without its unit (`4.7k`, `4.7 kΩ`, `25m`), compared
 * within a tolerance, and, when it is wrong, checked for the mistakes students actually make: the wrong sign
 * and a slipped prefix. A hint never contains the expected value.
 */

export interface MarkInput {
  text: string;
  expected: Quantity;
  /** Largest relative error that counts as correct. Default 1%. */
  relTol?: number;
  /** Largest absolute error that counts as correct, for an expected value of zero. Default 1e-9. */
  absTol?: number;
}

export type Marking =
  | { status: 'unreadable'; message: string }
  | { status: 'correct'; value: number; message: string }
  | {
      status: 'incorrect';
      value: number;
      kind: 'sign' | 'prefix' | 'power-of-ten' | 'close' | 'wrong';
      message: string;
    };

export const DEFAULT_RELATIVE_TOLERANCE = 0.01;

export function markAnswer(input: MarkInput): Marking {
  const { expected } = input;
  const relTol = input.relTol ?? DEFAULT_RELATIVE_TOLERANCE;
  const absTol = input.absTol ?? 1e-9;
  const text = input.text.trim();
  const unitHint = expected.unit === '' ? '' : ` in ${expected.unit}`;
  if (text === '') return { status: 'unreadable', message: `Type your answer${unitHint}.` };

  const parsed = parseValue(text, expected.unit === '' ? {} : { unit: expected.unit });
  if (!parsed.ok) {
    return {
      status: 'unreadable',
      message: `Could not read "${text}" as a number${unitHint}. ${parsed.error}. Examples: 4.7k, 25m, 1e-3.`,
    };
  }
  const value = parsed.value;
  const tolerance = Math.max(relTol * Math.abs(expected.value), absTol);
  const error = Math.abs(value - expected.value);
  if (error <= tolerance) return { status: 'correct', value, message: 'Correct.' };

  const e = expected.value;
  if (e !== 0 && Math.abs(value + e) <= tolerance) {
    return {
      status: 'incorrect',
      value,
      kind: 'sign',
      message: 'The size is right but the sign is wrong. Check the direction or polarity.',
    };
  }
  if (e !== 0 && value !== 0 && Math.sign(value) === Math.sign(e)) {
    const exponent = Math.round(Math.log10(Math.abs(value / e)));
    if (exponent !== 0 && Math.abs(value / e / 10 ** exponent - 1) <= 2 * relTol + 1e-9) {
      const times =
        exponent > 0 ? `${10 ** exponent} times too large` : `${10 ** -exponent} times too small`;
      return exponent % 3 === 0
        ? {
            status: 'incorrect',
            value,
            kind: 'prefix',
            message: `The digits are right but the answer is ${times}. Check the prefix (m, k, M, µ).`,
          }
        : {
            status: 'incorrect',
            value,
            kind: 'power-of-ten',
            message: `The digits are right but the answer is ${times}. Check the decimal point.`,
          };
    }
    if (Math.abs(value / e - 1) <= 0.1) {
      return {
        status: 'incorrect',
        value,
        kind: 'close',
        message:
          'Close, but outside the tolerance. Check your rounding, or a value you carried from an earlier step.',
      };
    }
  }
  return {
    status: 'incorrect',
    value,
    kind: 'wrong',
    message: 'Not right yet. Check the method and the values you used.',
  };
}

/** The answer in the form a student would type it, for showing a solution. */
export function answerText(q: Quantity): string {
  return formatValue(q.value, q.unit);
}

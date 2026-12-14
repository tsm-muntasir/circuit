import { TOLERANCE, checkRelative, formatValue, makeReport, parseValue } from '@eee/circuit-engine';
import type { Step, VerificationCheck, VerificationReport } from '@eee/circuit-engine';

/**
 * Shared types and helpers of the calculator suite (docs/01-PRD.md section 5.8).
 *
 * A calculator takes its inputs as the text the user typed (so `4.7k` and `10 uF` work), and
 * returns numbers, the steps of the working, and a verification report. Every result is checked by
 * recomputing it another way: the inverse formula, a second identity, or the circuit engine.
 */

export type FieldKind = 'number' | 'choice' | 'text';

export interface FieldSpec {
  key: string;
  label: string;
  kind: FieldKind;
  /** Unit of a number field, for example `Ω`. Typing a prefix or the unit is accepted: `4.7k`, `4.7 kΩ`. */
  unit?: string;
  hint?: string;
  optional?: boolean;
  choices?: readonly { value: string; label: string }[];
  defaultValue?: string;
  /** Show the field only while another field has one of these values. */
  showWhen?: { key: string; in: readonly string[] };
  placeholder?: string;
  /** Show a text field as several lines. */
  multiline?: boolean;
}

export type CalcCategory = 'basic' | 'components' | 'ac' | 'power' | 'conversion';

export interface CalcOutput {
  key: string;
  label: string;
  value: number;
  unit: string;
  /** Display text, for example `4.7 kΩ`. Never fed back into a calculation. */
  text: string;
}

/** A result that is not a single number, for example the colour bands of a resistor. */
export interface CalcNote {
  label: string;
  text: string;
}

export interface CalcSuccess {
  ok: true;
  outputs: CalcOutput[];
  notes: CalcNote[];
  steps: Step[];
  verification: VerificationReport;
  warnings: string[];
}

export interface CalcFieldError {
  field?: string;
  message: string;
}

export interface CalcFailure {
  ok: false;
  errors: CalcFieldError[];
}

export type CalcResult = CalcSuccess | CalcFailure;

export interface Calculator {
  id: string;
  name: string;
  category: CalcCategory;
  summary: string;
  /** The formulas used, as display-mode LaTeX. */
  formulas: readonly string[];
  inputs: readonly FieldSpec[];
  calculate: (values: Readonly<Record<string, string>>) => CalcResult;
}

/** Units that are shown as plain numbers, because an SI prefix would mislead (`500 m°`, `800 m%`). */
const PLAIN_UNITS: ReadonlySet<string> = new Set(['', '°', '%', 'dB', 'dBm', 'dBV', 'ppm', '×']);

export function plainNumber(value: number, digits = 5): string {
  if (!Number.isFinite(value)) return value > 0 ? '∞' : value < 0 ? '-∞' : 'undefined';
  if (value === 0) return '0';
  const magnitude = Math.abs(value);
  return magnitude >= 1e7 || magnitude < 1e-3
    ? value.toExponential(digits - 1).replace(/\.?0+e/, 'e')
    : String(Number(value.toPrecision(digits)));
}

export function formatQuantity(value: number, unit: string): string {
  if (PLAIN_UNITS.has(unit))
    return unit === '' ? plainNumber(value) : `${plainNumber(value)} ${unit}`;
  return formatValue(value, unit);
}

export function out(key: string, label: string, value: number, unit: string): CalcOutput {
  return { key, label, value, unit, text: formatQuantity(value, unit) };
}

export function relativeError(a: number, b: number): number {
  const scale = Math.max(Math.abs(a), Math.abs(b));
  return scale === 0 ? 0 : Math.abs(a - b) / scale;
}

/** A check that two independently computed numbers agree. */
export function agree(
  id: string,
  label: string,
  a: number,
  b: number,
  tolerance: number = TOLERANCE.identity,
): VerificationCheck {
  return checkRelative(id, label, relativeError(a, b), tolerance);
}

export function success(parts: {
  outputs?: CalcOutput[];
  notes?: CalcNote[];
  steps?: Step[];
  checks: VerificationCheck[];
  warnings?: string[];
}): CalcSuccess {
  return {
    ok: true,
    outputs: parts.outputs ?? [],
    notes: parts.notes ?? [],
    steps: parts.steps ?? [],
    verification: makeReport(parts.checks),
    warnings: parts.warnings ?? [],
  };
}

export function failure(message: string, field?: string): CalcFailure {
  return { ok: false, errors: [{ ...(field !== undefined && { field }), message }] };
}

export function step(
  id: string,
  kind: Step['kind'],
  title: string,
  text: string,
  latex?: string[],
): Step {
  return { id, kind, title, text, ...(latex !== undefined && { latex }) };
}

export interface NumberRule {
  positive?: boolean;
  nonNegative?: boolean;
  min?: number;
  max?: number;
  integer?: boolean;
  /** Leave out (return `undefined`) when empty. Default is that an empty field is an error. */
  optional?: boolean;
}

/** Reads the typed values of one calculator and collects what is wrong with them. */
export class Reader {
  readonly errors: CalcFieldError[] = [];
  private readonly values: Readonly<Record<string, string>>;
  private readonly spec: readonly FieldSpec[];

  constructor(values: Readonly<Record<string, string>>, spec: readonly FieldSpec[]) {
    this.values = values;
    this.spec = spec;
  }

  private label(key: string): string {
    return this.spec.find((f) => f.key === key)?.label ?? key;
  }

  /**
   * What was typed. A field that was never given takes its default; a field that was cleared stays empty,
   * so a deliberate blank is reported and not quietly replaced.
   */
  raw(key: string): string {
    const typed = this.values[key];
    return typed === undefined
      ? (this.spec.find((f) => f.key === key)?.defaultValue ?? '')
      : typed.trim();
  }

  has(key: string): boolean {
    return this.raw(key) !== '';
  }

  fail(key: string | undefined, message: string): void {
    this.errors.push({ ...(key !== undefined && { field: key }), message });
  }

  number(key: string, unit = '', rule: NumberRule = {}): number | undefined {
    const text = this.raw(key);
    if (text === '') {
      if (rule.optional !== true) this.fail(key, `Enter ${this.label(key).toLowerCase()}.`);
      return undefined;
    }
    const parsed = parseValue(text, unit === '' || PLAIN_UNITS.has(unit) ? {} : { unit });
    if (!parsed.ok) {
      this.fail(key, `${this.label(key)}: ${parsed.error}.`);
      return undefined;
    }
    const v = parsed.value;
    const bad = (message: string): undefined => {
      this.fail(key, `${this.label(key)} ${message}.`);
      return undefined;
    };
    if (rule.integer === true && !Number.isInteger(v)) return bad('must be a whole number');
    if (rule.positive === true && !(v > 0)) return bad('must be above zero');
    if (rule.nonNegative === true && v < 0) return bad('must not be negative');
    if (rule.min !== undefined && v < rule.min) return bad(`must be at least ${rule.min}`);
    if (rule.max !== undefined && v > rule.max) return bad(`must be at most ${rule.max}`);
    return v;
  }

  /** A list of numbers separated by commas, semicolons, spaces or new lines. */
  list(
    key: string,
    unit = '',
    rule: NumberRule & { minCount?: number; maxCount?: number } = {},
  ): number[] | undefined {
    const text = this.raw(key);
    const parts = text.split(/[\s,;]+/).filter((p) => p !== '');
    const min = rule.minCount ?? 1;
    const max = rule.maxCount ?? 50;
    if (parts.length < min) {
      this.fail(
        key,
        `Enter at least ${min} value${min === 1 ? '' : 's'} for ${this.label(key).toLowerCase()}.`,
      );
      return undefined;
    }
    if (parts.length > max) {
      this.fail(key, `${this.label(key)} may have at most ${max} values.`);
      return undefined;
    }
    const values: number[] = [];
    for (const [index, part] of parts.entries()) {
      const parsed = parseValue(part, unit === '' ? {} : { unit });
      if (!parsed.ok) {
        this.fail(key, `${this.label(key)}, value ${index + 1}: ${parsed.error}.`);
        return undefined;
      }
      if (rule.positive === true && !(parsed.value > 0)) {
        this.fail(key, `${this.label(key)}, value ${index + 1} must be above zero.`);
        return undefined;
      }
      if (rule.nonNegative === true && parsed.value < 0) {
        this.fail(key, `${this.label(key)}, value ${index + 1} must not be negative.`);
        return undefined;
      }
      values.push(parsed.value);
    }
    return values;
  }

  choice<T extends string>(key: string, allowed: readonly T[]): T | undefined {
    const text = this.raw(key);
    if (!(allowed as readonly string[]).includes(text)) {
      this.fail(key, `Choose ${this.label(key).toLowerCase()}.`);
      return undefined;
    }
    return text as T;
  }

  failed(): CalcFailure | undefined {
    return this.errors.length > 0 ? { ok: false, errors: this.errors } : undefined;
  }
}

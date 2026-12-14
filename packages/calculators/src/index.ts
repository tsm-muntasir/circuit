/**
 * Public API of @eee/calculators. Twenty calculators as pure functions with metadata, each returning
 * its steps and a verification report. Inputs are the text a user types, so `4.7k` and `10 uF` work.
 */
import {
  complexNumbers,
  frequencyConversion,
  impedance,
  phasors,
  reactance,
  resonance,
  rlc,
} from './ac.ts';
import { colorCode, currentDivider, ohm, resistorCombination, voltageDivider } from './basic.ts';
import type { CalcCategory, Calculator } from './core.ts';
import { efficiency, powerFactor, threePhase, transformer } from './power.ts';
import { capacitorCalculator, decibel, inductorCalculator, timeConstant } from './storage.ts';

export type {
  CalcCategory,
  CalcFailure,
  CalcFieldError,
  CalcNote,
  CalcOutput,
  CalcResult,
  CalcSuccess,
  Calculator,
  FieldKind,
  FieldSpec,
} from './core.ts';
export { parseComplex } from './complexText.ts';
export { EXAMPLES } from './examples.ts';

export const CALCULATORS: readonly Calculator[] = [
  ohm,
  resistorCombination,
  voltageDivider,
  currentDivider,
  colorCode,
  reactance,
  impedance,
  resonance,
  rlc,
  timeConstant,
  capacitorCalculator,
  inductorCalculator,
  decibel,
  threePhase,
  transformer,
  powerFactor,
  efficiency,
  frequencyConversion,
  complexNumbers,
  phasors,
];

export const CATEGORY_LABELS: Record<CalcCategory, string> = {
  basic: 'Basic circuits',
  components: 'Components',
  ac: 'AC circuits',
  power: 'Power',
  conversion: 'Conversions',
};

export function findCalculator(id: string): Calculator | undefined {
  return CALCULATORS.find((c) => c.id === id);
}

/** The values a calculator's form starts with. */
export function defaultInputs(calculator: Calculator): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of calculator.inputs) {
    if (field.defaultValue !== undefined) values[field.key] = field.defaultValue;
  }
  return values;
}

/** Whether a field is shown, given the values typed so far. */
export function isFieldVisible(
  field: Calculator['inputs'][number],
  values: Readonly<Record<string, string>>,
  calculator: Calculator,
): boolean {
  if (field.showWhen === undefined) return true;
  const controller = calculator.inputs.find((f) => f.key === field.showWhen!.key);
  const current = (values[field.showWhen.key] ?? '').trim() || controller?.defaultValue || '';
  return field.showWhen.in.includes(current);
}

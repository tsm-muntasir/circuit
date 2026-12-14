import assert from 'node:assert/strict';
import type { CalcSuccess, Calculator } from './core.ts';

/** Run a calculator and require it to succeed and to be verified. */
export function solved(calculator: Calculator, values: Record<string, string>): CalcSuccess {
  const result = calculator.calculate(values);
  assert.equal(
    result.ok,
    true,
    result.ok ? '' : `${calculator.id}: ${result.errors.map((e) => e.message).join('; ')}`,
  );
  const success = result as CalcSuccess;
  assert.equal(
    success.verification.verified,
    true,
    `${calculator.id} was not verified: ${JSON.stringify(success.verification.checks.filter((c) => !c.passed))}`,
  );
  return success;
}

/** The numeric output with this key. */
export function valueOf(result: CalcSuccess, key: string): number {
  const found = result.outputs.find((o) => o.key === key);
  assert.ok(found, `no output "${key}" in ${result.outputs.map((o) => o.key).join(', ')}`);
  return found.value;
}

export function textOf(result: CalcSuccess, key: string): string {
  const found = result.outputs.find((o) => o.key === key);
  assert.ok(found, `no output "${key}"`);
  return found.text;
}

export function near(actual: number, expected: number, relative = 1e-9, label = ''): void {
  const scale = Math.max(Math.abs(expected), 1e-300);
  assert.ok(
    Math.abs(actual - expected) <= relative * scale,
    `${label} expected ${expected}, got ${actual}`,
  );
}

/** The error messages of a calculator that must fail. */
export function refused(calculator: Calculator, values: Record<string, string>): string[] {
  const result = calculator.calculate(values);
  assert.equal(result.ok, false, `${calculator.id} should have refused ${JSON.stringify(values)}`);
  return result.ok ? [] : result.errors.map((e) => e.message);
}

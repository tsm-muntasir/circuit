import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CALCULATORS, EXAMPLES, defaultInputs, findCalculator, isFieldVisible } from './index.ts';
import type { CalcSuccess } from './index.ts';

describe('the calculator suite', () => {
  it('has twenty calculators with unique ids and an example for each', () => {
    assert.equal(CALCULATORS.length, 20);
    const ids = CALCULATORS.map((c) => c.id);
    assert.equal(new Set(ids).size, 20);
    assert.deepEqual([...Object.keys(EXAMPLES)].sort(), [...ids].sort());
  });

  it('every example gives a verified result with steps and no failed check', () => {
    for (const calculator of CALCULATORS) {
      const result = calculator.calculate(EXAMPLES[calculator.id]!);
      assert.equal(
        result.ok,
        true,
        `${calculator.id}: ${result.ok ? '' : result.errors.map((e) => e.message).join('; ')}`,
      );
      const success = result as CalcSuccess;
      assert.equal(
        success.verification.verified,
        true,
        `${calculator.id}: ${JSON.stringify(success.verification.checks.filter((c) => !c.passed))}`,
      );
      assert.ok(success.verification.checks.length >= 1, `${calculator.id} has no checks`);
      assert.ok(success.steps.length >= 1, `${calculator.id} has no steps`);
      assert.ok(
        success.outputs.length + success.notes.length >= 1,
        `${calculator.id} has no output`,
      );
    }
  });

  it('every output is a finite number with display text, and keys are unique within a result', () => {
    for (const calculator of CALCULATORS) {
      const success = calculator.calculate(EXAMPLES[calculator.id]!) as CalcSuccess;
      const keys = success.outputs.map((o) => o.key);
      assert.equal(new Set(keys).size, keys.length, `${calculator.id} repeats an output key`);
      for (const output of success.outputs) {
        assert.ok(
          Number.isFinite(output.value),
          `${calculator.id}.${output.key} is ${output.value}`,
        );
        assert.ok(
          output.text !== '' && !output.text.includes('NaN') && !output.text.includes('undefined'),
          `${calculator.id}.${output.key}: ${output.text}`,
        );
      }
    }
  });

  it('every calculator describes its inputs and formulas, and its field keys are unique', () => {
    for (const calculator of CALCULATORS) {
      assert.ok(calculator.name !== '' && calculator.summary !== '', calculator.id);
      assert.ok(calculator.formulas.length >= 1, `${calculator.id} has no formulas`);
      const keys = calculator.inputs.map((f) => f.key);
      assert.equal(new Set(keys).size, keys.length, `${calculator.id} repeats a field key`);
      for (const field of calculator.inputs) {
        if (field.kind === 'choice') {
          assert.ok(
            (field.choices?.length ?? 0) >= 2,
            `${calculator.id}.${field.key} has no choices`,
          );
          if (field.defaultValue !== undefined) {
            assert.ok(
              field.choices!.some((c) => c.value === field.defaultValue),
              `${calculator.id}.${field.key} default is not a choice`,
            );
          }
        }
        if (field.showWhen !== undefined) {
          assert.ok(
            calculator.inputs.some((f) => f.key === field.showWhen!.key),
            `${calculator.id}.${field.key} depends on a missing field`,
          );
        }
      }
    }
  });

  it('refuses empty and garbage input without throwing, whatever the calculator', () => {
    const garbage = ['', 'abc', '-1', '0', '1e999', '∞', 'NaN', '1/0'];
    for (const calculator of CALCULATORS) {
      for (const text of garbage) {
        const values = Object.fromEntries(
          calculator.inputs.filter((f) => f.kind !== 'choice').map((f) => [f.key, text]),
        );
        const result = calculator.calculate({ ...defaultInputs(calculator), ...values });
        if (result.ok) {
          assert.equal(
            result.outputs.every((o) => Number.isFinite(o.value)),
            true,
            `${calculator.id} with "${text}" returned a non-finite number`,
          );
        } else {
          assert.ok(
            result.errors.length >= 1 && result.errors.every((e) => e.message !== ''),
            calculator.id,
          );
        }
      }
      const blank = calculator.calculate({});
      assert.equal(typeof blank.ok, 'boolean');
    }
  });

  it('finds a calculator by id, and shows a field only while its controlling choice matches', () => {
    assert.equal(findCalculator('ohm')?.name, "Ohm's law and power");
    assert.equal(findCalculator('nope'), undefined);
    const capacitor = findCalculator('capacitor')!;
    const area = capacitor.inputs.find((f) => f.key === 'area')!;
    assert.equal(isFieldVisible(area, { mode: 'physical' }, capacitor), true);
    assert.equal(isFieldVisible(area, { mode: 'combine' }, capacitor), false);
    assert.equal(isFieldVisible(area, {}, capacitor), false);
    const mode = capacitor.inputs.find((f) => f.key === 'mode')!;
    assert.equal(isFieldVisible(mode, {}, capacitor), true);
  });

  it('a cleared field is reported, not silently replaced by its default', () => {
    const result = findCalculator('reactance')!.calculate({ frequency: '', inductance: '1m' });
    assert.equal(result.ok, false);
  });
});

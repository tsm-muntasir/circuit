import { isFieldVisible } from '@eee/calculators';
import type { CalcFieldError, Calculator, FieldSpec } from '@eee/calculators';
import { useId } from 'react';

interface CalculatorFormProps {
  calculator: Calculator;
  values: Readonly<Record<string, string>>;
  errors: readonly CalcFieldError[];
  onChange: (key: string, value: string) => void;
  onCalculate: () => void;
  onExample: () => void;
}

/** The inputs of one calculator. Fields appear and disappear as the choices that control them change. */
export function CalculatorForm({
  calculator,
  values,
  errors,
  onChange,
  onCalculate,
  onExample,
}: CalculatorFormProps) {
  const baseId = useId();
  const visible = calculator.inputs.filter((field) => isFieldVisible(field, values, calculator));

  const renderField = (field: FieldSpec) => {
    const id = `${baseId}-${field.key}`;
    const fieldErrors = errors.filter((e) => e.field === field.key);
    const invalid = fieldErrors.length > 0;
    const describedBy =
      [field.hint !== undefined ? `${id}-hint` : '', invalid ? `${id}-error` : '']
        .filter((x) => x !== '')
        .join(' ') || undefined;
    const value = values[field.key] ?? '';

    let control;
    if (field.kind === 'choice') {
      control = (
        <select
          id={id}
          className={`form-select form-select-sm${invalid ? ' is-invalid' : ''}`}
          value={value}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          onChange={(event) => onChange(field.key, event.target.value)}
        >
          {field.choices?.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
      );
    } else if (field.multiline === true) {
      control = (
        <textarea
          id={id}
          className={`form-control form-control-sm mono${invalid ? ' is-invalid' : ''}`}
          rows={3}
          value={value}
          placeholder={field.placeholder}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          onChange={(event) => onChange(field.key, event.target.value)}
        />
      );
    } else {
      control = (
        <div className="input-group input-group-sm">
          <input
            id={id}
            className={`form-control mono${invalid ? ' is-invalid' : ''}`}
            value={value}
            placeholder={field.placeholder}
            autoComplete="off"
            inputMode={field.kind === 'number' ? 'decimal' : undefined}
            aria-describedby={describedBy}
            aria-invalid={invalid}
            onChange={(event) => onChange(field.key, event.target.value)}
          />
          {field.unit !== undefined && field.unit !== '' && (
            <span className="input-group-text">{field.unit}</span>
          )}
        </div>
      );
    }

    return (
      <div className="mb-2" key={field.key}>
        <label className="form-label small mb-1" htmlFor={id}>
          {field.label}
          {field.optional === true && <span className="text-secondary"> (optional)</span>}
        </label>
        {control}
        {field.hint !== undefined && (
          <div id={`${id}-hint`} className="form-text">
            {field.hint}
          </div>
        )}
        {invalid && (
          <div id={`${id}-error`} className="invalid-feedback d-block">
            {fieldErrors.map((e) => e.message).join(' ')}
          </div>
        )}
      </div>
    );
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onCalculate();
      }}
      noValidate
    >
      {visible.map(renderField)}
      <div className="d-flex gap-2 mt-3">
        <button type="submit" className="btn btn-primary btn-sm">
          <i className="bi bi-calculator" aria-hidden="true" /> Calculate
        </button>
        <button type="button" className="btn btn-outline-secondary btn-sm" onClick={onExample}>
          Try an example
        </button>
      </div>
    </form>
  );
}

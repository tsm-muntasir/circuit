import { formatValue, parseValue } from '@eee/circuit-engine';
import { useEffect, useId, useState } from 'react';
import { useT } from '../../../i18n';

/** A number typed in engineering notation (4.7k, 10u), kept as text until the field is left. */
export function NumberField({
  label,
  unit,
  value,
  onCommit,
  error,
  plain,
}: {
  label: string;
  unit: string;
  value: number;
  onCommit: (value: number) => string | undefined;
  error?: string | undefined;
  /** Show the number as it is, without an engineering prefix (millimetres). */
  plain?: boolean;
}) {
  const t = useT();
  const id = useId();
  const shown =
    plain === true
      ? String(Math.round(value * 100) / 100)
      : formatValue(value, '', { digits: 6 }).replace(' ', '');
  const [text, setText] = useState(shown);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  useEffect(() => {
    setText(shown);
    setProblem(undefined);
  }, [shown]);

  const commit = (): void => {
    if (text === shown) return;
    const parsed = parseValue(text, unit === '' ? {} : { unit });
    if (!parsed.ok) {
      setProblem(t('vlab.props.notNumber'));
      setText(shown);
      return;
    }
    const message = onCommit(parsed.value);
    if (message !== undefined) {
      setProblem(message);
      setText(shown);
    } else setProblem(undefined);
  };

  const shownError = problem ?? error;
  return (
    <div className="mb-2">
      <label className="form-label small" htmlFor={id}>
        {label}
        {unit !== '' && <span className="text-secondary"> ({unit})</span>}
      </label>
      <input
        id={id}
        className={`form-control form-control-sm mono${shownError === undefined ? '' : ' is-invalid'}`}
        value={text}
        inputMode="text"
        autoComplete="off"
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') {
            setText(shown);
            setProblem(undefined);
            event.currentTarget.blur();
          }
        }}
        aria-describedby={shownError === undefined ? undefined : `${id}-error`}
      />
      {shownError !== undefined && (
        <div id={`${id}-error`} className="invalid-feedback">
          {shownError}
        </div>
      )}
    </div>
  );
}

export function TextField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => string | undefined;
}) {
  const id = useId();
  const [text, setText] = useState(value);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  useEffect(() => {
    setText(value);
    setProblem(undefined);
  }, [value]);
  const commit = (): void => {
    if (text === value) return;
    const message = onCommit(text);
    if (message !== undefined) {
      setProblem(message);
      setText(value);
    } else setProblem(undefined);
  };
  return (
    <div className="mb-2">
      <label className="form-label small" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className={`form-control form-control-sm${problem === undefined ? '' : ' is-invalid'}`}
        value={text}
        autoComplete="off"
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
        aria-describedby={problem === undefined ? undefined : `${id}-error`}
      />
      {problem !== undefined && (
        <div id={`${id}-error`} className="invalid-feedback">
          {problem}
        </div>
      )}
    </div>
  );
}

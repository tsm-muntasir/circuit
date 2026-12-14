import { useId, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { ApiError, errorMessage } from '../../../services/apiClient';

export interface AuthField {
  name: string;
  label: string;
  type: 'email' | 'password' | 'text';
  autoComplete: string;
  hint?: string;
}

interface AuthFormProps {
  title: string;
  /** A line of explanation under the title. */
  intro?: string;
  submitLabel: string;
  fields: readonly AuthField[];
  /** Throws an ApiError with field errors on a 422. */
  onSubmit: (values: Record<string, string>) => Promise<void>;
  footer: ReactNode;
  /** Checks done in the browser before sending: field name to message. */
  validate?: (values: Record<string, string>) => Record<string, string>;
}

/** A sign-in or registration form. Server field errors appear under their field; other errors above the button. */
export function AuthForm({
  title,
  intro,
  submitLabel,
  fields,
  onSubmit,
  footer,
  validate,
}: AuthFormProps) {
  const baseId = useId();
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((f) => [f.name, ''])),
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const local = validate?.(values) ?? {};
    setFieldErrors(local);
    setError(null);
    if (Object.keys(local).length > 0) return;
    setBusy(true);
    try {
      await onSubmit(values);
    } catch (caught) {
      if (
        caught instanceof ApiError &&
        caught.status === 422 &&
        caught.problem?.errors !== undefined
      ) {
        setFieldErrors(Object.fromEntries(caught.problem.errors.map((e) => [e.path, e.message])));
      } else {
        setError(errorMessage(caught));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel auth" aria-labelledby={`${baseId}-title`}>
      <h1 id={`${baseId}-title`} className="h4 mb-3">
        {title}
      </h1>
      {intro !== undefined && <p className="small text-secondary">{intro}</p>}
      <form onSubmit={(event) => void submit(event)} noValidate>
        {fields.map((field) => {
          const id = `${baseId}-${field.name}`;
          const message = fieldErrors[field.name];
          return (
            <div className="mb-3" key={field.name}>
              <label className="form-label" htmlFor={id}>
                {field.label}
              </label>
              <input
                id={id}
                name={field.name}
                type={field.type}
                autoComplete={field.autoComplete}
                className={`form-control${message !== undefined ? ' is-invalid' : ''}`}
                value={values[field.name] ?? ''}
                aria-invalid={message !== undefined}
                aria-describedby={
                  [
                    field.hint !== undefined ? `${id}-hint` : '',
                    message !== undefined ? `${id}-error` : '',
                  ]
                    .filter(Boolean)
                    .join(' ') || undefined
                }
                onChange={(event) => setValues((v) => ({ ...v, [field.name]: event.target.value }))}
              />
              {field.hint !== undefined && (
                <div id={`${id}-hint`} className="form-text">
                  {field.hint}
                </div>
              )}
              {message !== undefined && (
                <div id={`${id}-error`} className="invalid-feedback d-block">
                  {message}
                </div>
              )}
            </div>
          );
        })}
        {error !== null && (
          <div className="alert alert-danger py-2" role="alert">
            {error}
          </div>
        )}
        <button type="submit" className="btn btn-primary w-100" disabled={busy}>
          {busy && <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />}
          {submitLabel}
        </button>
      </form>
      <div className="mt-3 small">{footer}</div>
    </section>
  );
}

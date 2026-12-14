import { type FormEvent, type ReactElement, useCallback, useId, useRef, useState } from 'react';
import Modal from 'react-bootstrap/Modal';
import { useT } from '../../i18n';

export interface TextPromptOptions {
  /** The dialog's heading, for example "New project". */
  title: string;
  /** The field's label, for example "Project name". */
  label: string;
  initial?: string;
  /** The confirm button's text. */
  submitLabel?: string;
  /** Whether an empty answer is refused. Defaults to true. */
  required?: boolean;
  maxLength?: number;
  hint?: string;
}

interface Open extends TextPromptOptions {
  resolve: (value: string | null) => void;
}

/**
 * A text question in a modal dialog, in place of `window.prompt`. Unlike the browser's prompt it checks the
 * answer in place (empty, too long) with the message tied to the field, matches the app's theme, and cannot
 * be switched off by the browser's "stop this page asking" option.
 *
 * Focus moves to the field when the dialog opens, stays in the dialog while it is open (react-bootstrap's
 * Modal), and returns to the button that opened it. Escape and Cancel answer null. The answer is trimmed.
 *
 *   const [ask, dialog] = useTextPrompt();
 *   const name = await ask({ title: 'New folder', label: 'Folder name', maxLength: 80 });
 *   ...
 *   return <>{...}{dialog}</>;
 */
export function useTextPrompt(): [
  ask: (options: TextPromptOptions) => Promise<string | null>,
  dialog: ReactElement | null,
] {
  const [open, setOpen] = useState<Open | null>(null);

  const ask = useCallback(
    (options: TextPromptOptions) =>
      new Promise<string | null>((resolve) => {
        setOpen({ ...options, resolve });
      }),
    [],
  );

  const finish = (value: string | null): void => {
    open?.resolve(value);
    setOpen(null);
  };

  const dialog =
    open === null ? null : <TextPromptDialog key={open.title} {...open} onDone={finish} />;
  return [ask, dialog];
}

function TextPromptDialog({
  title,
  label,
  initial = '',
  submitLabel,
  required = true,
  maxLength,
  hint,
  onDone,
}: TextPromptOptions & { onDone: (value: string | null) => void }) {
  const t = useT();
  const baseId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const trimmed = value.trim();
    if (required && trimmed === '') {
      setError(t('prompt.empty', { label }));
      input.current?.focus();
      return;
    }
    if (maxLength !== undefined && trimmed.length > maxLength) {
      setError(t('prompt.tooLong', { max: maxLength }));
      input.current?.focus();
      return;
    }
    onDone(trimmed);
  };

  const describedBy =
    [hint !== undefined && `${baseId}-hint`, error !== null && `${baseId}-error`]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <Modal
      show
      onHide={() => onDone(null)}
      aria-labelledby={`${baseId}-title`}
      centered
      animation={false}
      // The field takes focus instead of the dialog itself.
      autoFocus={false}
      onShow={() => {
        input.current?.focus();
        input.current?.select();
      }}
    >
      <form onSubmit={submit} noValidate>
        <Modal.Header closeButton closeLabel={t('prompt.cancel')}>
          <Modal.Title id={`${baseId}-title`} as="h2" className="h5">
            {title}
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <label className="form-label" htmlFor={`${baseId}-field`}>
            {label}
          </label>
          <input
            ref={input}
            id={`${baseId}-field`}
            className={`form-control${error !== null ? ' is-invalid' : ''}`}
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setError(null);
            }}
            aria-invalid={error !== null}
            aria-describedby={describedBy}
            autoComplete="off"
          />
          {hint !== undefined && (
            <div id={`${baseId}-hint`} className="form-text">
              {hint}
            </div>
          )}
          {error !== null && (
            <div id={`${baseId}-error`} className="invalid-feedback d-block" role="alert">
              {error}
            </div>
          )}
        </Modal.Body>
        <Modal.Footer>
          <button type="button" className="btn btn-outline-secondary" onClick={() => onDone(null)}>
            {t('prompt.cancel')}
          </button>
          <button type="submit" className="btn btn-primary">
            {submitLabel ?? t('prompt.ok')}
          </button>
        </Modal.Footer>
      </form>
    </Modal>
  );
}

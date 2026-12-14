import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { type TextPromptOptions, useTextPrompt } from './TextPrompt';

/** A button that asks, and shows the answer it got. */
function Asker(options: Partial<TextPromptOptions>) {
  const [ask, dialog] = useTextPrompt();
  const [answer, setAnswer] = useState<string>('none yet');
  return (
    <>
      <button
        type="button"
        onClick={() =>
          void ask({ title: 'New folder', label: 'Folder name', ...options }).then((value) =>
            setAnswer(value === null ? 'cancelled' : `got "${value}"`),
          )
        }
      >
        Ask
      </button>
      <output>{answer}</output>
      {dialog}
    </>
  );
}

const open = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
  return screen.getByRole('dialog', { name: 'New folder' });
};

describe('useTextPrompt', () => {
  it('opens a labelled dialog with the field focused and the initial text in it', () => {
    render(<Asker initial="Lab 1" />);
    const dialog = open();
    const field = within(dialog).getByLabelText('Folder name');
    expect(field).toHaveValue('Lab 1');
    expect(field).toHaveFocus();
  });

  it('answers with the trimmed text when submitted', async () => {
    render(<Asker submitLabel="Create" />);
    const dialog = open();
    fireEvent.change(within(dialog).getByLabelText('Folder name'), {
      target: { value: '  Filters  ' },
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    });
    expect(screen.getByText('got "Filters"')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('answers null on Cancel, on the close button and on Escape', async () => {
    render(<Asker />);
    for (const close of [
      // The header's close button and the footer's Cancel button.
      (d: HTMLElement) => fireEvent.click(within(d).getAllByRole('button', { name: 'Cancel' })[0]!),
      (d: HTMLElement) => fireEvent.click(within(d).getAllByRole('button', { name: 'Cancel' })[1]!),
      // react-bootstrap recognises Escape by its code, as a real keyboard sends it.
      (d: HTMLElement) => fireEvent.keyDown(d, { key: 'Escape', code: 'Escape', keyCode: 27 }),
    ]) {
      const dialog = open();
      await act(async () => close(dialog));
      expect(screen.getByText('cancelled')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    }
  });

  it('refuses an empty answer with a message tied to the field, and stays open', () => {
    render(<Asker />);
    const dialog = open();
    fireEvent.change(within(dialog).getByLabelText('Folder name'), { target: { value: '   ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    const field = within(dialog).getByLabelText('Folder name');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription('Folder name cannot be empty.');
    expect(screen.getByText('none yet')).toBeInTheDocument();
  });

  it('accepts an empty answer when the field is optional', async () => {
    render(<Asker required={false} />);
    const dialog = open();
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    });
    expect(screen.getByText('got ""')).toBeInTheDocument();
  });

  it('refuses an answer over the length limit', () => {
    render(<Asker maxLength={5} hint="Short names read best." />);
    const dialog = open();
    const field = within(dialog).getByLabelText('Folder name');
    fireEvent.change(field, { target: { value: 'Too long' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    expect(field).toHaveAccessibleDescription('Short names read best. Use at most 5 characters.');
    // Typing again clears the message.
    fireEvent.change(field, { target: { value: 'Short' } });
    expect(field).toHaveAttribute('aria-invalid', 'false');
  });
});

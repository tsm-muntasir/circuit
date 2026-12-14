import type { TextPromptOptions } from '../../components/common/TextPrompt';

/** Asking for a version's optional name, from My Projects and from the designer. */
export const VERSION_PROMPT: TextPromptOptions = {
  title: 'Keep a version',
  label: 'Version name (optional)',
  submitLabel: 'Keep',
  required: false,
  maxLength: 120,
};

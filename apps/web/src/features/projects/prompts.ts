import type { MessageKey } from '../../i18n';
import type { Translator } from '../../i18n/translator';
import type { TextPromptOptions } from '../../components/common/TextPrompt';

/** Asking for a version's optional name, from My Projects and from the designer. */
export const versionPrompt = (t: Translator<MessageKey>['t']): TextPromptOptions => ({
  title: t('projects.version.title'),
  label: t('projects.version.label'),
  submitLabel: t('projects.version.submit'),
  required: false,
  maxLength: 120,
});

import { entryOfPart } from '@eee/lab-core';
import type { PlacedPart } from '@eee/lab-core';
import { useT } from '../../../i18n';
import { EntryDatasheet } from './EntryDatasheet';

/** The data sheet of a part on the bench: the library's entry for it, behind a heading in the properties. */
export function DataSheet({ part }: { part: PlacedPart }) {
  const t = useT();
  const entry = entryOfPart(part.type, part.params);
  if (entry === undefined) return null;
  return (
    <details className="vlab-datasheet mb-2">
      <summary className="small">{t('vlab.sheet.title', { name: entry.name })}</summary>
      <EntryDatasheet entry={entry} />
    </details>
  );
}

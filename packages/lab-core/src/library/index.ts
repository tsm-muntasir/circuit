import { objectDef } from '../catalogue.ts';
import type { ObjectType } from '../catalogue.ts';
import { ENTRIES } from './data.ts';
import type { LibraryEntry, LibraryFilter, LibraryGroup } from './types.ts';

export * from './types.ts';
export { ENTRIES as LIBRARY } from './data.ts';

const BY_ID = new Map<string, LibraryEntry>(ENTRIES.map((e) => [e.id, e]));

export const libraryEntry = (id: string): LibraryEntry | undefined => BY_ID.get(id);

/**
 * What a name placed on the bench means: a library entry (an LM741), or a type of the catalogue itself. The settings the
 * entry chooses come with it. Nothing else is a part.
 */
export function resolvePlaceable(
  id: string,
): { type: ObjectType; preset: Readonly<Record<string, number | string | boolean>> } | undefined {
  const entry = BY_ID.get(id);
  if (entry !== undefined) return { type: entry.type, preset: entry.preset };
  const def = objectDef(id);
  return def === undefined ? undefined : { type: def.type, preset: {} };
}

/** The library entry that a part on the bench is: the one of its type whose settings it has. */
export function entryOfPart(
  type: string,
  params: Readonly<Record<string, number | string | boolean>>,
): LibraryEntry | undefined {
  const candidates = ENTRIES.filter((e) => e.type === type);
  const matches = candidates.filter((e) =>
    Object.entries(e.preset).every(([key, value]) => params[key] === value),
  );
  // The most specific entry: the one that fixes the most settings.
  return matches.sort((a, b) => Object.keys(b.preset).length - Object.keys(a.preset).length)[0];
}

const norm = (s: string): string => s.toLowerCase().replace(/[\s_-]+/g, '');

/** The words a search is made against. */
const haystack = (e: LibraryEntry): string[] =>
  [e.id, e.name, e.summary, e.package, ...e.tags, ...e.pins.map((p) => p.name)].map(norm);

/**
 * Whether an entry matches a query. Each word of the query has to be found, in the name, the part number, the tags, the
 * summary, the package or a pin name, so "op amp 741" finds the LM741 and "dip 14" finds the 14-pin logic.
 */
export function matches(entry: LibraryEntry, query: string): boolean {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .map((w) => norm(w))
    .filter((w) => w !== '');
  if (words.length === 0) return true;
  const text = haystack(entry);
  return words.every((w) => text.some((t) => t.includes(w)));
}

/** How well an entry matches, for ordering: a name that starts with the query first. */
function rank(entry: LibraryEntry, query: string): number {
  const q = norm(query);
  if (q === '') return 0;
  const id = norm(entry.id);
  const name = norm(entry.name);
  if (id === q || name === q) return 0;
  if (id.startsWith(q) || name.startsWith(q)) return 1;
  if (name.includes(q) || id.includes(q)) return 2;
  return 3;
}

export function searchLibrary(
  filter: LibraryFilter = {},
  canFail: (entry: LibraryEntry) => boolean = () => false,
): LibraryEntry[] {
  const query = filter.query ?? '';
  return ENTRIES.filter((e) => {
    if (filter.ids !== undefined && !filter.ids.includes(e.id)) return false;
    if (filter.groups !== undefined && filter.groups.length > 0 && !filter.groups.includes(e.group))
      return false;
    if (
      filter.fidelity !== undefined &&
      filter.fidelity.length > 0 &&
      !filter.fidelity.includes(e.model.fidelity)
    )
      return false;
    if (filter.completeness !== undefined && e.completeness !== filter.completeness) return false;
    if (filter.canFail === true && !canFail(e)) return false;
    return matches(e, query);
  })
    .map((e, index) => ({ e, index, r: rank(e, query) }))
    .sort((a, b) => a.r - b.r || a.index - b.index)
    .map((x) => x.e);
}

export function groupLibrary(entries: readonly LibraryEntry[]): [LibraryGroup, LibraryEntry[]][] {
  const out = new Map<LibraryGroup, LibraryEntry[]>();
  for (const e of entries) out.set(e.group, [...(out.get(e.group) ?? []), e]);
  return [...out];
}

/**
 * What a person keeps in the library browser: the entries they starred, and the ones they used last. Read from browser
 * storage, which is outside our control, so everything is validated: only strings of a sane length, no more than a limit
 * of them, each once.
 */

export interface LibraryPrefs {
  favourites: string[];
  recent: string[];
}

export const MAX_FAVOURITES = 100;
export const MAX_RECENT = 12;
const MAX_ID = 40;

export const EMPTY_PREFS: LibraryPrefs = { favourites: [], recent: [] };

const clean = (value: unknown, limit: number, known: (id: string) => boolean): string[] => {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || item.length === 0 || item.length > MAX_ID) continue;
    if (!known(item) || out.includes(item)) continue;
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
};

export function parsePrefs(raw: unknown, known: (id: string) => boolean): LibraryPrefs {
  if (typeof raw !== 'object' || raw === null) return EMPTY_PREFS;
  const r = raw as Record<string, unknown>;
  return {
    favourites: clean(r['favourites'], MAX_FAVOURITES, known),
    recent: clean(r['recent'], MAX_RECENT, known),
  };
}

export function toggleFavourite(prefs: LibraryPrefs, id: string): LibraryPrefs {
  const has = prefs.favourites.includes(id);
  const favourites = has
    ? prefs.favourites.filter((f) => f !== id)
    : [...prefs.favourites, id].slice(-MAX_FAVOURITES);
  return { ...prefs, favourites };
}

/** The entry just used goes to the front; it is in the list once, and the list is kept short. */
export function pushRecent(prefs: LibraryPrefs, id: string): LibraryPrefs {
  return { ...prefs, recent: [id, ...prefs.recent.filter((r) => r !== id)].slice(0, MAX_RECENT) };
}

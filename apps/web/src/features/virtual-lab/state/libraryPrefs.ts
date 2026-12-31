import { EMPTY_PREFS, libraryEntry, parsePrefs, pushRecent, toggleFavourite } from '@eee/lab-core';
import type { LibraryPrefs } from '@eee/lab-core';
import { create } from 'zustand';

/** The stars and the recent components of the library browser, kept in this browser. */
export const LIBRARY_PREFS_KEY = 'eee.vlab.library.v1';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function storage(): StorageLike | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

export function loadPrefs(from: StorageLike | undefined = storage()): LibraryPrefs {
  if (from === undefined) return EMPTY_PREFS;
  try {
    const raw = from.getItem(LIBRARY_PREFS_KEY);
    return raw === null
      ? EMPTY_PREFS
      : parsePrefs(JSON.parse(raw) as unknown, (id) => libraryEntry(id) !== undefined);
  } catch {
    return EMPTY_PREFS;
  }
}

function save(prefs: LibraryPrefs): void {
  try {
    storage()?.setItem(LIBRARY_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Storage that is full or refused: the stars last for this visit only.
  }
}

interface PrefsState {
  prefs: LibraryPrefs;
  toggleFavourite: (id: string) => void;
  /** Note that a component was put on the bench. */
  used: (id: string) => void;
  reload: () => void;
}

export const useLibraryPrefs = create<PrefsState>()((set, get) => ({
  prefs: loadPrefs(),
  toggleFavourite: (id) => {
    const prefs = toggleFavourite(get().prefs, id);
    save(prefs);
    set({ prefs });
  },
  used: (id) => {
    if (libraryEntry(id) === undefined) return;
    const prefs = pushRecent(get().prefs, id);
    save(prefs);
    set({ prefs });
  },
  reload: () => set({ prefs: loadPrefs() }),
}));

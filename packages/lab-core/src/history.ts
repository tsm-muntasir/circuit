/**
 * Undo and redo for any immutable value. Pure: the time is passed in, so a test can control it.
 *
 * `group` merges steps that belong to one gesture (turning a knob, nudging with the arrow keys): a step with the same
 * group as the last one, made within `window` milliseconds of it, replaces the present instead of adding an entry.
 */
export interface History<T> {
  past: readonly T[];
  present: T;
  future: readonly T[];
  last: { group: string; at: number } | null;
}

export const HISTORY_LIMIT = 200;
export const GROUP_WINDOW_MS = 800;

export function createHistory<T>(present: T): History<T> {
  return { past: [], present, future: [], last: null };
}

export function commit<T>(
  history: History<T>,
  next: T,
  options: { group?: string; now?: number } = {},
): History<T> {
  if (Object.is(next, history.present)) return history;
  const now = options.now ?? 0;
  const { group } = options;
  const merge =
    group !== undefined &&
    history.last !== null &&
    history.last.group === group &&
    now - history.last.at <= GROUP_WINDOW_MS;
  const past = merge ? history.past : [...history.past, history.present].slice(-HISTORY_LIMIT);
  return {
    past,
    present: next,
    future: [],
    last: group === undefined ? null : { group, at: now },
  };
}

export const canUndo = <T>(h: History<T>): boolean => h.past.length > 0;
export const canRedo = <T>(h: History<T>): boolean => h.future.length > 0;

export function undo<T>(h: History<T>): History<T> {
  const previous = h.past[h.past.length - 1];
  if (previous === undefined) return h;
  return {
    past: h.past.slice(0, -1),
    present: previous,
    future: [h.present, ...h.future],
    last: null,
  };
}

export function redo<T>(h: History<T>): History<T> {
  const next = h.future[0];
  if (next === undefined) return h;
  return { past: [...h.past, h.present], present: next, future: h.future.slice(1), last: null };
}

/** Replace the present without recording a step: loading a saved bench is not something to undo. */
export function reset<T>(present: T): History<T> {
  return createHistory(present);
}

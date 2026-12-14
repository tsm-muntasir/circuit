import {
  deleteItems,
  extractClipboard,
  flipComponents,
  moveItems,
  pasteClipboard,
  rotateComponents,
} from './commands.ts';
import type { Clipboard, Edit, Selection } from './commands.ts';
import { commit, createHistory, redo, undo } from './history.ts';
import type { History } from './history.ts';
import type { SchematicDocument } from './types.ts';

/**
 * Everything the editor needs apart from drawing: the document with its undo history, what
 * is selected, and the clipboard. All functions are pure and return a new session, so the
 * UI store can be a thin wrapper and the behaviour can be tested without a browser.
 */
export type SelectionSet = Required<Selection>;

export interface EditorSession {
  history: History<SchematicDocument>;
  selection: SelectionSet;
  clipboard: Clipboard | null;
  /** How many times the current clipboard was pasted. Each paste shifts further, so copies cascade. */
  pasteCount: number;
  /** Message from the last rejected edit, for the status bar. Cleared by the next successful one. */
  error: string | null;
}

export const EMPTY_SELECTION: SelectionSet = {
  componentIds: [],
  junctionIds: [],
  wireIds: [],
  netLabelIds: [],
};

export function createSession(doc: SchematicDocument): EditorSession {
  return {
    history: createHistory(doc),
    selection: EMPTY_SELECTION,
    clipboard: null,
    pasteCount: 0,
    error: null,
  };
}

export function currentDocument(session: EditorSession): SchematicDocument {
  return session.history.present;
}

export function isSelectionEmpty(selection: SelectionSet): boolean {
  return (
    selection.componentIds.length === 0 &&
    selection.junctionIds.length === 0 &&
    selection.wireIds.length === 0 &&
    selection.netLabelIds.length === 0
  );
}

/** Drop ids that no longer exist, so a deleted or undone item cannot stay selected. */
export function sanitiseSelection(doc: SchematicDocument, selection: Selection): SelectionSet {
  return {
    componentIds: (selection.componentIds ?? []).filter((id) => id in doc.components),
    junctionIds: (selection.junctionIds ?? []).filter((id) => id in doc.junctions),
    wireIds: (selection.wireIds ?? []).filter((id) => id in doc.wires),
    netLabelIds: (selection.netLabelIds ?? []).filter((id) => id in doc.netLabels),
  };
}

export function select(session: EditorSession, selection: Selection): EditorSession {
  return { ...session, selection: sanitiseSelection(currentDocument(session), selection) };
}

/** Add or remove one item (shift-click). */
export function toggleSelected(
  session: EditorSession,
  kind: keyof SelectionSet,
  id: string,
): EditorSession {
  const current = session.selection[kind];
  const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
  return select(session, { ...session.selection, [kind]: next });
}

/**
 * Apply an edit result. On success the new document becomes one undo step. On failure
 * nothing changes except the error message.
 */
export function applyEdit(
  session: EditorSession,
  edit: Edit<object>,
  selectAfter?: Selection,
): EditorSession {
  if (!edit.ok) return { ...session, error: edit.error };
  const history = commit(session.history, edit.doc);
  const selection = sanitiseSelection(edit.doc, selectAfter ?? session.selection);
  return { ...session, history, selection, error: null };
}

/** Replace the whole document (open or import). History restarts. */
export function loadDocument(session: EditorSession, doc: SchematicDocument): EditorSession {
  return { ...createSession(doc), clipboard: session.clipboard, pasteCount: session.pasteCount };
}

export function undoSession(session: EditorSession): EditorSession {
  const history = undo(session.history);
  if (history === session.history) return session;
  return {
    ...session,
    history,
    selection: sanitiseSelection(history.present, session.selection),
    error: null,
  };
}

export function redoSession(session: EditorSession): EditorSession {
  const history = redo(session.history);
  if (history === session.history) return session;
  return {
    ...session,
    history,
    selection: sanitiseSelection(history.present, session.selection),
    error: null,
  };
}

export function deleteSelected(session: EditorSession): EditorSession {
  if (isSelectionEmpty(session.selection)) return session;
  const doc = deleteItems(currentDocument(session), session.selection);
  return applyEdit(session, { ok: true, doc }, EMPTY_SELECTION);
}

export function rotateSelected(session: EditorSession, steps = 1): EditorSession {
  const ids = session.selection.componentIds;
  if (ids.length === 0) return session;
  return applyEdit(session, rotateComponents(currentDocument(session), ids, steps));
}

export function flipSelected(session: EditorSession, axis: 'h' | 'v'): EditorSession {
  const ids = session.selection.componentIds;
  if (ids.length === 0) return session;
  return applyEdit(session, flipComponents(currentDocument(session), ids, axis));
}

/** Move the selection. The UI calls this once on drop, so a drag is a single undo step. */
export function moveSelected(session: EditorSession, dx: number, dy: number): EditorSession {
  if (isSelectionEmpty(session.selection) || (dx === 0 && dy === 0)) return session;
  return applyEdit(session, moveItems(currentDocument(session), session.selection, dx, dy));
}

export function copySelected(session: EditorSession): EditorSession {
  if (isSelectionEmpty(session.selection)) return session;
  const clipboard = extractClipboard(currentDocument(session), session.selection);
  if (clipboard.components.length === 0 && clipboard.junctions.length === 0) return session;
  return { ...session, clipboard, pasteCount: 0 };
}

export function cutSelected(session: EditorSession): EditorSession {
  const copied = copySelected(session);
  return copied === session ? session : deleteSelected(copied);
}

/** Paste the clipboard, offset two grid cells further each time, and select the pasted items. */
export function pasteClipboardIntoSession(session: EditorSession): EditorSession {
  if (session.clipboard === null) return session;
  const doc = currentDocument(session);
  const offset = (session.pasteCount + 1) * 2 * doc.settings.gridSize;
  const result = pasteClipboard(doc, session.clipboard, offset, offset);
  if (!result.ok) return { ...session, error: result.error };
  const next = applyEdit(session, result, {
    componentIds: result.componentIds,
    junctionIds: result.junctionIds,
    wireIds: result.wireIds,
  });
  return { ...next, pasteCount: session.pasteCount + 1 };
}

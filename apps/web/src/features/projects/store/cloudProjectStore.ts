import type { SchematicDocument } from '@eee/circuit-engine';
import type { ProjectDetail } from '@eee/schemas';
import { create } from 'zustand';
import type { MessageKey } from '../../../i18n';
import {
  ApiError,
  NetworkError,
  api,
  conflictRevision,
  errorMessage,
} from '../../../services/apiClient';

/**
 * The project open in the designer, when it is saved to the user's account, and its autosave.
 *
 * Every save sends the revision it is based on. When another tab or device saved in between, the server answers
 * 409 and nothing is overwritten. Autosave then stops and the user chooses what to keep (docs/05 section 1,
 * concurrency). It never retries a conflicting save on its own.
 */

export type CloudSaveStatus = 'saved' | 'pending' | 'saving' | 'conflict' | 'offline' | 'error';

export interface CloudProject {
  id: string;
  name: string;
  revision: number;
}

export type SaveApi = Pick<
  typeof api,
  'saveDraft' | 'getProject' | 'createProject' | 'createVersion'
>;

export interface CloudProjectState {
  project: CloudProject | null;
  status: CloudSaveStatus;
  /** The document as last saved or loaded, so a reload of it is not mistaken for an edit. */
  savedDocument: SchematicDocument | null;
  /** The newest document not yet saved, if any. */
  pendingDocument: SchematicDocument | null;
  lastSavedAt: string | null;
  error: string | null;
  /** The server's revision when a save conflicted. */
  conflictRevision: number | null;

  open: (project: ProjectDetail) => void;
  /**
   * The designer has loaded the project's document, perhaps as its own copy. That copy counts as saved, so loading it
   * is not taken for an edit.
   */
  adopt: (document: SchematicDocument) => void;
  close: () => void;
  /** The designer's document changed. Saves happen through `flush`, which the hook calls after a pause. */
  edit: (document: SchematicDocument) => void;
  /** Save the pending document now, if there is one and no save is running. */
  flush: () => Promise<void>;
  /** Overwrite the copy on the server with the document open here. */
  keepMine: () => Promise<void>;
  /** Discard the local changes and load what the server has. Returns the server's document. */
  takeTheirs: () => Promise<SchematicDocument | null>;
  /** Keep the local changes as a new project. Returns it, so the caller can open it. */
  saveAsCopy: () => Promise<ProjectDetail | null>;
  saveVersion: (label?: string) => Promise<void>;
}

export function createCloudProjectStore(client: SaveApi = api) {
  return create<CloudProjectState>()((set, get) => {
    let inFlight: Promise<void> | null = null;

    const save = async (document: SchematicDocument, revision: number): Promise<void> => {
      const project = get().project;
      if (project === null) return;
      set({ status: 'saving', error: null });
      try {
        const saved = await client.saveDraft(project.id, revision, document);
        const now = get();
        if (now.project?.id !== project.id) return;
        const newer = now.pendingDocument !== null && now.pendingDocument !== document;
        set({
          project: { ...project, revision: saved.draftRevision },
          savedDocument: document,
          pendingDocument: newer ? now.pendingDocument : null,
          lastSavedAt: saved.savedAt,
          status: newer ? 'pending' : 'saved',
        });
      } catch (error) {
        if (get().project?.id !== project.id) return;
        const current = conflictRevision(error);
        if (current !== undefined) {
          set({ status: 'conflict', conflictRevision: current, error: null });
        } else if (error instanceof NetworkError) {
          set({ status: 'offline', error: error.message });
        } else if (error instanceof ApiError && error.status === 404) {
          set({
            status: 'error',
            error:
              'This project no longer exists. It may have been deleted. Save it as a copy to keep your work.',
          });
        } else if (error instanceof ApiError && error.status === 401) {
          set({
            status: 'error',
            error: 'You have been signed out. Sign in again to keep saving.',
          });
        } else {
          set({ status: 'error', error: errorMessage(error) });
        }
      }
    };

    return {
      project: null,
      status: 'saved',
      savedDocument: null,
      pendingDocument: null,
      lastSavedAt: null,
      error: null,
      conflictRevision: null,

      open: (detail) =>
        set({
          project: { id: detail.id, name: detail.name, revision: detail.draftRevision },
          status: 'saved',
          savedDocument: detail.draft,
          pendingDocument: null,
          lastSavedAt: detail.updatedAt,
          error: null,
          conflictRevision: null,
        }),
      adopt: (document) => {
        if (get().pendingDocument === null) set({ savedDocument: document });
      },
      close: () =>
        set({
          project: null,
          status: 'saved',
          savedDocument: null,
          pendingDocument: null,
          error: null,
          conflictRevision: null,
        }),

      edit: (document) => {
        const state = get();
        if (state.project === null || document === state.savedDocument) return;
        // While a conflict is open, keep collecting edits but do not save over the other copy.
        set({
          pendingDocument: document,
          ...(state.status !== 'conflict' && state.status !== 'saving' && { status: 'pending' }),
        });
      },

      flush: async () => {
        if (inFlight !== null) return inFlight;
        const state = get();
        if (state.project === null || state.pendingDocument === null || state.status === 'conflict')
          return;
        inFlight = save(state.pendingDocument, state.project.revision).finally(() => {
          inFlight = null;
        });
        return inFlight;
      },

      keepMine: async () => {
        const state = get();
        if (state.project === null) return;
        const document = state.pendingDocument ?? state.savedDocument;
        if (document === null) return;
        try {
          const latest = await client.getProject(state.project.id);
          set({ pendingDocument: document, conflictRevision: null });
          await save(document, latest.draftRevision);
        } catch (error) {
          set({ status: 'error', error: errorMessage(error) });
        }
      },

      takeTheirs: async () => {
        const state = get();
        if (state.project === null) return null;
        try {
          const latest = await client.getProject(state.project.id);
          get().open(latest);
          return latest.draft;
        } catch (error) {
          set({ status: 'error', error: errorMessage(error) });
          return null;
        }
      },

      saveAsCopy: async () => {
        const state = get();
        const document = state.pendingDocument ?? state.savedDocument;
        if (state.project === null || document === null) return null;
        try {
          const copy = await client.createProject({
            name: `${state.project.name} (my copy)`.slice(0, 120),
            document,
          });
          get().open(copy);
          return copy;
        } catch (error) {
          set({ status: 'error', error: errorMessage(error) });
          return null;
        }
      },

      saveVersion: async (label) => {
        const state = get();
        if (state.project === null) return;
        // A version snapshots what the server has, so save first.
        await get().flush();
        if (get().status !== 'saved')
          throw new Error('Save the project before keeping a version of it.');
        await client.createVersion(state.project.id, label);
      },
    };
  });
}

export const useCloudProjectStore = createCloudProjectStore();

export const CLOUD_STATUS_TEXT: Record<CloudSaveStatus, MessageKey> = {
  saved: 'designer.status.cloudSaved',
  pending: 'designer.status.pending',
  saving: 'designer.status.saving',
  conflict: 'designer.status.conflict',
  offline: 'designer.status.offline',
  error: 'designer.status.error',
};

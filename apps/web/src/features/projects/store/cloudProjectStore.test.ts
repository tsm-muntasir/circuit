import { createEmptyDocument } from '@eee/circuit-engine';
import type { SchematicDocument } from '@eee/circuit-engine';
import type { ProjectDetail } from '@eee/schemas';
import { describe, expect, it } from 'vitest';
import { ApiError, NetworkError } from '../../../services/apiClient';
import { createCloudProjectStore } from './cloudProjectStore';
import type { SaveApi } from './cloudProjectStore';

const doc = (name: string): SchematicDocument =>
  createEmptyDocument(name, name, '2026-01-01T00:00:00.000Z');

function detail(revision: number, draft = doc('server')): ProjectDetail {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Project',
    description: null,
    folderId: null,
    isFavorite: false,
    draftRevision: revision,
    componentCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    draft,
  };
}

/** A fake server holding one project, with an optional failure for the next save. */
function fakeServer(start = detail(1)) {
  let current = start;
  let failNext: unknown = null;
  const saves: { revision: number; name: string }[] = [];
  const client: SaveApi = {
    saveDraft: async (_id, revision, document) => {
      saves.push({ revision, name: document.meta.name });
      if (failNext !== null) {
        const error = failNext;
        failNext = null;
        throw error;
      }
      if (revision !== current.draftRevision) {
        throw new ApiError(
          409,
          { type: 't', title: 'Conflict', status: 409, code: 'REVISION_CONFLICT' },
          { currentRevision: current.draftRevision },
        );
      }
      current = { ...current, draftRevision: current.draftRevision + 1, draft: document };
      return { draftRevision: current.draftRevision, savedAt: '2026-01-01T00:01:00.000Z' };
    },
    getProject: async () => current,
    createProject: async (body) => ({
      ...detail(1, body.document),
      id: '00000000-0000-4000-8000-000000000002',
      name: body.name,
    }),
    createVersion: async () => ({
      id: 'v',
      number: 1,
      label: null,
      kind: 'manual',
      createdAt: '2026-01-01T00:00:00.000Z',
    }),
  };
  return {
    client,
    saves,
    failNextWith: (error: unknown) => {
      failNext = error;
    },
    /** Someone else saves in another tab. */
    saveElsewhere: (name: string) => {
      current = { ...current, draftRevision: current.draftRevision + 1, draft: doc(name) };
    },
    current: () => current,
  };
}

describe('cloud project autosave', () => {
  it('saves an edit at the revision it was based on, and moves to the new revision', async () => {
    const server = fakeServer();
    const store = createCloudProjectStore(server.client);
    store.getState().open(detail(1));
    store.getState().edit(doc('edit 1'));
    expect(store.getState().status).toBe('pending');
    await store.getState().flush();
    expect(store.getState().status).toBe('saved');
    expect(store.getState().project?.revision).toBe(2);
    store.getState().edit(doc('edit 2'));
    await store.getState().flush();
    expect(server.saves).toEqual([
      { revision: 1, name: 'edit 1' },
      { revision: 2, name: 'edit 2' },
    ]);
  });

  it('does not save a document it has just loaded', async () => {
    const server = fakeServer();
    const store = createCloudProjectStore(server.client);
    const opened = detail(1);
    store.getState().open(opened);
    store.getState().edit(opened.draft);
    const designerCopy = doc('designer copy');
    store.getState().adopt(designerCopy);
    store.getState().edit(designerCopy);
    await store.getState().flush();
    expect(server.saves).toEqual([]);
    expect(store.getState().status).toBe('saved');
  });

  it('keeps an edit made while a save is running, and saves it next', async () => {
    const server = fakeServer();
    const store = createCloudProjectStore(server.client);
    store.getState().open(detail(1));
    store.getState().edit(doc('first'));
    const running = store.getState().flush();
    store.getState().edit(doc('second'));
    await running;
    expect(store.getState().status).toBe('pending');
    await store.getState().flush();
    expect(server.saves.map((s) => s.name)).toEqual(['first', 'second']);
    expect(store.getState().status).toBe('saved');
  });

  it('stops on a conflict and never overwrites the other copy on its own', async () => {
    const server = fakeServer();
    const store = createCloudProjectStore(server.client);
    store.getState().open(detail(1));
    server.saveElsewhere('their change');
    store.getState().edit(doc('my change'));
    await store.getState().flush();
    expect(store.getState().status).toBe('conflict');
    expect(store.getState().conflictRevision).toBe(2);
    store.getState().edit(doc('more of my changes'));
    expect(store.getState().status).toBe('conflict');
    await store.getState().flush();
    expect(server.saves).toHaveLength(1);
    expect(server.current().draft.meta.name).toBe('their change');
  });

  it('"keep mine" overwrites the server copy with the newest local document', async () => {
    const server = fakeServer();
    const store = createCloudProjectStore(server.client);
    store.getState().open(detail(1));
    server.saveElsewhere('their change');
    store.getState().edit(doc('mine'));
    await store.getState().flush();
    store.getState().edit(doc('mine, edited more'));
    await store.getState().keepMine();
    expect(store.getState().status).toBe('saved');
    expect(server.current().draft.meta.name).toBe('mine, edited more');
    expect(store.getState().project?.revision).toBe(3);
  });

  it('"use theirs" loads the server copy and drops the local changes', async () => {
    const server = fakeServer();
    const store = createCloudProjectStore(server.client);
    store.getState().open(detail(1));
    server.saveElsewhere('their change');
    store.getState().edit(doc('mine'));
    await store.getState().flush();
    const theirs = await store.getState().takeTheirs();
    expect(theirs?.meta.name).toBe('their change');
    expect(store.getState()).toMatchObject({
      status: 'saved',
      pendingDocument: null,
      project: { revision: 2 },
    });
  });

  it('"save as a copy" keeps the local changes in a new project and switches to it', async () => {
    const server = fakeServer();
    const store = createCloudProjectStore(server.client);
    store.getState().open(detail(1));
    server.saveElsewhere('their change');
    store.getState().edit(doc('mine'));
    await store.getState().flush();
    const copy = await store.getState().saveAsCopy();
    expect(copy?.name).toBe('Project (my copy)');
    expect(copy?.draft.meta.name).toBe('mine');
    expect(store.getState().project?.id).toBe(copy?.id);
    expect(store.getState().status).toBe('saved');
  });

  it('reports being offline, and saves once the connection is back', async () => {
    const server = fakeServer();
    const store = createCloudProjectStore(server.client);
    store.getState().open(detail(1));
    server.failNextWith(new NetworkError());
    store.getState().edit(doc('offline edit'));
    await store.getState().flush();
    expect(store.getState().status).toBe('offline');
    expect(store.getState().pendingDocument?.meta.name).toBe('offline edit');
    await store.getState().flush();
    expect(store.getState().status).toBe('saved');
    expect(server.current().draft.meta.name).toBe('offline edit');
  });

  it('explains a deleted project and an ended session', async () => {
    const server = fakeServer();
    const store = createCloudProjectStore(server.client);
    store.getState().open(detail(1));
    server.failNextWith(
      new ApiError(404, { type: 't', title: 'Not found', status: 404, code: 'NOT_FOUND' }),
    );
    store.getState().edit(doc('x'));
    await store.getState().flush();
    expect(store.getState().status).toBe('error');
    expect(store.getState().error).toMatch(/no longer exists/);
    server.failNextWith(
      new ApiError(401, { type: 't', title: 'Unauthorized', status: 401, code: 'INVALID_TOKEN' }),
    );
    store.getState().edit(doc('y'));
    await store.getState().flush();
    expect(store.getState().error).toMatch(/Sign in again/);
  });

  it('ignores the answer to a save for a project that has since been closed', async () => {
    const server = fakeServer();
    const store = createCloudProjectStore(server.client);
    store.getState().open(detail(1));
    store.getState().edit(doc('late'));
    const running = store.getState().flush();
    store.getState().close();
    await running;
    expect(store.getState().project).toBeNull();
    expect(store.getState().status).toBe('saved');
  });

  it('saves before keeping a version', async () => {
    const server = fakeServer();
    const store = createCloudProjectStore(server.client);
    store.getState().open(detail(1));
    store.getState().edit(doc('to keep'));
    await store.getState().saveVersion('v1');
    expect(server.saves).toHaveLength(1);
    server.saveElsewhere('theirs');
    store.getState().edit(doc('conflicting'));
    await expect(store.getState().saveVersion('v2')).rejects.toThrow(/Save the project/);
  });
});

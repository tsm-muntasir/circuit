import { createEmptyDocument } from '@eee/circuit-engine';
import type { SchematicDocument } from '@eee/circuit-engine';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createMemoryStore } from '../src/repositories/memory.store';
import type { Store } from '../src/repositories/store';

/**
 * One behaviour, two stores. The in-memory store is always tested. When TEST_DATABASE_URL points at a migrated
 * PostgreSQL database (CI does this), the Prisma store runs the very same tests, so the queries the production
 * server sends are checked against a real database and the test store cannot drift from it.
 */

interface Harness {
  name: string;
  fresh: () => Promise<Store>;
  close: () => Promise<void>;
}

const harnesses: Harness[] = [
  { name: 'memory', fresh: async () => createMemoryStore(), close: async () => undefined },
];

const databaseUrl = process.env['TEST_DATABASE_URL'];
if (databaseUrl !== undefined && databaseUrl !== '') {
  const { PrismaClient } = await import('@prisma/client');
  const { createPrismaStore } = await import('../src/repositories/prisma.store');
  const prisma = new PrismaClient({ datasourceUrl: databaseUrl });
  harnesses.push({
    name: 'postgres',
    fresh: async () => {
      // Every table hangs off User or is the audit log, so this empties the database.
      await prisma.$executeRawUnsafe('TRUNCATE TABLE "User", "AuditLog" CASCADE');
      return createPrismaStore(prisma);
    },
    close: () => prisma.$disconnect(),
  });
}

/** Lets the clock move on, so records written one after another have different timestamps. */
const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

const doc = (name = 'Circuit'): SchematicDocument =>
  createEmptyDocument(crypto.randomUUID(), name, '2026-01-01T00:00:00.000Z');

for (const harness of harnesses) {
  describe(`store contract: ${harness.name}`, () => {
    let store: Store;
    beforeEach(async () => {
      store = await harness.fresh();
    });
    afterAll(() => harness.close());

    const user = async (email = 'ann@example.com') => {
      const created = await store.users.create({ email, passwordHash: 'h', displayName: 'Ann' });
      if (created === 'duplicate') throw new Error('duplicate');
      return created;
    };
    const project = async (ownerId: string, name = 'P', folderId: string | null = null) =>
      store.projects.create({
        ownerId,
        folderId,
        name,
        description: null,
        draft: doc(name),
        schemaVersion: 1,
      });

    describe('users', () => {
      it('creates with defaults and refuses a second account with the same e-mail', async () => {
        const ann = await user();
        expect(ann).toMatchObject({
          email: 'ann@example.com',
          role: 'student',
          theme: 'system',
          symbolStandard: 'ANSI',
          institution: null,
          deletedAt: null,
          lastLoginAt: null,
        });
        expect(
          await store.users.create({
            email: 'ann@example.com',
            passwordHash: 'x',
            displayName: 'B',
          }),
        ).toBe('duplicate');
      });

      it('finds by e-mail and id, and updates, returning the new record', async () => {
        const ann = await user();
        expect((await store.users.findByEmail('ann@example.com'))?.id).toBe(ann.id);
        expect(await store.users.findByEmail('nobody@example.com')).toBeNull();
        const updated = await store.users.update(ann.id, {
          displayName: 'Ann B',
          theme: 'dark',
          institution: 'Uni',
        });
        expect(updated).toMatchObject({ displayName: 'Ann B', theme: 'dark', institution: 'Uni' });
        expect((await store.users.findById(ann.id))?.theme).toBe('dark');
        expect(await store.users.update(crypto.randomUUID(), { displayName: 'x' })).toBeNull();
      });

      it('does not let a caller change stored data by mutating a returned record', async () => {
        const ann = await user();
        ann.displayName = 'changed';
        expect((await store.users.findById(ann.id))?.displayName).toBe('Ann');
      });
    });

    describe('refresh tokens', () => {
      it('revokes a token once, so only one of two racing rotations wins', async () => {
        const ann = await user();
        const familyId = crypto.randomUUID();
        const token = await store.refreshTokens.create({
          userId: ann.id,
          familyId,
          tokenHash: 'h1',
          expiresAt: new Date(Date.now() + 60_000),
          userAgent: null,
        });
        const results = await Promise.all([
          store.refreshTokens.revoke(token.id, new Date()),
          store.refreshTokens.revoke(token.id, new Date()),
        ]);
        expect(results.filter(Boolean)).toHaveLength(1);
        expect((await store.refreshTokens.findByHash('h1'))?.revokedAt).not.toBeNull();
      });

      it('revokes a family and all of a user, and knows when a family is still alive', async () => {
        const ann = await user();
        const bob = await user('bob@example.com');
        const later = new Date(Date.now() + 60_000);
        const a = crypto.randomUUID();
        const b = crypto.randomUUID();
        await store.refreshTokens.create({
          userId: ann.id,
          familyId: a,
          tokenHash: 'a1',
          expiresAt: later,
          userAgent: 'x',
        });
        await store.refreshTokens.create({
          userId: ann.id,
          familyId: b,
          tokenHash: 'b1',
          expiresAt: later,
          userAgent: null,
        });
        await store.refreshTokens.create({
          userId: bob.id,
          familyId: crypto.randomUUID(),
          tokenHash: 'c1',
          expiresAt: later,
          userAgent: null,
        });
        expect(await store.refreshTokens.familyHasLiveToken(a, new Date())).toBe(true);
        await store.refreshTokens.revokeFamily(a, new Date());
        expect(await store.refreshTokens.familyHasLiveToken(a, new Date())).toBe(false);
        expect(await store.refreshTokens.familyHasLiveToken(b, new Date())).toBe(true);
        expect(await store.refreshTokens.familyHasLiveToken(b, new Date(later.getTime() + 1))).toBe(
          false,
        );
        await store.refreshTokens.revokeAllForUser(ann.id, new Date());
        expect((await store.refreshTokens.findByHash('b1'))?.revokedAt).not.toBeNull();
        expect((await store.refreshTokens.findByHash('c1'))?.revokedAt).toBeNull();
      });
    });

    describe('audit', () => {
      it('counts actions of one user since a time', async () => {
        const ann = await user();
        const bob = await user('bob@example.com');
        const before = new Date(Date.now() - 1000);
        await store.audit.record({ userId: ann.id, action: 'auth.login_failed', ip: '1.2.3.4' });
        await store.audit.record({
          userId: ann.id,
          action: 'auth.login_failed',
          ip: null,
          meta: { n: 1 },
        });
        await store.audit.record({ userId: bob.id, action: 'auth.login_failed', ip: null });
        await store.audit.record({ userId: ann.id, action: 'auth.login', ip: null });
        expect(await store.audit.countSince(ann.id, 'auth.login_failed', before)).toBe(2);
        expect(
          await store.audit.countSince(ann.id, 'auth.login_failed', new Date(Date.now() + 60_000)),
        ).toBe(0);
        expect((await store.audit.listForUser(ann.id)).map((a) => a.action).sort()).toEqual([
          'auth.login',
          'auth.login_failed',
          'auth.login_failed',
        ]);
      });
    });

    describe('projects', () => {
      it('creates at revision 1 and keeps the document intact', async () => {
        const ann = await user();
        const p = await project(ann.id, 'Divider');
        expect(p).toMatchObject({
          name: 'Divider',
          draftRevision: 1,
          isFavorite: false,
          deletedAt: null,
          folderId: null,
        });
        expect((await store.projects.get(ann.id, p.id))?.draft).toEqual(p.draft);
      });

      it("never returns or changes another user's project", async () => {
        const ann = await user();
        const bob = await user('bob@example.com');
        const p = await project(ann.id);
        expect(await store.projects.get(bob.id, p.id)).toBeNull();
        expect(await store.projects.update(bob.id, p.id, { name: 'stolen' })).toBeNull();
        expect((await store.projects.saveDraft(bob.id, p.id, 1, doc(), 1)).kind).toBe('not_found');
        expect(await store.projects.replaceDraft(bob.id, p.id, doc(), 1)).toBeNull();
        expect(await store.projects.setTrashed(bob.id, p.id, new Date())).toBeNull();
        expect(await store.projects.purge(bob.id, p.id)).toBe(false);
        expect(
          (
            await store.projects.list(bob.id, {
              trashed: false,
              sort: 'updatedAt',
              skip: 0,
              take: 10,
            })
          ).total,
        ).toBe(0);
        expect(
          await store.versions.create(bob.id, p.id, {
            label: null,
            kind: 'manual',
            document: doc(),
            schemaVersion: 1,
            createdById: bob.id,
          }),
        ).toBeNull();
        expect((await store.projects.get(ann.id, p.id))?.name).toBe('P');
      });

      it('saves a draft only at the expected revision, and reports the current one on conflict', async () => {
        const ann = await user();
        const p = await project(ann.id);
        const saved = await store.projects.saveDraft(ann.id, p.id, 1, doc('v2'), 1);
        expect(saved.kind).toBe('saved');
        if (saved.kind === 'saved') {
          expect(saved.project.draftRevision).toBe(2);
          expect(saved.project.draft.meta.name).toBe('v2');
        }
        expect(await store.projects.saveDraft(ann.id, p.id, 1, doc('stale'), 1)).toEqual({
          kind: 'conflict',
          currentRevision: 2,
        });
        expect((await store.projects.get(ann.id, p.id))?.draft.meta.name).toBe('v2');
      });

      it('lets exactly one of two saves at the same revision win', async () => {
        const ann = await user();
        const p = await project(ann.id);
        const outcomes = await Promise.all([
          store.projects.saveDraft(ann.id, p.id, 1, doc('a'), 1),
          store.projects.saveDraft(ann.id, p.id, 1, doc('b'), 1),
        ]);
        expect(outcomes.filter((o) => o.kind === 'saved')).toHaveLength(1);
        expect(outcomes.filter((o) => o.kind === 'conflict')).toHaveLength(1);
        expect((await store.projects.get(ann.id, p.id))?.draftRevision).toBe(2);
      });

      it('lists with filters, search, sort and pages', async () => {
        const ann = await user();
        const bob = await user('bob@example.com');
        const folder = await store.folders.create({ ownerId: ann.id, parentId: null, name: 'Lab' });
        const alpha = await project(ann.id, 'alpha filter');
        await project(ann.id, 'beta', folder.id);
        const gamma = await project(ann.id, 'gamma filter');
        await project(bob.id, 'alpha bob');
        await pause();
        await store.projects.update(ann.id, gamma.id, { isFavorite: true });
        await store.projects.setTrashed(ann.id, alpha.id, new Date());

        const all = (q: Partial<Parameters<Store['projects']['list']>[1]>) =>
          store.projects.list(ann.id, { trashed: false, sort: 'name', skip: 0, take: 10, ...q });
        expect((await all({})).items.map((p) => p.name)).toEqual(['beta', 'gamma filter']);
        expect((await all({ trashed: true })).items.map((p) => p.name)).toEqual(['alpha filter']);
        expect((await all({ folderId: folder.id })).items.map((p) => p.name)).toEqual(['beta']);
        expect((await all({ folderId: 'root' })).items.map((p) => p.name)).toEqual([
          'gamma filter',
        ]);
        expect((await all({ favorite: true })).items.map((p) => p.name)).toEqual(['gamma filter']);
        expect((await all({ q: 'FILTER' })).items.map((p) => p.name)).toEqual(['gamma filter']);
        const page = await all({ take: 1, skip: 1 });
        expect(page.total).toBe(2);
        expect(page.items.map((p) => p.name)).toEqual(['gamma filter']);
        const byDate = await all({ sort: 'updatedAt' });
        expect(byDate.items[0]?.name).toBe('gamma filter');
        expect(await store.projects.countActive(ann.id)).toBe(2);
      });

      it('trashes, restores and purges, and a trashed project is hidden unless asked for', async () => {
        const ann = await user();
        const p = await project(ann.id);
        await store.projects.setTrashed(ann.id, p.id, new Date());
        expect(await store.projects.get(ann.id, p.id)).toBeNull();
        expect(
          (await store.projects.get(ann.id, p.id, { includeTrashed: true }))?.deletedAt,
        ).not.toBeNull();
        expect(await store.projects.update(ann.id, p.id, { name: 'x' })).toBeNull();
        expect((await store.projects.saveDraft(ann.id, p.id, 1, doc(), 1)).kind).toBe('not_found');
        await store.projects.setTrashed(ann.id, p.id, null);
        expect(await store.projects.get(ann.id, p.id)).not.toBeNull();
        await store.versions.create(ann.id, p.id, {
          label: null,
          kind: 'manual',
          document: doc(),
          schemaVersion: 1,
          createdById: ann.id,
        });
        expect(await store.projects.purge(ann.id, p.id)).toBe(true);
        expect(await store.projects.get(ann.id, p.id, { includeTrashed: true })).toBeNull();
        expect(await store.versions.listAllForOwner(ann.id)).toEqual([]);
      });

      it('replaces a draft whatever its revision, adding one', async () => {
        const ann = await user();
        const p = await project(ann.id);
        const replaced = await store.projects.replaceDraft(ann.id, p.id, doc('restored'), 1);
        expect(replaced).toMatchObject({ draftRevision: 2 });
        expect(replaced?.draft.meta.name).toBe('restored');
      });
    });

    describe('versions', () => {
      it('numbers versions 1, 2, 3 per project and lists the newest first', async () => {
        const ann = await user();
        const p = await project(ann.id);
        const q = await project(ann.id, 'Q');
        const make = (projectId: string, label: string | null) =>
          store.versions.create(ann.id, projectId, {
            label,
            kind: 'manual',
            document: doc(),
            schemaVersion: 1,
            createdById: ann.id,
          });
        await make(p.id, 'one');
        await make(p.id, null);
        await make(q.id, 'other');
        const third = await make(p.id, 'three');
        expect(third?.number).toBe(3);
        expect((await store.versions.list(ann.id, p.id)).map((v) => v.number)).toEqual([3, 2, 1]);
        expect((await store.versions.list(ann.id, q.id)).map((v) => v.number)).toEqual([1]);
        expect(await store.versions.count(ann.id, p.id)).toBe(3);
        expect((await store.versions.get(ann.id, p.id, third!.id))?.label).toBe('three');
        expect(await store.versions.get(ann.id, q.id, third!.id)).toBeNull();
      });

      it('gives racing versions different numbers', async () => {
        const ann = await user();
        const p = await project(ann.id);
        const made = await Promise.all(
          [1, 2, 3, 4].map(() =>
            store.versions.create(ann.id, p.id, {
              label: null,
              kind: 'auto',
              document: doc(),
              schemaVersion: 1,
              createdById: ann.id,
            }),
          ),
        );
        expect(made.map((v) => v?.number).sort()).toEqual([1, 2, 3, 4]);
      });

      it("hides another user's versions", async () => {
        const ann = await user();
        const bob = await user('bob@example.com');
        const p = await project(ann.id);
        const v = await store.versions.create(ann.id, p.id, {
          label: null,
          kind: 'manual',
          document: doc(),
          schemaVersion: 1,
          createdById: ann.id,
        });
        expect(await store.versions.get(bob.id, p.id, v!.id)).toBeNull();
        expect(await store.versions.list(bob.id, p.id)).toEqual([]);
        expect(await store.versions.count(bob.id, p.id)).toBe(0);
      });
    });

    describe('folders', () => {
      it('creates, renames, moves and deletes, and projects in a deleted folder go to the root', async () => {
        const ann = await user();
        const bob = await user('bob@example.com');
        const top = await store.folders.create({ ownerId: ann.id, parentId: null, name: 'Top' });
        const inner = await store.folders.create({
          ownerId: ann.id,
          parentId: top.id,
          name: 'Inner',
        });
        const p = await project(ann.id, 'In inner', inner.id);
        expect((await store.folders.update(ann.id, inner.id, { name: 'Renamed' }))?.name).toBe(
          'Renamed',
        );
        expect(await store.folders.update(bob.id, inner.id, { name: 'x' })).toBeNull();
        expect(await store.folders.get(bob.id, top.id)).toBeNull();
        expect(await store.folders.deleteMany(bob.id, [top.id, inner.id])).toBe(0);
        expect((await store.folders.list(ann.id)).map((f) => f.name)).toEqual(['Renamed', 'Top']);
        expect(await store.folders.deleteMany(ann.id, [top.id, inner.id])).toBe(2);
        expect(await store.folders.list(ann.id)).toEqual([]);
        expect((await store.projects.get(ann.id, p.id))?.folderId).toBeNull();
      });

      it('trashes or moves out the projects of several folders', async () => {
        const ann = await user();
        const a = await store.folders.create({ ownerId: ann.id, parentId: null, name: 'A' });
        const b = await store.folders.create({ ownerId: ann.id, parentId: null, name: 'B' });
        const pa = await project(ann.id, 'pa', a.id);
        const pb = await project(ann.id, 'pb', b.id);
        const root = await project(ann.id, 'root');
        expect(await store.projects.trashInFolders(ann.id, [a.id], new Date())).toBe(1);
        expect(
          (await store.projects.get(ann.id, pa.id, { includeTrashed: true }))?.deletedAt,
        ).not.toBeNull();
        expect(await store.projects.moveOutOfFolders(ann.id, [a.id, b.id])).toBe(2);
        expect((await store.projects.get(ann.id, pb.id))?.folderId).toBeNull();
        expect((await store.projects.get(ann.id, root.id))?.deletedAt).toBeNull();
      });
    });

    describe('learning', () => {
      it('upserts lesson progress and records practice attempts', async () => {
        const ann = await user();
        await store.learning.upsertProgress(ann.id, 'thevenin', {
          status: 'in_progress',
          lastStepIndex: 2,
          completedAt: null,
        });
        const done = await store.learning.upsertProgress(ann.id, 'thevenin', {
          status: 'completed',
          lastStepIndex: 5,
          completedAt: new Date('2026-02-01T00:00:00Z'),
        });
        expect(done).toMatchObject({ status: 'completed', lastStepIndex: 5 });
        expect((await store.learning.listProgress(ann.id)).map((p) => p.status)).toEqual([
          'completed',
        ]);
        await store.learning.recordAttempt({
          userId: ann.id,
          problemId: 'voltage-divider/vout',
          variantSeed: 5,
          answer: { text: '6.67' },
          isCorrect: true,
          score: 1,
        });
        await store.learning.recordAttempt({
          userId: ann.id,
          problemId: 'voltage-divider/vout',
          variantSeed: 5,
          answer: { text: '1' },
          isCorrect: false,
          score: 0,
        });
        expect(await store.learning.countAttempts(ann.id, 'voltage-divider/vout', 5)).toBe(2);
        expect(await store.learning.countAttempts(ann.id, 'voltage-divider/vout', 6)).toBe(0);
        expect((await store.learning.listAttempts(ann.id))[0]?.answer).toEqual({ text: '6.67' });
      });
    });

    describe('transactions', () => {
      it('undoes every write of a transaction that fails', async () => {
        const ann = await user();
        const p = await project(ann.id);
        await expect(
          store.transaction(async (tx) => {
            await tx.projects.update(ann.id, p.id, { name: 'changed' });
            await tx.versions.create(ann.id, p.id, {
              label: null,
              kind: 'manual',
              document: doc(),
              schemaVersion: 1,
              createdById: ann.id,
            });
            throw new Error('stop');
          }),
        ).rejects.toThrow('stop');
        expect((await store.projects.get(ann.id, p.id))?.name).toBe('P');
        expect(await store.versions.count(ann.id, p.id)).toBe(0);
      });

      it('keeps the writes of a transaction that succeeds', async () => {
        const ann = await user();
        const p = await project(ann.id);
        const result = await store.transaction(async (tx) => {
          await tx.projects.update(ann.id, p.id, { name: 'kept' });
          return 42;
        });
        expect(result).toBe(42);
        expect((await store.projects.get(ann.id, p.id))?.name).toBe('kept');
      });
    });
  });
}

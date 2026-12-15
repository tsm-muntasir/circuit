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

    const newRun = (projectId: string, userId: string, extra: Record<string, unknown> = {}) => ({
      projectId,
      versionId: null,
      userId,
      kind: 'transient' as const,
      status: 'completed' as const,
      config: { stopTime: 0.005, timeStep: 2e-5, initial: 'zero' },
      result: { status: 'ok', samples: [1, 2, 3] },
      diagnostics: [],
      engineVersion: '0.0.1',
      verified: true,
      durationMs: 12,
      ...extra,
    });

    describe('saved runs', () => {
      it('stores a run and returns it whole, with the engine version and the request', async () => {
        const ann = await user();
        const p = await project(ann.id);
        const run = await store.runs.create(ann.id, newRun(p.id, ann.id));
        expect(run).toMatchObject({
          kind: 'transient',
          status: 'completed',
          engineVersion: '0.0.1',
          verified: true,
          config: { stopTime: 0.005, timeStep: 2e-5, initial: 'zero' },
          result: { status: 'ok', samples: [1, 2, 3] },
        });
        expect(await store.runs.get(ann.id, run!.id)).toEqual(run);
      });

      it('lists newest first without the result, and counts', async () => {
        const ann = await user();
        const p = await project(ann.id);
        const first = await store.runs.create(ann.id, newRun(p.id, ann.id, { kind: 'dc' }));
        await pause();
        const second = await store.runs.create(ann.id, newRun(p.id, ann.id));
        const list = await store.runs.list(ann.id, p.id);
        expect(list.map((r) => r.id)).toEqual([second!.id, first!.id]);
        expect(list[0]).not.toHaveProperty('result');
        expect(list[0]!.config).toEqual(second!.config);
        expect(await store.runs.count(ann.id, p.id)).toBe(2);
      });

      it('keeps a failed run with its diagnostics and no verdict', async () => {
        const ann = await user();
        const p = await project(ann.id);
        const run = await store.runs.create(
          ann.id,
          newRun(p.id, ann.id, {
            status: 'failed',
            result: null,
            verified: null,
            diagnostics: [{ code: 'E_NO_GROUND', severity: 'error', message: 'no ground' }],
          }),
        );
        expect(run).toMatchObject({ status: 'failed', result: null, verified: null });
        expect((run!.diagnostics as { code: string }[])[0]!.code).toBe('E_NO_GROUND');
      });

      it('lists recent runs across projects, leaving out projects in the trash', async () => {
        const ann = await user();
        const a = await project(ann.id, 'A');
        const b = await project(ann.id, 'B');
        await store.runs.create(ann.id, newRun(a.id, ann.id));
        await pause();
        const inB = await store.runs.create(ann.id, newRun(b.id, ann.id));
        expect((await store.runs.listRecent(ann.id, 5))[0]!.id).toBe(inB!.id);
        expect(await store.runs.listRecent(ann.id, 1)).toHaveLength(1);
        await store.projects.setTrashed(ann.id, b.id, new Date());
        const recent = await store.runs.listRecent(ann.id, 5);
        expect(recent.every((r) => r.projectId === a.id)).toBe(true);
      });

      it('never shows or changes another user’s runs', async () => {
        const ann = await user();
        const bob = await user('bob@example.com');
        const p = await project(ann.id);
        const run = await store.runs.create(ann.id, newRun(p.id, ann.id));
        expect(await store.runs.create(bob.id, newRun(p.id, bob.id))).toBeNull();
        expect(await store.runs.get(bob.id, run!.id)).toBeNull();
        expect(await store.runs.list(bob.id, p.id)).toEqual([]);
        expect(await store.runs.count(bob.id, p.id)).toBe(0);
        expect(await store.runs.delete(bob.id, run!.id)).toBe(false);
        expect(await store.runs.delete(ann.id, run!.id)).toBe(true);
        expect(await store.runs.get(ann.id, run!.id)).toBeNull();
      });

      it('goes with its project when the project is deleted for good', async () => {
        const ann = await user();
        const p = await project(ann.id);
        const run = await store.runs.create(ann.id, newRun(p.id, ann.id));
        await store.projects.purge(ann.id, p.id);
        expect(await store.runs.get(ann.id, run!.id)).toBeNull();
      });
    });

    describe('lab sessions', () => {
      const document = (name = 'Bench') =>
        ({
          schemaVersion: 1,
          id: 'doc-1',
          meta: {
            name,
            createdAt: '2026-12-14T00:00:00.000Z',
            modifiedAt: '2026-12-14T00:00:00.000Z',
          },
          seed: 1,
          settings: {
            mode: 'learning',
            toleranceMode: 'nominal',
            contactResistance: 0,
            damage: true,
            instrumentAccuracy: false,
          },
          boards: [{ id: 'b1', model: 'bb-830', x: 0, y: 40, rotation: 0 }],
          parts: [],
          instruments: [],
          wires: [],
        }) as const;
      const fresh = (userId: string, name = 'Bench') => ({
        userId,
        name,
        experimentSlug: null,
        mode: 'learning' as const,
        document: structuredClone(document(name)) as never,
        schemaVersion: 1,
        partCount: 0,
      });

      it('creates at revision 1 and returns the document intact', async () => {
        const owner = await user('a@example.com');
        const made = await store.labSessions.create(fresh(owner.id, 'First'));
        expect(made).toMatchObject({
          name: 'First',
          revision: 1,
          status: 'in-progress',
          mode: 'learning',
        });
        expect((await store.labSessions.get(owner.id, made.id))?.document).toEqual(
          document('First'),
        );
      });

      it('saves only at the expected revision, and reports the current one on conflict', async () => {
        const owner = await user('a@example.com');
        const made = await store.labSessions.create(fresh(owner.id));
        const saved = await store.labSessions.saveDocument(
          owner.id,
          made.id,
          1,
          document('Edited') as never,
          1,
          3,
        );
        expect(saved.kind).toBe('saved');
        expect(saved.kind === 'saved' && saved.session).toMatchObject({
          revision: 2,
          partCount: 3,
        });
        expect(
          await store.labSessions.saveDocument(owner.id, made.id, 1, document() as never, 1, 0),
        ).toEqual({
          kind: 'conflict',
          currentRevision: 2,
        });
        expect((await store.labSessions.get(owner.id, made.id))?.document.meta.name).toBe('Edited');
      });

      it('lets exactly one of two saves at the same revision win', async () => {
        const owner = await user('a@example.com');
        const made = await store.labSessions.create(fresh(owner.id));
        const results = await Promise.all([
          store.labSessions.saveDocument(owner.id, made.id, 1, document('A') as never, 1, 0),
          store.labSessions.saveDocument(owner.id, made.id, 1, document('B') as never, 1, 0),
        ]);
        expect(results.filter((r) => r.kind === 'saved')).toHaveLength(1);
        expect(results.filter((r) => r.kind === 'conflict')).toHaveLength(1);
      });

      it('lists newest first without documents, with filters and pages', async () => {
        const owner = await user('a@example.com');
        const a = await store.labSessions.create({
          ...fresh(owner.id, 'A'),
          experimentSlug: 'ohms-law',
        });
        await pause();
        await store.labSessions.create(fresh(owner.id, 'B'));
        await pause();
        await store.labSessions.update(owner.id, a.id, { name: 'A2' });
        const all = await store.labSessions.list(owner.id, { page: 1, pageSize: 10 });
        expect(all.total).toBe(2);
        expect(all.data.map((s) => s.name)).toEqual(['A2', 'B']);
        expect(all.data[0]).not.toHaveProperty('document');
        const onlyOhm = await store.labSessions.list(owner.id, {
          experimentSlug: 'ohms-law',
          page: 1,
          pageSize: 10,
        });
        expect(onlyOhm.data.map((s) => s.name)).toEqual(['A2']);
        const second = await store.labSessions.list(owner.id, { page: 2, pageSize: 1 });
        expect(second.data.map((s) => s.name)).toEqual(['B']);
        expect(second.total).toBe(2);
        expect(await store.labSessions.count(owner.id)).toBe(2);
      });

      it('renames and changes the mode, and deletes', async () => {
        const owner = await user('a@example.com');
        const made = await store.labSessions.create(fresh(owner.id));
        const updated = await store.labSessions.update(owner.id, made.id, {
          name: 'New',
          mode: 'assessment',
        });
        expect(updated).toMatchObject({ name: 'New', mode: 'assessment' });
        expect(await store.labSessions.delete(owner.id, made.id)).toBe(true);
        expect(await store.labSessions.delete(owner.id, made.id)).toBe(false);
        expect(await store.labSessions.get(owner.id, made.id)).toBeNull();
      });

      it("never shows or changes another user's session", async () => {
        const ann = await user('a@example.com');
        const bob = await user('b@example.com');
        const made = await store.labSessions.create(fresh(ann.id));
        expect(await store.labSessions.get(bob.id, made.id)).toBeNull();
        expect(await store.labSessions.update(bob.id, made.id, { name: 'x' })).toBeNull();
        expect(await store.labSessions.delete(bob.id, made.id)).toBe(false);
        expect(
          await store.labSessions.saveDocument(bob.id, made.id, 1, document() as never, 1, 0),
        ).toEqual({
          kind: 'not_found',
        });
        expect((await store.labSessions.list(bob.id, { page: 1, pageSize: 10 })).total).toBe(0);
        expect(await store.labSessions.listAll(bob.id)).toEqual([]);
        expect(await store.labSessions.listAll(ann.id)).toHaveLength(1);
      });
    });

    describe('notes', () => {
      const noteOf = (userId: string, extra: Record<string, unknown> = {}) => ({
        userId,
        projectId: null,
        lessonSlug: null,
        title: 'T',
        body: 'B',
        ...extra,
      });

      it('creates, reads, edits and deletes', async () => {
        const ann = await user();
        const note = await store.notes.create(noteOf(ann.id));
        expect(note).toMatchObject({ title: 'T', body: 'B', projectId: null });
        await pause();
        const edited = await store.notes.update(ann.id, note!.id, { body: 'B2' });
        expect(edited).toMatchObject({ title: 'T', body: 'B2' });
        expect(edited!.updatedAt.getTime()).toBeGreaterThan(note!.updatedAt.getTime());
        expect(await store.notes.count(ann.id)).toBe(1);
        expect(await store.notes.delete(ann.id, note!.id)).toBe(true);
        expect(await store.notes.get(ann.id, note!.id)).toBeNull();
      });

      it('filters by project and lesson, most recently edited first', async () => {
        const ann = await user();
        const p = await project(ann.id);
        const onLesson = await store.notes.create(noteOf(ann.id, { lessonSlug: 'thevenin' }));
        await pause();
        const onProject = await store.notes.create(noteOf(ann.id, { projectId: p.id }));
        expect((await store.notes.list(ann.id, {})).map((n) => n.id)).toEqual([
          onProject!.id,
          onLesson!.id,
        ]);
        expect(
          (await store.notes.list(ann.id, { lessonSlug: 'thevenin' })).map((n) => n.id),
        ).toEqual([onLesson!.id]);
        expect((await store.notes.list(ann.id, { projectId: p.id })).map((n) => n.id)).toEqual([
          onProject!.id,
        ]);
      });

      it('refuses a note on someone else’s project, and never shows another user’s notes', async () => {
        const ann = await user();
        const bob = await user('bob@example.com');
        const p = await project(ann.id);
        expect(await store.notes.create(noteOf(bob.id, { projectId: p.id }))).toBeNull();
        const note = await store.notes.create(noteOf(ann.id));
        expect(await store.notes.get(bob.id, note!.id)).toBeNull();
        expect(await store.notes.update(bob.id, note!.id, { title: 'x' })).toBeNull();
        expect(await store.notes.delete(bob.id, note!.id)).toBe(false);
        expect(await store.notes.list(bob.id, {})).toEqual([]);
      });

      it('survives its project being deleted, but no longer belongs to it', async () => {
        const ann = await user();
        const p = await project(ann.id);
        const note = await store.notes.create(noteOf(ann.id, { projectId: p.id }));
        await store.projects.purge(ann.id, p.id);
        expect((await store.notes.get(ann.id, note!.id))?.projectId).toBeNull();
      });
    });

    describe('favourites and recent tools', () => {
      it('adds and removes favourite components and tools, ignoring repeats', async () => {
        const ann = await user();
        await store.favorites.addComponent(ann.id, 'resistor');
        await store.favorites.addComponent(ann.id, 'resistor');
        await store.favorites.addComponent(ann.id, 'capacitor');
        expect(await store.favorites.listComponents(ann.id)).toEqual(['capacitor', 'resistor']);
        await store.favorites.removeComponent(ann.id, 'capacitor');
        await store.favorites.removeComponent(ann.id, 'capacitor');
        expect(await store.favorites.listComponents(ann.id)).toEqual(['resistor']);

        await store.favorites.addTool(ann.id, 'calc.ohm');
        await store.favorites.addTool(ann.id, 'calc.ohm');
        expect(await store.favorites.listTools(ann.id)).toEqual(['calc.ohm']);
        await store.favorites.removeTool(ann.id, 'calc.ohm');
        expect(await store.favorites.listTools(ann.id)).toEqual([]);
      });

      it('keeps each user’s favourites apart', async () => {
        const ann = await user();
        const bob = await user('bob@example.com');
        await store.favorites.addTool(ann.id, 'calc.ohm');
        expect(await store.favorites.listTools(bob.id)).toEqual([]);
      });

      it('counts tool uses and lists the most recent first', async () => {
        const ann = await user();
        await store.favorites.recordToolUse(ann.id, 'calc.ohm', new Date('2026-01-01T10:00:00Z'));
        await store.favorites.recordToolUse(ann.id, 'calc.rc', new Date('2026-01-01T11:00:00Z'));
        await store.favorites.recordToolUse(ann.id, 'calc.ohm', new Date('2026-01-01T12:00:00Z'));
        const recent = await store.favorites.listRecentTools(ann.id, 5);
        expect(recent.map((r) => [r.toolId, r.useCount])).toEqual([
          ['calc.ohm', 2],
          ['calc.rc', 1],
        ]);
        expect(await store.favorites.listRecentTools(ann.id, 1)).toHaveLength(1);
      });
    });

    describe('one-time tokens', () => {
      for (const kind of ['passwordResets', 'emailVerifications'] as const) {
        it(`${kind}: finds by hash, can be used once, and is removed with the user's others`, async () => {
          const ann = await user();
          const expiresAt = new Date(Date.now() + 3_600_000);
          const token = await store[kind].create({
            userId: ann.id,
            tokenHash: `${kind}-h1`,
            expiresAt,
          });
          expect(token.usedAt).toBeNull();
          expect((await store[kind].findByHash(`${kind}-h1`))?.id).toBe(token.id);
          expect(await store[kind].findByHash('nope')).toBeNull();
          expect(await store[kind].consume(token.id, new Date())).toBe(true);
          expect(await store[kind].consume(token.id, new Date())).toBe(false);
          expect((await store[kind].findByHash(`${kind}-h1`))?.usedAt).not.toBeNull();
          await store[kind].deleteForUser(ann.id);
          expect(await store[kind].findByHash(`${kind}-h1`)).toBeNull();
        });
      }

      it('keeps reset tokens and verification tokens in separate tables', async () => {
        const ann = await user();
        const expiresAt = new Date(Date.now() + 3_600_000);
        await store.passwordResets.create({ userId: ann.id, tokenHash: 'same', expiresAt });
        expect(await store.emailVerifications.findByHash('same')).toBeNull();
      });
    });

    describe('signed-in devices', () => {
      it('lists live refresh tokens, oldest first, leaving out revoked and expired ones', async () => {
        const ann = await user();
        const now = new Date();
        const mk = (n: number, expiresAt: Date) =>
          store.refreshTokens.create({
            userId: ann.id,
            familyId: crypto.randomUUID(),
            tokenHash: `t${n}`,
            expiresAt,
            userAgent: `UA ${n}`,
          });
        const live1 = await mk(1, new Date(now.getTime() + 86_400_000));
        await pause();
        const live2 = await mk(2, new Date(now.getTime() + 86_400_000));
        const revoked = await mk(3, new Date(now.getTime() + 86_400_000));
        await store.refreshTokens.revoke(revoked.id, now);
        await mk(4, new Date(now.getTime() - 1000));
        const live = await store.refreshTokens.listLive(ann.id, now);
        expect(live.map((t) => t.id)).toEqual([live1.id, live2.id]);
        expect(live[0]!.userAgent).toBe('UA 1');
      });
    });

    describe('verified address', () => {
      it('starts unverified and records when it was confirmed', async () => {
        const ann = await user();
        expect(ann.emailVerifiedAt).toBeNull();
        const at = new Date('2026-02-01T00:00:00.000Z');
        expect(
          (await store.users.update(ann.id, { emailVerifiedAt: at }))?.emailVerifiedAt,
        ).toEqual(at);
      });
    });

    describe('purging what has outlived its time', () => {
      const DAY = 86_400_000;

      it('removes projects trashed for more than the grace period, and what hangs off them', async () => {
        const ann = await user();
        const now = new Date('2026-06-30T00:00:00.000Z');
        const old = await project(ann.id, 'old');
        const recent = await project(ann.id, 'recent');
        const live = await project(ann.id, 'live');
        const run = await store.runs.create(ann.id, newRun(old.id, ann.id));
        await store.projects.setTrashed(ann.id, old.id, new Date(now.getTime() - 31 * DAY));
        await store.projects.setTrashed(ann.id, recent.id, new Date(now.getTime() - 29 * DAY));
        const counts = await store.maintenance.purge(now, 30);
        expect(counts.projects).toBe(1);
        expect(await store.projects.get(ann.id, old.id, { includeTrashed: true })).toBeNull();
        expect(await store.runs.get(ann.id, run!.id)).toBeNull();
        expect(
          await store.projects.get(ann.id, recent.id, { includeTrashed: true }),
        ).not.toBeNull();
        expect(await store.projects.get(ann.id, live.id)).not.toBeNull();
      });

      it('removes accounts deleted more than the grace period ago, with everything they owned', async () => {
        const gone = await user('gone@example.com');
        const kept = await user('kept@example.com');
        const now = new Date('2026-06-30T00:00:00.000Z');
        const p = await project(gone.id);
        await store.notes.create({
          userId: gone.id,
          projectId: null,
          lessonSlug: null,
          title: 'n',
          body: 'b',
        });
        await store.favorites.addTool(gone.id, 'calc.ohm');
        await store.users.update(gone.id, { deletedAt: new Date(now.getTime() - 31 * DAY) });
        await store.users.update(kept.id, { deletedAt: new Date(now.getTime() - 5 * DAY) });
        const counts = await store.maintenance.purge(now, 30);
        expect(counts.users).toBe(1);
        expect(await store.users.findById(gone.id)).toBeNull();
        expect(await store.projects.get(gone.id, p.id, { includeTrashed: true })).toBeNull();
        expect(await store.notes.count(gone.id)).toBe(0);
        expect(await store.users.findById(kept.id)).not.toBeNull();
      });

      it('removes expired tokens only; a revoked token that has not expired is kept for reuse detection', async () => {
        const ann = await user();
        const now = new Date('2026-06-30T00:00:00.000Z');
        const family = crypto.randomUUID();
        const mk = (hash: string, expiresAt: Date) =>
          store.refreshTokens.create({
            userId: ann.id,
            familyId: family,
            tokenHash: hash,
            expiresAt,
            userAgent: null,
          });
        const expired = await mk('expired', new Date(now.getTime() - DAY));
        const revoked = await mk('revoked', new Date(now.getTime() + DAY));
        await store.refreshTokens.revoke(revoked.id, now);
        await mk('live', new Date(now.getTime() + DAY));
        await store.passwordResets.create({
          userId: ann.id,
          tokenHash: 'r-old',
          expiresAt: new Date(now.getTime() - 1),
        });
        await store.emailVerifications.create({
          userId: ann.id,
          tokenHash: 'v-old',
          expiresAt: new Date(now.getTime() - 1),
        });
        await store.passwordResets.create({
          userId: ann.id,
          tokenHash: 'r-new',
          expiresAt: new Date(now.getTime() + DAY),
        });
        const counts = await store.maintenance.purge(now, 30);
        expect(counts).toMatchObject({ refreshTokens: 1, oneTimeTokens: 2 });
        expect(await store.refreshTokens.findByHash('expired')).toBeNull();
        expect((await store.refreshTokens.findByHash('revoked'))?.id).toBe(revoked.id);
        expect(await store.refreshTokens.findByHash('live')).not.toBeNull();
        expect(await store.passwordResets.findByHash('r-old')).toBeNull();
        expect(await store.passwordResets.findByHash('r-new')).not.toBeNull();
        expect(expired.id).toBeTruthy();
      });

      it('does nothing when nothing is due', async () => {
        const ann = await user();
        await project(ann.id);
        expect(await store.maintenance.purge(new Date(), 30)).toEqual({
          projects: 0,
          users: 0,
          refreshTokens: 0,
          oneTimeTokens: 0,
        });
      });
    });
  });
}

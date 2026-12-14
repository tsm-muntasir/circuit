import {
  createEmptyDocument,
  createVoltageDividerDocument,
  generateProblem,
  solveProblem,
} from '@eee/circuit-engine';
import { PROJECT_FILE_FORMAT } from '@eee/schemas';
import { beforeEach, describe, expect, it } from 'vitest';
import type { UserRecord } from '../src/domain/records';
import { createMemoryStore } from '../src/repositories/memory.store';
import type { Store } from '../src/repositories/store';
import { ARGON2_PARAMETERS, hashPassword } from '../src/security/password';
import { createAccessTokenSigner, sha256 } from '../src/security/tokens';
import { AccountService } from '../src/services/account.service';
import { AuthService, REFRESH_REUSE_GRACE_MS, loginDelayMs } from '../src/services/auth.service';
import { FolderService, subtreeIds } from '../src/services/folder.service';
import { LearningService } from '../src/services/learning.service';
import { ProjectService, parseRevision } from '../src/services/project.service';

const meta = { ip: '203.0.113.5', userAgent: 'test' };
const password = 'correct horse battery';

let clock: Date;
let store: Store;
let slept: number[];
let auth: AuthService;

beforeEach(() => {
  clock = new Date('2026-03-01T10:00:00Z');
  const now = () => clock;
  store = createMemoryStore(now);
  slept = [];
  auth = new AuthService(store, createAccessTokenSigner('k'.repeat(40), 900, now), {
    refreshTokenTtlDays: 7,
    now,
    sleep: async (ms) => {
      slept.push(ms);
    },
  });
});

const advance = (ms: number): void => {
  clock = new Date(clock.getTime() + ms);
};

async function register(email = 'ann@example.com') {
  return auth.register({ email, password, displayName: 'Ann' }, meta);
}

describe('auth: register and login', () => {
  it('registers, stores only a hash, and starts a session', async () => {
    const session = await register();
    expect(session.user.email).toBe('ann@example.com');
    expect(session.user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(session.user.passwordHash).not.toContain(password);
    expect(session.expiresIn).toBe(900);
    expect(session.refreshExpiresAt.getTime() - clock.getTime()).toBe(7 * 24 * 3600 * 1000);
    expect((await auth.authenticate(session.accessToken)).id).toBe(session.user.id);
    const stored = await store.refreshTokens.findByHash(sha256(session.refreshToken));
    expect(stored?.userId).toBe(session.user.id);
    expect(await store.refreshTokens.findByHash(session.refreshToken)).toBeNull();
  });

  it('refuses a second account with the same address', async () => {
    await register();
    await expect(register()).rejects.toMatchObject({ status: 409, code: 'EMAIL_TAKEN' });
  });

  it('logs in with the right password and records the time', async () => {
    await register();
    advance(1000);
    const session = await auth.login({ email: 'ann@example.com', password }, meta);
    expect(session.user.lastLoginAt?.toISOString()).toBe(clock.toISOString());
  });

  it('gives the same answer for a wrong password and an unknown address', async () => {
    await register();
    const wrong = await auth
      .login({ email: 'ann@example.com', password: 'nope-nope-nope' }, meta)
      .catch((e: unknown) => e);
    const unknown = await auth
      .login({ email: 'zed@example.com', password }, meta)
      .catch((e: unknown) => e);
    expect(wrong).toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    expect(unknown).toMatchObject({
      status: 401,
      code: 'INVALID_CREDENTIALS',
      detail: (wrong as Error & { detail: string }).detail,
    });
  });

  it('slows down, without locking out, after five failed logins on an account', async () => {
    const { user } = await register();
    for (let i = 0; i < 5; i += 1) {
      await auth
        .login({ email: 'ann@example.com', password: 'wrong-wrong' }, meta)
        .catch(() => undefined);
    }
    expect(slept).toEqual([]);
    await auth
      .login({ email: 'ann@example.com', password: 'wrong-wrong' }, meta)
      .catch(() => undefined);
    expect(slept).toEqual([1000]);
    // The right password still works: it is a delay, not a lock-out.
    const session = await auth.login({ email: 'ann@example.com', password }, meta);
    expect(slept).toEqual([1000, 2000]);
    expect(session.user.id).toBe(user.id);
    // Failures older than 15 minutes no longer count.
    advance(15 * 60 * 1000 + 1);
    await auth.login({ email: 'ann@example.com', password }, meta);
    expect(slept).toEqual([1000, 2000]);
  });

  it('grows the delay to at most 30 seconds', () => {
    expect([4, 5, 6, 7, 8, 9, 10, 50].map(loginDelayMs)).toEqual([
      0, 1000, 2000, 4000, 8000, 16000, 30000, 30000,
    ]);
  });

  it('upgrades a hash made with weaker parameters when the user next logs in', async () => {
    const { user } = await register();
    await store.users.update(user.id, {
      passwordHash: await hashPassword(password, { ...ARGON2_PARAMETERS, memory: 4096, passes: 1 }),
    });
    const session = await auth.login({ email: 'ann@example.com', password }, meta);
    expect(session.user.passwordHash).toMatch(/m=19456,t=2,p=1/);
  });

  it('refuses a deleted account', async () => {
    const { user } = await register();
    await store.users.update(user.id, { deletedAt: clock });
    await expect(auth.login({ email: 'ann@example.com', password }, meta)).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
  });
});

describe('auth: refresh, rotation and reuse', () => {
  it('replaces the refresh token on every refresh, in the same family', async () => {
    const first = await register();
    const second = await auth.refresh(first.refreshToken, meta);
    expect(second.refreshToken).not.toBe(first.refreshToken);
    const a = await store.refreshTokens.findByHash(sha256(first.refreshToken));
    const b = await store.refreshTokens.findByHash(sha256(second.refreshToken));
    expect(a?.revokedAt).not.toBeNull();
    expect(b?.revokedAt).toBeNull();
    expect(b?.familyId).toBe(a?.familyId);
  });

  it('slides the expiry forward on each refresh', async () => {
    const first = await register();
    advance(3 * 24 * 3600 * 1000);
    const second = await auth.refresh(first.refreshToken, meta);
    expect(second.refreshExpiresAt.getTime()).toBe(clock.getTime() + 7 * 24 * 3600 * 1000);
  });

  it('treats a replaced token used later as stolen: the whole family is signed out', async () => {
    const first = await register();
    const second = await auth.refresh(first.refreshToken, meta);
    advance(REFRESH_REUSE_GRACE_MS + 1);
    await expect(auth.refresh(first.refreshToken, meta)).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_SESSION',
    });
    await expect(auth.refresh(second.refreshToken, meta)).rejects.toMatchObject({ status: 401 });
    // Both uses of a revoked token are recorded: the stolen one, and the newer one presented after the family ended.
    expect(await store.audit.countSince(first.user.id, 'auth.refresh_reuse', new Date(0))).toBe(2);
  });

  it('lets a second tab that refreshes at the same moment continue, instead of signing everyone out', async () => {
    const first = await register();
    const tabA = await auth.refresh(first.refreshToken, meta);
    advance(2000);
    const tabB = await auth.refresh(first.refreshToken, meta);
    expect(tabB.refreshToken).not.toBe(tabA.refreshToken);
    // Both continue to work.
    await auth.refresh(tabA.refreshToken, meta);
    await auth.refresh(tabB.refreshToken, meta);
  });

  it('does not let the grace period revive a family that was signed out', async () => {
    const first = await register();
    await auth.logout(first.refreshToken, meta);
    await expect(auth.refresh(first.refreshToken, meta)).rejects.toMatchObject({ status: 401 });
  });

  it('refuses an expired, an unknown and a missing refresh token', async () => {
    const first = await register();
    await expect(auth.refresh('made-up', meta)).rejects.toMatchObject({ status: 401 });
    await expect(auth.refresh(undefined, meta)).rejects.toMatchObject({ status: 401 });
    advance(7 * 24 * 3600 * 1000 + 1);
    await expect(auth.refresh(first.refreshToken, meta)).rejects.toMatchObject({ status: 401 });
  });

  it('logout signs out only that device', async () => {
    const laptop = await register();
    const phone = await auth.login({ email: 'ann@example.com', password }, meta);
    await auth.logout(laptop.refreshToken, meta);
    await expect(auth.refresh(laptop.refreshToken, meta)).rejects.toMatchObject({ status: 401 });
    await auth.refresh(phone.refreshToken, meta);
    await auth.logout(undefined, meta);
    await auth.logout('unknown', meta);
  });

  it('refuses an access token once the account is deleted, even before it expires', async () => {
    const { accessToken, user } = await register();
    await store.users.update(user.id, { deletedAt: clock });
    await expect(auth.authenticate(accessToken)).rejects.toMatchObject({ status: 401 });
    await expect(auth.authenticate(undefined)).rejects.toMatchObject({ status: 401 });
    await expect(auth.authenticate('garbage')).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_TOKEN',
    });
  });
});

describe('account', () => {
  const service = () => new AccountService(store, auth, () => clock);

  it('updates the profile, and an empty institution means none', async () => {
    const { user } = await register();
    const updated = await service().updateProfile(user, {
      displayName: 'Ann B',
      institution: '',
      theme: 'dark',
      symbolStandard: 'IEC',
    });
    expect(updated).toMatchObject({
      displayName: 'Ann B',
      institution: null,
      theme: 'dark',
      symbolStandard: 'IEC',
    });
  });

  it('changes the password only with the current one, and signs out every other session', async () => {
    const laptop = await register();
    const phone = await auth.login({ email: 'ann@example.com', password }, meta);
    await expect(
      service().changePassword(
        laptop.user,
        { currentPassword: 'wrong-wrong', newPassword: 'a new passphrase' },
        meta,
      ),
    ).rejects.toMatchObject({
      status: 422,
      errors: [{ path: 'currentPassword' }],
    });
    const session = await service().changePassword(
      laptop.user,
      { currentPassword: password, newPassword: 'a new passphrase' },
      meta,
    );
    await expect(auth.refresh(phone.refreshToken, meta)).rejects.toMatchObject({ status: 401 });
    await expect(auth.refresh(laptop.refreshToken, meta)).rejects.toMatchObject({ status: 401 });
    await auth.refresh(session.refreshToken, meta);
    await expect(auth.login({ email: 'ann@example.com', password }, meta)).rejects.toMatchObject({
      status: 401,
    });
    await auth.login({ email: 'ann@example.com', password: 'a new passphrase' }, meta);
  });

  it('deletes the account only with the password, ending every session', async () => {
    const session = await register();
    await expect(service().deleteAccount(session.user, 'wrong-wrong', meta)).rejects.toMatchObject({
      status: 422,
    });
    await service().deleteAccount(session.user, password, meta);
    await expect(auth.refresh(session.refreshToken, meta)).rejects.toMatchObject({ status: 401 });
    await expect(auth.authenticate(session.accessToken)).rejects.toMatchObject({ status: 401 });
    await expect(auth.login({ email: 'ann@example.com', password }, meta)).rejects.toMatchObject({
      status: 401,
    });
  });

  it('exports everything about the user and nothing secret', async () => {
    const { user } = await register();
    const projects = new ProjectService(store, { maxProjects: 10, maxVersions: 10 }, () => clock);
    const p = await projects.create(user, { name: 'Mine' });
    await projects.createVersion(user, p.id, 'first');
    const other = (await register('bob@example.com')).user;
    await projects.create(other, { name: "Bob's" });
    const data = await service().exportData(user);
    const text = JSON.stringify(data);
    expect(data).toMatchObject({
      format: 'eee-circuit-studio/account-export',
      user: { email: 'ann@example.com' },
    });
    expect(
      (data['projects'] as { name: string; versions: unknown[] }[]).map((x) => [
        x.name,
        x.versions.length,
      ]),
    ).toEqual([['Mine', 1]]);
    expect(text).not.toContain('argon2');
    expect(text).not.toContain("Bob's");
    expect(text).not.toContain('passwordHash');
  });
});

describe('projects', () => {
  let ann: UserRecord;
  let bob: UserRecord;
  let projects: ProjectService;
  let folders: FolderService;

  beforeEach(async () => {
    ann = (await register()).user;
    bob = (await register('bob@example.com')).user;
    projects = new ProjectService(store, { maxProjects: 3, maxVersions: 4 }, () => clock);
    folders = new FolderService(store, { maxFolders: 5, maxDepth: 3 }, () => clock);
  });

  it('creates an empty circuit with the project name, or keeps a given document', async () => {
    const empty = await projects.create(ann, { name: 'Blank' });
    expect(empty.draft.meta.name).toBe('Blank');
    expect(Object.keys(empty.draft.components)).toEqual([]);
    const { doc } = createVoltageDividerDocument();
    const given = await projects.create(ann, { name: 'Divider', document: doc });
    expect(Object.keys(given.draft.components).length).toBe(Object.keys(doc.components).length);
  });

  it("refuses a folder that is not the user's", async () => {
    const theirs = await folders.create(bob, { name: 'Theirs' });
    await expect(projects.create(ann, { name: 'X', folderId: theirs.id })).rejects.toMatchObject({
      status: 422,
      errors: [{ path: 'folderId' }],
    });
  });

  it('enforces the project limit, counting only projects outside the trash', async () => {
    const made = [
      await projects.create(ann, { name: 'a' }),
      await projects.create(ann, { name: 'b' }),
      await projects.create(ann, { name: 'c' }),
    ];
    await expect(projects.create(ann, { name: 'd' })).rejects.toMatchObject({
      status: 409,
      code: 'PROJECT_LIMIT',
    });
    await projects.remove(ann, made[0]!.id, false);
    await projects.create(ann, { name: 'd' });
    await expect(projects.restore(ann, made[0]!.id)).rejects.toMatchObject({
      code: 'PROJECT_LIMIT',
    });
  });

  it('reads the If-Match header in its usual forms', () => {
    expect(parseRevision('"3"')).toBe(3);
    expect(parseRevision('3')).toBe(3);
    expect(parseRevision('W/"12"')).toBe(12);
    expect(parseRevision(undefined)).toBeUndefined();
    expect(parseRevision('  ')).toBeUndefined();
    expect(parseRevision('"abc"')).toBe('invalid');
    expect(parseRevision('*')).toBe('invalid');
  });

  it('autosaves with a revision check: a stale save is refused with the current revision', async () => {
    const p = await projects.create(ann, { name: 'P' });
    const next = createEmptyDocument('d', 'Edited');
    const saved = await projects.saveDraft(ann, p.id, '"1"', next);
    expect(saved.draftRevision).toBe(2);
    await expect(projects.saveDraft(ann, p.id, '"1"', next)).rejects.toMatchObject({
      status: 409,
      code: 'REVISION_CONFLICT',
      extensions: { currentRevision: 2 },
    });
    await expect(projects.saveDraft(ann, p.id, undefined, next)).rejects.toMatchObject({
      status: 428,
    });
    await expect(projects.saveDraft(ann, p.id, 'nonsense', next)).rejects.toMatchObject({
      status: 400,
      code: 'BAD_IF_MATCH',
    });
    await expect(projects.saveDraft(bob, p.id, '"2"', next)).rejects.toMatchObject({ status: 404 });
  });

  it('keeps versions, and a restore saves the replaced draft first', async () => {
    const p = await projects.create(ann, { name: 'P' });
    const v1 = await projects.createVersion(ann, p.id, 'Working');
    await projects.saveDraft(ann, p.id, '"1"', createEmptyDocument('d', 'Broken'));
    const restored = await projects.restoreVersion(ann, p.id, v1.id);
    expect(restored.draft.meta.name).toBe('P');
    expect(restored.draftRevision).toBe(3);
    const versions = await projects.listVersions(ann, p.id);
    expect(versions.map((v) => [v.number, v.kind, v.label])).toEqual([
      [3, 'restore', 'Restored version 1'],
      [2, 'auto', 'Before restoring version 1'],
      [1, 'manual', 'Working'],
    ]);
    expect(versions.find((v) => v.number === 2)?.document.meta.name).toBe('Broken');
    // Four versions is the limit here: one more manual version fits, a restore (which adds two) would not.
    await projects.createVersion(ann, p.id, undefined);
    await expect(projects.restoreVersion(ann, p.id, v1.id)).rejects.toMatchObject({
      status: 409,
      code: 'VERSION_LIMIT',
    });
    await expect(projects.createVersion(ann, p.id, 'x')).rejects.toMatchObject({
      code: 'VERSION_LIMIT',
    });
    await expect(projects.getVersion(bob, p.id, v1.id)).rejects.toMatchObject({ status: 404 });
  });

  it('duplicates the draft but not the versions', async () => {
    const p = await projects.create(ann, { name: 'Original' });
    await projects.createVersion(ann, p.id, undefined);
    const copy = await projects.duplicate(ann, p.id, undefined);
    expect(copy.name).toBe('Original (copy)');
    expect(copy.draft.meta.name).toBe('Original (copy)');
    expect(copy.draft.id).not.toBe(p.draft.id);
    expect(await projects.listVersions(ann, copy.id)).toEqual([]);
    await expect(projects.duplicate(bob, p.id, undefined)).rejects.toMatchObject({ status: 404 });
  });

  it('moves to the trash, restores, and deletes for good', async () => {
    const p = await projects.create(ann, { name: 'P' });
    await projects.remove(ann, p.id, false);
    await expect(projects.get(ann, p.id)).rejects.toMatchObject({ status: 404 });
    expect(
      (await projects.list(ann, { trashed: true, sort: 'updatedAt', page: 1, pageSize: 20 })).total,
    ).toBe(1);
    await projects.restore(ann, p.id);
    await projects.get(ann, p.id);
    await projects.remove(ann, p.id, true);
    await expect(projects.restore(ann, p.id)).rejects.toMatchObject({ status: 404 });
    await expect(projects.remove(ann, p.id, true)).rejects.toMatchObject({ status: 404 });
  });

  it('exports a file that imports back to the same circuit', async () => {
    const { doc } = createVoltageDividerDocument();
    const p = await projects.create(ann, {
      name: 'Divider',
      description: 'Golden case 1',
      document: doc,
    });
    const file = await projects.exportFile(ann, p.id);
    expect(file.format).toBe(PROJECT_FILE_FORMAT);
    const imported = await projects.importFile(ann, JSON.parse(JSON.stringify(file)), {});
    expect(imported.name).toBe('Divider');
    expect(imported.description).toBe('Golden case 1');
    expect(imported.draft.components).toEqual(doc.components);
    expect(imported.draft.id).not.toBe(doc.id);
  });

  it('imports a bare circuit saved by the designer, and refuses anything that is not a valid circuit', async () => {
    const { doc } = createVoltageDividerDocument();
    const bare = await projects.importFile(ann, JSON.parse(JSON.stringify(doc)), {
      name: 'From file',
    });
    expect(bare.name).toBe('From file');
    for (const bad of [
      null,
      42,
      'text',
      {},
      { ...doc, schemaVersion: 99 },
      { format: PROJECT_FILE_FORMAT, document: { nope: true } },
    ]) {
      await expect(projects.importFile(ann, bad, {})).rejects.toMatchObject({
        status: 422,
        errors: [{ path: 'file' }],
      });
    }
  });

  it("never lets one user see, change or delete another user's project", async () => {
    const p = await projects.create(ann, { name: 'Private' });
    for (const attempt of [
      () => projects.get(bob, p.id),
      () => projects.update(bob, p.id, { name: 'x' }),
      () => projects.remove(bob, p.id, false),
      () => projects.remove(bob, p.id, true),
      () => projects.restore(bob, p.id),
      () => projects.listVersions(bob, p.id),
      () => projects.createVersion(bob, p.id, undefined),
      () => projects.exportFile(bob, p.id),
    ]) {
      await expect(attempt()).rejects.toMatchObject({ status: 404 });
    }
    expect((await projects.get(ann, p.id)).name).toBe('Private');
  });
});

describe('folders', () => {
  let ann: UserRecord;
  let folders: FolderService;
  let projects: ProjectService;

  beforeEach(async () => {
    ann = (await register()).user;
    folders = new FolderService(store, { maxFolders: 5, maxDepth: 3 }, () => clock);
    projects = new ProjectService(store, { maxProjects: 50, maxVersions: 10 }, () => clock);
  });

  it('refuses to move a folder into itself or into one of its own folders', async () => {
    const a = await folders.create(ann, { name: 'A' });
    const b = await folders.create(ann, { name: 'B', parentId: a.id });
    await expect(folders.update(ann, a.id, { parentId: a.id })).rejects.toMatchObject({
      status: 409,
      code: 'FOLDER_CYCLE',
    });
    await expect(folders.update(ann, a.id, { parentId: b.id })).rejects.toMatchObject({
      status: 409,
      code: 'FOLDER_CYCLE',
    });
    expect((await folders.update(ann, b.id, { parentId: null })).parentId).toBeNull();
  });

  it('limits nesting, counting the folders that move along', async () => {
    const a = await folders.create(ann, { name: 'A' });
    const b = await folders.create(ann, { name: 'B', parentId: a.id });
    const c = await folders.create(ann, { name: 'C', parentId: b.id });
    await expect(folders.create(ann, { name: 'D', parentId: c.id })).rejects.toMatchObject({
      code: 'FOLDER_TOO_DEEP',
    });
    const x = await folders.create(ann, { name: 'X' });
    await folders.create(ann, { name: 'Y', parentId: x.id });
    await expect(folders.update(ann, x.id, { parentId: b.id })).rejects.toMatchObject({
      code: 'FOLDER_TOO_DEEP',
    });
    await folders.update(ann, x.id, { parentId: a.id });
    await expect(folders.create(ann, { name: 'Z' })).rejects.toMatchObject({
      code: 'FOLDER_LIMIT',
    });
  });

  it('deleting a folder moves its projects, and those of its sub-folders, to the top level', async () => {
    const a = await folders.create(ann, { name: 'A' });
    const b = await folders.create(ann, { name: 'B', parentId: a.id });
    const p = await projects.create(ann, { name: 'deep', folderId: b.id });
    await folders.remove(ann, a.id, false);
    expect(await folders.list(ann)).toEqual([]);
    expect((await projects.get(ann, p.id)).folderId).toBeNull();
  });

  it('deleting with cascade puts the projects in the trash, where they can be restored', async () => {
    const a = await folders.create(ann, { name: 'A' });
    const p = await projects.create(ann, { name: 'inside', folderId: a.id });
    await folders.remove(ann, a.id, true);
    await expect(projects.get(ann, p.id)).rejects.toMatchObject({ status: 404 });
    const restored = await projects.restore(ann, p.id);
    expect(restored.folderId).toBeNull();
  });

  it('finds a subtree', () => {
    const at = new Date();
    const f = (id: string, parentId: string | null) => ({
      id,
      parentId,
      ownerId: 'o',
      name: id,
      createdAt: at,
      updatedAt: at,
    });
    expect(subtreeIds([f('a', null), f('b', 'a'), f('c', 'b'), f('d', null)], 'a').sort()).toEqual([
      'a',
      'b',
      'c',
    ]);
  });
});

describe('learning', () => {
  it('keeps the first completion date when a lesson is completed again', async () => {
    const { user } = await register();
    const learning = new LearningService(store, () => clock);
    const first = await learning.updateProgress(user, 'thevenin', 'completed', 3);
    advance(86_400_000);
    const again = await learning.updateProgress(user, 'thevenin', 'completed', 4);
    expect(again.completedAt?.toISOString()).toBe(first.completedAt?.toISOString());
    expect(
      (await learning.updateProgress(user, 'thevenin', 'in_progress', 1)).completedAt,
    ).toBeNull();
  });

  it('marks a practice answer by solving the circuit, and only the first attempt counts', async () => {
    const { user } = await register();
    const learning = new LearningService(store, () => clock);
    const problem = generateProblem({ template: 'voltage-divider', unknown: 'vout', seed: 5 })!;
    const solved = solveProblem({
      template: 'voltage-divider',
      unknown: 'vout',
      values: problem.values,
    });
    if (solved.status !== 'ok') throw new Error('unsolvable');
    const ref = { template: 'voltage-divider', unknown: 'vout', seed: problem.seed };

    const wrong = await learning.attempt(user, {
      ...ref,
      answer: String(solved.answer.value * 1000),
    });
    expect(wrong).toMatchObject({ status: 'incorrect', kind: 'prefix', counted: true });
    expect(wrong.message).not.toContain(String(solved.answer.value).slice(0, 4));
    const right = await learning.attempt(user, { ...ref, answer: String(solved.answer.value) });
    expect(right).toMatchObject({ status: 'correct', counted: false });
    const unreadable = await learning.attempt(user, { ...ref, answer: 'about six' });
    expect(unreadable).toMatchObject({ status: 'unreadable', counted: false });

    const other = { template: 'voltage-divider', unknown: 'vout', seed: problem.seed + 100 };
    const otherProblem = generateProblem(other)!;
    const otherSolved = solveProblem({
      template: 'voltage-divider',
      unknown: 'vout',
      values: otherProblem.values,
    });
    if (otherSolved.status !== 'ok') throw new Error('unsolvable');
    await learning.attempt(user, {
      ...other,
      seed: otherProblem.seed,
      answer: String(otherSolved.answer.value),
    });

    expect(await learning.scores(user)).toEqual([
      { topic: 'voltage-divider/vout', attempts: 2, correct: 1 },
    ]);
    await expect(
      learning.attempt(user, { template: 'nope', unknown: 'x', seed: 1, answer: '1' }),
    ).rejects.toMatchObject({ status: 404 });
  });
});

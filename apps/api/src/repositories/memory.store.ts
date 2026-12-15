import { randomUUID } from 'node:crypto';
import type {
  AuditRecord,
  FolderRecord,
  LabSessionRecord,
  LabSessionSummaryRecord,
  LessonProgressRecord,
  NoteRecord,
  OneTimeTokenRecord,
  PracticeAttemptRecord,
  ProjectRecord,
  RefreshTokenRecord,
  RunRecord,
  UserRecord,
  VersionRecord,
} from '../domain/records';
import type { OneTimeTokenRepository, Store } from './store';
import type { RunSummaryRecord } from '../domain/records';

/**
 * An in-memory store with the same behaviour as the PostgreSQL one. Tests use it, and the same contract tests run
 * against both (test/store.contract.test.ts), so the two cannot drift apart. Records are copied in and out, so a
 * caller can never change stored data by mutating what it was given.
 */

interface State {
  users: Map<string, UserRecord>;
  tokens: Map<string, RefreshTokenRecord>;
  audit: AuditRecord[];
  projects: Map<string, ProjectRecord>;
  versions: Map<string, VersionRecord>;
  folders: Map<string, FolderRecord>;
  progress: Map<string, LessonProgressRecord>;
  attempts: PracticeAttemptRecord[];
  runs: Map<string, RunRecord>;
  notes: Map<string, NoteRecord>;
  labSessions: Map<string, LabSessionRecord>;
  favoriteComponents: Map<string, Set<string>>;
  favoriteTools: Map<string, Set<string>>;
  recentTools: Map<string, { useCount: number; lastUsedAt: Date }>;
  resetTokens: Map<string, OneTimeTokenRecord>;
  verifyTokens: Map<string, OneTimeTokenRecord>;
}

const copy = <T>(value: T): T => structuredClone(value);

function emptyState(): State {
  return {
    users: new Map(),
    tokens: new Map(),
    audit: [],
    projects: new Map(),
    versions: new Map(),
    folders: new Map(),
    progress: new Map(),
    attempts: [],
    runs: new Map(),
    notes: new Map(),
    labSessions: new Map(),
    favoriteComponents: new Map(),
    favoriteTools: new Map(),
    recentTools: new Map(),
    resetTokens: new Map(),
    verifyTokens: new Map(),
  };
}

const byUpdatedThenId = (a: ProjectRecord, b: ProjectRecord): number =>
  b.updatedAt.getTime() - a.updatedAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const byNameThenId = (a: ProjectRecord, b: ProjectRecord): number =>
  a.name.localeCompare(b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const newestSaved = (a: LabSessionRecord, b: LabSessionRecord): number =>
  b.updatedAt.getTime() - a.updatedAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function toLabSummary(session: LabSessionRecord): LabSessionSummaryRecord {
  const { document: _omitted, ...summary } = session;
  void _omitted;
  return structuredClone(summary);
}

const newestFirst = (a: RunRecord, b: RunRecord): number =>
  b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function toRunSummary(run: RunRecord): RunSummaryRecord {
  const { result: _omitted, ...summary } = run;
  void _omitted;
  return structuredClone(summary);
}

function oneTimeTokens(
  map: () => Map<string, OneTimeTokenRecord>,
  stamp: () => Date,
): OneTimeTokenRepository {
  return {
    create: async (token) => {
      const record: OneTimeTokenRecord = {
        id: randomUUID(),
        ...copy(token),
        usedAt: null,
        createdAt: stamp(),
      };
      map().set(record.id, record);
      return copy(record);
    },
    findByHash: async (hash) => copy([...map().values()].find((t) => t.tokenHash === hash) ?? null),
    consume: async (id, at) => {
      const token = map().get(id);
      if (token === undefined || token.usedAt !== null) return false;
      token.usedAt = new Date(at.getTime());
      return true;
    },
    deleteForUser: async (userId) => {
      for (const [id, t] of map()) if (t.userId === userId) map().delete(id);
    },
  };
}

export function createMemoryStore(now: () => Date = () => new Date()): Store {
  let state = emptyState();
  const stamp = (): Date => new Date(now().getTime());
  const ownedProject = (ownerId: string, id: string): ProjectRecord | undefined => {
    const project = state.projects.get(id);
    return project !== undefined && project.ownerId === ownerId ? project : undefined;
  };

  /** Like the database's cascades: a deleted project takes its versions and runs, and its notes lose the link. */
  const dropProject = (id: string): void => {
    state.projects.delete(id);
    for (const [versionId, version] of state.versions)
      if (version.projectId === id) state.versions.delete(versionId);
    for (const [runId, run] of state.runs) if (run.projectId === id) state.runs.delete(runId);
    for (const note of state.notes.values()) if (note.projectId === id) note.projectId = null;
  };

  const store: Store = {
    users: {
      create: async (user) => {
        if ([...state.users.values()].some((u) => u.email === user.email)) return 'duplicate';
        const at = stamp();
        const record: UserRecord = {
          id: randomUUID(),
          ...user,
          role: 'student',
          institution: null,
          theme: 'system',
          symbolStandard: 'ANSI',
          emailVerifiedAt: null,
          createdAt: at,
          updatedAt: at,
          lastLoginAt: null,
          deletedAt: null,
        };
        state.users.set(record.id, record);
        return copy(record);
      },
      findByEmail: async (email) =>
        copy([...state.users.values()].find((u) => u.email === email) ?? null),
      findById: async (id) => copy(state.users.get(id) ?? null),
      update: async (id, patch) => {
        const user = state.users.get(id);
        if (user === undefined) return null;
        Object.assign(user, copy(patch), { updatedAt: stamp() });
        return copy(user);
      },
    },

    refreshTokens: {
      create: async (token) => {
        const record: RefreshTokenRecord = {
          id: randomUUID(),
          ...token,
          revokedAt: null,
          createdAt: stamp(),
        };
        state.tokens.set(record.id, record);
        return copy(record);
      },
      findByHash: async (hash) =>
        copy([...state.tokens.values()].find((t) => t.tokenHash === hash) ?? null),
      revoke: async (id, at) => {
        const token = state.tokens.get(id);
        if (token === undefined || token.revokedAt !== null) return false;
        token.revokedAt = new Date(at.getTime());
        return true;
      },
      revokeFamily: async (familyId, at) => {
        for (const token of state.tokens.values()) {
          if (token.familyId === familyId && token.revokedAt === null)
            token.revokedAt = new Date(at.getTime());
        }
      },
      revokeAllForUser: async (userId, at) => {
        for (const token of state.tokens.values()) {
          if (token.userId === userId && token.revokedAt === null)
            token.revokedAt = new Date(at.getTime());
        }
      },
      listLive: async (userId, at) =>
        copy(
          [...state.tokens.values()]
            .filter((t) => t.userId === userId && t.revokedAt === null && t.expiresAt > at)
            .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
        ),
      familyHasLiveToken: async (familyId, at) =>
        [...state.tokens.values()].some(
          (t) => t.familyId === familyId && t.revokedAt === null && t.expiresAt > at,
        ),
    },

    audit: {
      record: async (entry) => {
        state.audit.push({
          id: randomUUID(),
          userId: entry.userId,
          action: entry.action,
          ip: entry.ip,
          meta: copy(entry.meta ?? null),
          createdAt: stamp(),
        });
      },
      countSince: async (userId, action, since) =>
        state.audit.filter(
          (a) => a.userId === userId && a.action === action && a.createdAt >= since,
        ).length,
      listForUser: async (userId) => copy(state.audit.filter((a) => a.userId === userId)),
    },

    projects: {
      create: async (project) => {
        const at = stamp();
        const record: ProjectRecord = {
          id: randomUUID(),
          ...copy(project),
          isFavorite: false,
          draftRevision: 1,
          createdAt: at,
          updatedAt: at,
          deletedAt: null,
        };
        state.projects.set(record.id, record);
        return copy(record);
      },
      countActive: async (ownerId) =>
        [...state.projects.values()].filter((p) => p.ownerId === ownerId && p.deletedAt === null)
          .length,
      list: async (ownerId, filter) => {
        const q = filter.q?.toLowerCase();
        const matches = [...state.projects.values()].filter(
          (p) =>
            p.ownerId === ownerId &&
            (filter.trashed ? p.deletedAt !== null : p.deletedAt === null) &&
            (filter.folderId === undefined ||
              (filter.folderId === 'root'
                ? p.folderId === null
                : p.folderId === filter.folderId)) &&
            (filter.favorite === undefined || p.isFavorite === filter.favorite) &&
            (q === undefined || q === '' || p.name.toLowerCase().includes(q)),
        );
        matches.sort(filter.sort === 'name' ? byNameThenId : byUpdatedThenId);
        return {
          items: copy(matches.slice(filter.skip, filter.skip + filter.take)),
          total: matches.length,
        };
      },
      listAll: async (ownerId) =>
        copy(
          [...state.projects.values()].filter((p) => p.ownerId === ownerId).sort(byUpdatedThenId),
        ),
      get: async (ownerId, id, options) => {
        const project = ownedProject(ownerId, id);
        if (
          project === undefined ||
          (project.deletedAt !== null && options?.includeTrashed !== true)
        )
          return null;
        return copy(project);
      },
      update: async (ownerId, id, patch) => {
        const project = ownedProject(ownerId, id);
        if (project === undefined || project.deletedAt !== null) return null;
        Object.assign(project, copy(patch), { updatedAt: stamp() });
        return copy(project);
      },
      saveDraft: async (ownerId, id, expected, document, schemaVersion) => {
        const project = ownedProject(ownerId, id);
        if (project === undefined || project.deletedAt !== null) return { kind: 'not_found' };
        if (project.draftRevision !== expected)
          return { kind: 'conflict', currentRevision: project.draftRevision };
        Object.assign(project, {
          draft: copy(document),
          schemaVersion,
          draftRevision: project.draftRevision + 1,
          updatedAt: stamp(),
        });
        return { kind: 'saved', project: copy(project) };
      },
      replaceDraft: async (ownerId, id, document, schemaVersion) => {
        const project = ownedProject(ownerId, id);
        if (project === undefined || project.deletedAt !== null) return null;
        Object.assign(project, {
          draft: copy(document),
          schemaVersion,
          draftRevision: project.draftRevision + 1,
          updatedAt: stamp(),
        });
        return copy(project);
      },
      setTrashed: async (ownerId, id, deletedAt) => {
        const project = ownedProject(ownerId, id);
        if (project === undefined) return null;
        Object.assign(project, {
          deletedAt: deletedAt === null ? null : new Date(deletedAt.getTime()),
          updatedAt: stamp(),
        });
        return copy(project);
      },
      purge: async (ownerId, id) => {
        if (ownedProject(ownerId, id) === undefined) return false;
        dropProject(id);
        return true;
      },
      trashInFolders: async (ownerId, folderIds, at) => {
        let count = 0;
        for (const p of state.projects.values()) {
          if (
            p.ownerId === ownerId &&
            p.deletedAt === null &&
            p.folderId !== null &&
            folderIds.includes(p.folderId)
          ) {
            p.deletedAt = new Date(at.getTime());
            p.updatedAt = stamp();
            count += 1;
          }
        }
        return count;
      },
      moveOutOfFolders: async (ownerId, folderIds) => {
        let count = 0;
        for (const p of state.projects.values()) {
          if (p.ownerId === ownerId && p.folderId !== null && folderIds.includes(p.folderId)) {
            p.folderId = null;
            count += 1;
          }
        }
        return count;
      },
    },

    versions: {
      create: async (ownerId, projectId, version) => {
        if (ownedProject(ownerId, projectId) === undefined) return null;
        const numbers = [...state.versions.values()]
          .filter((v) => v.projectId === projectId)
          .map((v) => v.number);
        const record: VersionRecord = {
          id: randomUUID(),
          projectId,
          number: Math.max(0, ...numbers) + 1,
          ...copy(version),
          createdAt: stamp(),
        };
        state.versions.set(record.id, record);
        return copy(record);
      },
      list: async (ownerId, projectId) =>
        ownedProject(ownerId, projectId) === undefined
          ? []
          : copy(
              [...state.versions.values()]
                .filter((v) => v.projectId === projectId)
                .sort((a, b) => b.number - a.number),
            ),
      get: async (ownerId, projectId, versionId) => {
        const version = state.versions.get(versionId);
        return ownedProject(ownerId, projectId) === undefined ||
          version === undefined ||
          version.projectId !== projectId
          ? null
          : copy(version);
      },
      count: async (ownerId, projectId) =>
        ownedProject(ownerId, projectId) === undefined
          ? 0
          : [...state.versions.values()].filter((v) => v.projectId === projectId).length,
      listAllForOwner: async (ownerId) =>
        copy(
          [...state.versions.values()]
            .filter((v) => state.projects.get(v.projectId)?.ownerId === ownerId)
            .sort((a, b) => a.number - b.number),
        ),
    },

    folders: {
      list: async (ownerId) =>
        copy(
          [...state.folders.values()]
            .filter((f) => f.ownerId === ownerId)
            .sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1)),
        ),
      get: async (ownerId, id) => {
        const folder = state.folders.get(id);
        return folder !== undefined && folder.ownerId === ownerId ? copy(folder) : null;
      },
      create: async (folder) => {
        const at = stamp();
        const record: FolderRecord = { id: randomUUID(), ...folder, createdAt: at, updatedAt: at };
        state.folders.set(record.id, record);
        return copy(record);
      },
      update: async (ownerId, id, patch) => {
        const folder = state.folders.get(id);
        if (folder === undefined || folder.ownerId !== ownerId) return null;
        Object.assign(folder, copy(patch), { updatedAt: stamp() });
        return copy(folder);
      },
      deleteMany: async (ownerId, ids) => {
        let count = 0;
        for (const id of ids) {
          const folder = state.folders.get(id);
          if (folder !== undefined && folder.ownerId === ownerId) {
            state.folders.delete(id);
            count += 1;
          }
        }
        // Like the database's SetNull rule: projects left in a deleted folder go to the root.
        for (const p of state.projects.values())
          if (p.folderId !== null && !state.folders.has(p.folderId)) p.folderId = null;
        return count;
      },
    },

    learning: {
      listProgress: async (userId) =>
        copy(
          [...state.progress.values()]
            .filter((p) => p.userId === userId)
            .sort((a, b) => a.lessonSlug.localeCompare(b.lessonSlug)),
        ),
      upsertProgress: async (userId, lessonSlug, progress) => {
        const record: LessonProgressRecord = {
          userId,
          lessonSlug,
          ...copy(progress),
          updatedAt: stamp(),
        };
        state.progress.set(`${userId}/${lessonSlug}`, record);
        return copy(record);
      },
      recordAttempt: async (attempt) => {
        const record: PracticeAttemptRecord = {
          id: randomUUID(),
          ...copy(attempt),
          createdAt: stamp(),
        };
        state.attempts.push(record);
        return copy(record);
      },
      countAttempts: async (userId, problemId, seed) =>
        state.attempts.filter(
          (a) => a.userId === userId && a.problemId === problemId && a.variantSeed === seed,
        ).length,
      listAttempts: async (userId) => copy(state.attempts.filter((a) => a.userId === userId)),
    },

    runs: {
      create: async (ownerId, run) => {
        if (ownedProject(ownerId, run.projectId) === undefined) return null;
        const record: RunRecord = { id: randomUUID(), ...copy(run), createdAt: stamp() };
        state.runs.set(record.id, record);
        return copy(record);
      },
      list: async (ownerId, projectId) =>
        ownedProject(ownerId, projectId) === undefined
          ? []
          : [...state.runs.values()]
              .filter((r) => r.projectId === projectId)
              .sort(newestFirst)
              .map(toRunSummary),
      listRecent: async (ownerId, limit) =>
        [...state.runs.values()]
          .filter((r) => {
            const project = ownedProject(ownerId, r.projectId);
            return project !== undefined && project.deletedAt === null;
          })
          .sort(newestFirst)
          .slice(0, limit)
          .map(toRunSummary),
      get: async (ownerId, id) => {
        const run = state.runs.get(id);
        return run !== undefined && ownedProject(ownerId, run.projectId) !== undefined
          ? copy(run)
          : null;
      },
      delete: async (ownerId, id) => {
        const run = state.runs.get(id);
        if (run === undefined || ownedProject(ownerId, run.projectId) === undefined) return false;
        return state.runs.delete(id);
      },
      count: async (ownerId, projectId) =>
        ownedProject(ownerId, projectId) === undefined
          ? 0
          : [...state.runs.values()].filter((r) => r.projectId === projectId).length,
    },

    notes: {
      create: async (note) => {
        if (note.projectId !== null && ownedProject(note.userId, note.projectId) === undefined)
          return null;
        const at = stamp();
        const record: NoteRecord = {
          id: randomUUID(),
          ...copy(note),
          createdAt: at,
          updatedAt: at,
        };
        state.notes.set(record.id, record);
        return copy(record);
      },
      list: async (userId, filter) =>
        copy(
          [...state.notes.values()]
            .filter(
              (n) =>
                n.userId === userId &&
                (filter.projectId === undefined || n.projectId === filter.projectId) &&
                (filter.lessonSlug === undefined || n.lessonSlug === filter.lessonSlug),
            )
            .sort(
              (a, b) =>
                b.updatedAt.getTime() - a.updatedAt.getTime() ||
                (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
            ),
        ),
      get: async (userId, id) => {
        const note = state.notes.get(id);
        return note !== undefined && note.userId === userId ? copy(note) : null;
      },
      update: async (userId, id, patch) => {
        const note = state.notes.get(id);
        if (note === undefined || note.userId !== userId) return null;
        Object.assign(note, copy(patch), { updatedAt: stamp() });
        return copy(note);
      },
      delete: async (userId, id) => {
        const note = state.notes.get(id);
        return note !== undefined && note.userId === userId ? state.notes.delete(id) : false;
      },
      count: async (userId) => [...state.notes.values()].filter((n) => n.userId === userId).length,
    },

    labSessions: {
      create: async (session) => {
        const at = stamp();
        const record: LabSessionRecord = {
          id: randomUUID(),
          ...copy(session),
          status: 'in-progress',
          revision: 1,
          createdAt: at,
          updatedAt: at,
        };
        state.labSessions.set(record.id, record);
        return copy(record);
      },
      list: async (userId, filter) => {
        const all = [...state.labSessions.values()]
          .filter(
            (x) =>
              x.userId === userId &&
              (filter.status === undefined || x.status === filter.status) &&
              (filter.experimentSlug === undefined || x.experimentSlug === filter.experimentSlug),
          )
          .sort(newestSaved);
        const start = (filter.page - 1) * filter.pageSize;
        return {
          data: all.slice(start, start + filter.pageSize).map(toLabSummary),
          total: all.length,
        };
      },
      get: async (userId, id) => {
        const session = state.labSessions.get(id);
        return session !== undefined && session.userId === userId ? copy(session) : null;
      },
      saveDocument: async (userId, id, expected, document, schemaVersion, partCount) => {
        const session = state.labSessions.get(id);
        if (session === undefined || session.userId !== userId) return { kind: 'not_found' };
        if (session.revision !== expected)
          return { kind: 'conflict', currentRevision: session.revision };
        Object.assign(session, {
          document: copy(document),
          schemaVersion,
          partCount,
          revision: session.revision + 1,
          updatedAt: stamp(),
        });
        return { kind: 'saved', session: copy(session) };
      },
      update: async (userId, id, patch) => {
        const session = state.labSessions.get(id);
        if (session === undefined || session.userId !== userId) return null;
        Object.assign(session, patch, { updatedAt: stamp() });
        return copy(session);
      },
      delete: async (userId, id) => {
        const session = state.labSessions.get(id);
        return session !== undefined && session.userId === userId
          ? state.labSessions.delete(id)
          : false;
      },
      count: async (userId) =>
        [...state.labSessions.values()].filter((x) => x.userId === userId).length,
      listAll: async (userId) =>
        [...state.labSessions.values()]
          .filter((x) => x.userId === userId)
          .sort(newestSaved)
          .map(copy),
    },

    favorites: {
      listComponents: async (userId) => [...(state.favoriteComponents.get(userId) ?? [])].sort(),
      addComponent: async (userId, type) => {
        state.favoriteComponents.set(
          userId,
          (state.favoriteComponents.get(userId) ?? new Set()).add(type),
        );
      },
      removeComponent: async (userId, type) => {
        state.favoriteComponents.get(userId)?.delete(type);
      },
      listTools: async (userId) => [...(state.favoriteTools.get(userId) ?? [])].sort(),
      addTool: async (userId, toolId) => {
        state.favoriteTools.set(userId, (state.favoriteTools.get(userId) ?? new Set()).add(toolId));
      },
      removeTool: async (userId, toolId) => {
        state.favoriteTools.get(userId)?.delete(toolId);
      },
      recordToolUse: async (userId, toolId, at) => {
        const key = `${userId}/${toolId}`;
        const current = state.recentTools.get(key);
        state.recentTools.set(key, {
          useCount: (current?.useCount ?? 0) + 1,
          lastUsedAt: new Date(at.getTime()),
        });
      },
      listRecentTools: async (userId, limit) =>
        [...state.recentTools]
          .filter(([key]) => key.startsWith(`${userId}/`))
          .map(([key, v]) => ({ toolId: key.slice(userId.length + 1), ...copy(v) }))
          .sort(
            (a, b) =>
              b.lastUsedAt.getTime() - a.lastUsedAt.getTime() || (a.toolId < b.toolId ? -1 : 1),
          )
          .slice(0, limit),
    },

    passwordResets: oneTimeTokens(() => state.resetTokens, stamp),
    emailVerifications: oneTimeTokens(() => state.verifyTokens, stamp),

    maintenance: {
      purge: async (now, graceDays) => {
        const cutoff = new Date(now.getTime() - graceDays * 86_400_000);
        const counts = { projects: 0, users: 0, refreshTokens: 0, oneTimeTokens: 0 };
        for (const p of [...state.projects.values()]) {
          if (p.deletedAt !== null && p.deletedAt < cutoff) {
            dropProject(p.id);
            counts.projects += 1;
          }
        }
        for (const u of [...state.users.values()]) {
          if (u.deletedAt === null || u.deletedAt >= cutoff) continue;
          for (const p of [...state.projects.values()]) if (p.ownerId === u.id) dropProject(p.id);
          for (const [id, f] of state.folders) if (f.ownerId === u.id) state.folders.delete(id);
          for (const [id, t] of state.tokens) if (t.userId === u.id) state.tokens.delete(id);
          for (const [id, n] of state.notes) if (n.userId === u.id) state.notes.delete(id);
          for (const [id, l] of state.labSessions)
            if (l.userId === u.id) state.labSessions.delete(id);
          for (const key of [...state.progress.keys()])
            if (key.startsWith(`${u.id}/`)) state.progress.delete(key);
          state.attempts = state.attempts.filter((a) => a.userId !== u.id);
          state.favoriteComponents.delete(u.id);
          state.favoriteTools.delete(u.id);
          for (const key of [...state.recentTools.keys()])
            if (key.startsWith(`${u.id}/`)) state.recentTools.delete(key);
          for (const map of [state.resetTokens, state.verifyTokens])
            for (const [id, t] of map) if (t.userId === u.id) map.delete(id);
          state.users.delete(u.id);
          counts.users += 1;
        }
        for (const [id, t] of state.tokens) {
          if (t.expiresAt < now) {
            state.tokens.delete(id);
            counts.refreshTokens += 1;
          }
        }
        for (const map of [state.resetTokens, state.verifyTokens]) {
          for (const [id, t] of map) {
            if (t.expiresAt < now) {
              map.delete(id);
              counts.oneTimeTokens += 1;
            }
          }
        }
        return counts;
      },
    },

    transaction: async (work) => {
      const before = copy(state);
      try {
        return await work(store);
      } catch (error) {
        state = before;
        throw error;
      }
    },
  };
  return store;
}

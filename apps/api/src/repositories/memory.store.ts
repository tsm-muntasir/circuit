import { randomUUID } from 'node:crypto';
import type {
  AuditRecord,
  FolderRecord,
  LessonProgressRecord,
  PracticeAttemptRecord,
  ProjectRecord,
  RefreshTokenRecord,
  UserRecord,
  VersionRecord,
} from '../domain/records';
import type { Store } from './store';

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
  };
}

const byUpdatedThenId = (a: ProjectRecord, b: ProjectRecord): number =>
  b.updatedAt.getTime() - a.updatedAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const byNameThenId = (a: ProjectRecord, b: ProjectRecord): number =>
  a.name.localeCompare(b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function createMemoryStore(now: () => Date = () => new Date()): Store {
  let state = emptyState();
  const stamp = (): Date => new Date(now().getTime());
  const ownedProject = (ownerId: string, id: string): ProjectRecord | undefined => {
    const project = state.projects.get(id);
    return project !== undefined && project.ownerId === ownerId ? project : undefined;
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
        state.projects.delete(id);
        for (const [versionId, version] of state.versions)
          if (version.projectId === id) state.versions.delete(versionId);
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

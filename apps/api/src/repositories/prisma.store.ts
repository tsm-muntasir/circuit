import type { SchematicDocument } from '@eee/circuit-engine';
import { Prisma } from '@prisma/client';
import type {
  AuditLog,
  CircuitVersion,
  Folder,
  LabSession,
  LessonProgress,
  Note,
  PracticeAttempt,
  PrismaClient,
  Project,
  RefreshToken,
  SimulationRun,
  User,
} from '@prisma/client';
import type {
  AuditRecord,
  FolderRecord,
  LabSessionRecord,
  LabSessionSummaryRecord,
  LessonProgressRecord,
  LessonStatus,
  NoteRecord,
  OneTimeTokenRecord,
  PracticeAttemptRecord,
  ProjectRecord,
  RefreshTokenRecord,
  RunKind,
  RunRecord,
  RunSummaryRecord,
  SymbolStandard,
  Theme,
  UserRecord,
  UserRole,
  VersionKind,
  VersionRecord,
} from '../domain/records';
import type { OneTimeTokenRepository, Store, UserPatch } from './store';

/** The PostgreSQL store. Every query that touches a user's data has the owner's id in its `where`. */

type Db = PrismaClient | Prisma.TransactionClient;

const ROLE_FROM: Record<User['role'], UserRole> = {
  STUDENT: 'student',
  INSTRUCTOR: 'instructor',
  ADMIN: 'admin',
};
const THEME_FROM: Record<User['theme'], Theme> = { SYSTEM: 'system', LIGHT: 'light', DARK: 'dark' };
const THEME_TO: Record<Theme, User['theme']> = { system: 'SYSTEM', light: 'LIGHT', dark: 'DARK' };
const KIND_FROM: Record<CircuitVersion['kind'], VersionKind> = {
  MANUAL: 'manual',
  AUTO: 'auto',
  RESTORE: 'restore',
};
const KIND_TO: Record<VersionKind, CircuitVersion['kind']> = {
  manual: 'MANUAL',
  auto: 'AUTO',
  restore: 'RESTORE',
};
const STATUS_FROM: Record<LessonProgress['status'], LessonStatus> = {
  NOT_STARTED: 'not_started',
  IN_PROGRESS: 'in_progress',
  COMPLETED: 'completed',
};
const STATUS_TO: Record<LessonStatus, LessonProgress['status']> = {
  not_started: 'NOT_STARTED',
  in_progress: 'IN_PROGRESS',
  completed: 'COMPLETED',
};

const json = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;

function isCode(error: unknown, code: string): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

const RUN_KIND_FROM: Record<SimulationRun['kind'], RunKind> = {
  DC_OP: 'dc',
  AC_SINGLE: 'ac',
  AC_SWEEP: 'ac-sweep',
  TRANSIENT: 'transient',
  THEOREM: 'theorem',
  METHOD: 'method',
};
const RUN_KIND_TO: Record<RunKind, SimulationRun['kind']> = {
  dc: 'DC_OP',
  ac: 'AC_SINGLE',
  'ac-sweep': 'AC_SWEEP',
  transient: 'TRANSIENT',
  theorem: 'THEOREM',
  method: 'METHOD',
};
const toRunSummary = (r: Omit<SimulationRun, 'result'>): RunSummaryRecord => ({
  id: r.id,
  projectId: r.projectId,
  versionId: r.versionId,
  userId: r.userId,
  kind: RUN_KIND_FROM[r.kind],
  status: r.status === 'COMPLETED' ? 'completed' : 'failed',
  config: r.config as Record<string, unknown>,
  diagnostics: r.diagnostics,
  engineVersion: r.engineVersion,
  verified: r.verified,
  durationMs: r.durationMs,
  createdAt: r.createdAt,
});
const toRun = (r: SimulationRun): RunRecord => ({ ...toRunSummary(r), result: r.result });
/** Every column but the result, which can be large. */
const RUN_SUMMARY_SELECT = {
  id: true,
  projectId: true,
  versionId: true,
  userId: true,
  kind: true,
  status: true,
  config: true,
  diagnostics: true,
  engineVersion: true,
  verified: true,
  durationMs: true,
  createdAt: true,
} as const;
const toNote = (n: Note): NoteRecord => ({ ...n });

const LAB_STATUS_FROM: Record<LabSession['status'], LabSessionRecord['status']> = {
  IN_PROGRESS: 'in-progress',
  SUBMITTED: 'submitted',
};
const LAB_STATUS_TO: Record<LabSessionRecord['status'], LabSession['status']> = {
  'in-progress': 'IN_PROGRESS',
  submitted: 'SUBMITTED',
};
const LAB_MODE_FROM: Record<LabSession['mode'], LabSessionRecord['mode']> = {
  LEARNING: 'learning',
  ASSESSMENT: 'assessment',
};
const LAB_MODE_TO: Record<LabSessionRecord['mode'], LabSession['mode']> = {
  learning: 'LEARNING',
  assessment: 'ASSESSMENT',
};
const toLabSummary = (l: Omit<LabSession, 'document'>): LabSessionSummaryRecord => ({
  id: l.id,
  userId: l.userId,
  name: l.name,
  experimentSlug: l.experimentSlug,
  mode: LAB_MODE_FROM[l.mode],
  status: LAB_STATUS_FROM[l.status],
  schemaVersion: l.schemaVersion,
  revision: l.revision,
  partCount: l.partCount,
  createdAt: l.createdAt,
  updatedAt: l.updatedAt,
});
const toLab = (l: LabSession): LabSessionRecord => ({
  ...toLabSummary(l),
  document: l.document as unknown as LabSessionRecord['document'],
});
/** Every column but the document, which can be large. */
const LAB_SUMMARY_SELECT = {
  id: true,
  userId: true,
  name: true,
  experimentSlug: true,
  mode: true,
  status: true,
  schemaVersion: true,
  revision: true,
  partCount: true,
  createdAt: true,
  updatedAt: true,
} as const;
/** Prisma needs an explicit marker for a JSON column set to null. */
const jsonOrNull = (value: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull =>
  value === null || value === undefined ? Prisma.DbNull : json(value);

interface TokenDelegate {
  create(args: {
    data: { userId: string; tokenHash: string; expiresAt: Date };
  }): Promise<OneTimeTokenRecord>;
  findUnique(args: { where: { tokenHash: string } }): Promise<OneTimeTokenRecord | null>;
  updateMany(args: {
    where: { id: string; usedAt: null };
    data: { usedAt: Date };
  }): Promise<{ count: number }>;
  deleteMany(args: { where: { userId: string } }): Promise<{ count: number }>;
}

function oneTimeTokens(delegate: TokenDelegate): OneTimeTokenRepository {
  return {
    create: (token) => delegate.create({ data: token }),
    findByHash: (tokenHash) => delegate.findUnique({ where: { tokenHash } }),
    consume: async (id, at) =>
      (await delegate.updateMany({ where: { id, usedAt: null }, data: { usedAt: at } })).count > 0,
    deleteForUser: async (userId) => {
      await delegate.deleteMany({ where: { userId } });
    },
  };
}

const toUser = (u: User): UserRecord => ({
  id: u.id,
  email: u.email,
  passwordHash: u.passwordHash,
  displayName: u.displayName,
  role: ROLE_FROM[u.role],
  institution: u.institution,
  theme: THEME_FROM[u.theme],
  symbolStandard: u.symbolStandard as SymbolStandard,
  emailVerifiedAt: u.emailVerifiedAt,
  createdAt: u.createdAt,
  updatedAt: u.updatedAt,
  lastLoginAt: u.lastLoginAt,
  deletedAt: u.deletedAt,
});
const toToken = (t: RefreshToken): RefreshTokenRecord => ({ ...t });
const toProject = (p: Project): ProjectRecord => ({
  id: p.id,
  ownerId: p.ownerId,
  folderId: p.folderId,
  name: p.name,
  description: p.description,
  isFavorite: p.isFavorite,
  draft: p.draft as unknown as SchematicDocument,
  draftRevision: p.draftRevision,
  schemaVersion: p.schemaVersion,
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
  deletedAt: p.deletedAt,
});
const toVersion = (v: CircuitVersion): VersionRecord => ({
  id: v.id,
  projectId: v.projectId,
  number: v.number,
  label: v.label,
  kind: KIND_FROM[v.kind],
  document: v.document as unknown as SchematicDocument,
  schemaVersion: v.schemaVersion,
  createdById: v.createdById,
  createdAt: v.createdAt,
});
const toFolder = (f: Folder): FolderRecord => ({ ...f });
const toProgress = (p: LessonProgress): LessonProgressRecord => ({
  userId: p.userId,
  lessonSlug: p.lessonSlug,
  status: STATUS_FROM[p.status],
  lastStepIndex: p.lastStepIndex,
  completedAt: p.completedAt,
  updatedAt: p.updatedAt,
});
const toAttempt = (a: PracticeAttempt): PracticeAttemptRecord => ({
  id: a.id,
  userId: a.userId,
  problemId: a.problemId,
  variantSeed: a.variantSeed,
  answer: a.answer as unknown as { text: string },
  isCorrect: a.isCorrect,
  score: a.score,
  createdAt: a.createdAt,
});
const toAudit = (a: AuditLog): AuditRecord => ({
  id: a.id,
  userId: a.userId,
  action: a.action,
  ip: a.ip,
  meta: (a.meta ?? null) as Record<string, unknown> | null,
  createdAt: a.createdAt,
});

function userData(patch: UserPatch): Prisma.UserUpdateInput {
  const { theme, ...rest } = patch;
  return { ...rest, ...(theme !== undefined && { theme: THEME_TO[theme] }) };
}

/** `root` is the client that can open transactions; inside a transaction it is null. */
export function createPrismaStore(db: Db, root: PrismaClient | null = db as PrismaClient): Store {
  const store: Store = {
    users: {
      create: async (user) => {
        try {
          return toUser(await db.user.create({ data: user }));
        } catch (error) {
          if (isCode(error, 'P2002')) return 'duplicate';
          throw error;
        }
      },
      findByEmail: async (email) => {
        const u = await db.user.findUnique({ where: { email } });
        return u === null ? null : toUser(u);
      },
      findById: async (id) => {
        const u = await db.user.findUnique({ where: { id } });
        return u === null ? null : toUser(u);
      },
      update: async (id, patch) => {
        try {
          return toUser(await db.user.update({ where: { id }, data: userData(patch) }));
        } catch (error) {
          if (isCode(error, 'P2025')) return null;
          throw error;
        }
      },
    },

    refreshTokens: {
      create: async (token) => toToken(await db.refreshToken.create({ data: token })),
      findByHash: async (tokenHash) => {
        const t = await db.refreshToken.findUnique({ where: { tokenHash } });
        return t === null ? null : toToken(t);
      },
      revoke: async (id, at) =>
        (
          await db.refreshToken.updateMany({
            where: { id, revokedAt: null },
            data: { revokedAt: at },
          })
        ).count === 1,
      revokeFamily: async (familyId, at) => {
        await db.refreshToken.updateMany({
          where: { familyId, revokedAt: null },
          data: { revokedAt: at },
        });
      },
      revokeAllForUser: async (userId, at) => {
        await db.refreshToken.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: at },
        });
      },
      listLive: async (userId, at) =>
        (
          await db.refreshToken.findMany({
            where: { userId, revokedAt: null, expiresAt: { gt: at } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          })
        ).map(toToken),
      familyHasLiveToken: async (familyId, at) =>
        (await db.refreshToken.count({
          where: { familyId, revokedAt: null, expiresAt: { gt: at } },
        })) > 0,
    },

    audit: {
      record: async (entry) => {
        await db.auditLog.create({
          data: {
            userId: entry.userId,
            action: entry.action,
            ip: entry.ip,
            ...(entry.meta !== undefined && { meta: json(entry.meta) }),
          },
        });
      },
      countSince: (userId, action, since) =>
        db.auditLog.count({ where: { userId, action, createdAt: { gte: since } } }),
      listForUser: async (userId) =>
        (await db.auditLog.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } })).map(
          toAudit,
        ),
    },

    projects: {
      create: async (project) =>
        toProject(await db.project.create({ data: { ...project, draft: json(project.draft) } })),
      countActive: (ownerId) => db.project.count({ where: { ownerId, deletedAt: null } }),
      list: async (ownerId, filter) => {
        const where: Prisma.ProjectWhereInput = {
          ownerId,
          deletedAt: filter.trashed ? { not: null } : null,
          ...(filter.folderId !== undefined && {
            folderId: filter.folderId === 'root' ? null : filter.folderId,
          }),
          ...(filter.favorite !== undefined && { isFavorite: filter.favorite }),
          ...(filter.q !== undefined &&
            filter.q !== '' && { name: { contains: filter.q, mode: 'insensitive' } }),
        };
        const orderBy: Prisma.ProjectOrderByWithRelationInput[] =
          filter.sort === 'name'
            ? [{ name: 'asc' }, { id: 'asc' }]
            : [{ updatedAt: 'desc' }, { id: 'asc' }];
        const [items, total] = await Promise.all([
          db.project.findMany({ where, orderBy, skip: filter.skip, take: filter.take }),
          db.project.count({ where }),
        ]);
        return { items: items.map(toProject), total };
      },
      listAll: async (ownerId) =>
        (
          await db.project.findMany({
            where: { ownerId },
            orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
          })
        ).map(toProject),
      get: async (ownerId, id, options) => {
        const p = await db.project.findFirst({
          where: { id, ownerId, ...(options?.includeTrashed !== true && { deletedAt: null }) },
        });
        return p === null ? null : toProject(p);
      },
      update: async (ownerId, id, patch) => {
        const { count } = await db.project.updateMany({
          where: { id, ownerId, deletedAt: null },
          data: { ...patch, updatedAt: new Date() },
        });
        if (count === 0) return null;
        return toProject((await db.project.findFirst({ where: { id, ownerId } }))!);
      },
      saveDraft: async (ownerId, id, expected, document, schemaVersion) => {
        const { count } = await db.project.updateMany({
          where: { id, ownerId, deletedAt: null, draftRevision: expected },
          data: {
            draft: json(document),
            schemaVersion,
            draftRevision: { increment: 1 },
            updatedAt: new Date(),
          },
        });
        const current = await db.project.findFirst({ where: { id, ownerId, deletedAt: null } });
        if (current === null) return { kind: 'not_found' };
        if (count === 0) return { kind: 'conflict', currentRevision: current.draftRevision };
        return { kind: 'saved', project: toProject(current) };
      },
      replaceDraft: async (ownerId, id, document, schemaVersion) => {
        const { count } = await db.project.updateMany({
          where: { id, ownerId, deletedAt: null },
          data: {
            draft: json(document),
            schemaVersion,
            draftRevision: { increment: 1 },
            updatedAt: new Date(),
          },
        });
        if (count === 0) return null;
        return toProject((await db.project.findFirst({ where: { id, ownerId } }))!);
      },
      setTrashed: async (ownerId, id, deletedAt) => {
        const { count } = await db.project.updateMany({
          where: { id, ownerId },
          data: { deletedAt, updatedAt: new Date() },
        });
        if (count === 0) return null;
        return toProject((await db.project.findFirst({ where: { id, ownerId } }))!);
      },
      purge: async (ownerId, id) =>
        (await db.project.deleteMany({ where: { id, ownerId } })).count === 1,
      trashInFolders: async (ownerId, folderIds, at) =>
        (
          await db.project.updateMany({
            where: { ownerId, deletedAt: null, folderId: { in: folderIds } },
            data: { deletedAt: at, updatedAt: new Date() },
          })
        ).count,
      moveOutOfFolders: async (ownerId, folderIds) =>
        (
          await db.project.updateMany({
            where: { ownerId, folderId: { in: folderIds } },
            data: { folderId: null },
          })
        ).count,
    },

    versions: {
      create: async (ownerId, projectId, version) => {
        const write = async (tx: Db): Promise<VersionRecord | null> => {
          const owned = await tx.project.findFirst({
            where: { id: projectId, ownerId },
            select: { id: true },
          });
          if (owned === null) return null;
          const { _max } = await tx.circuitVersion.aggregate({
            where: { projectId },
            _max: { number: true },
          });
          const created = await tx.circuitVersion.create({
            data: {
              projectId,
              number: (_max.number ?? 0) + 1,
              label: version.label,
              kind: KIND_TO[version.kind],
              document: json(version.document),
              schemaVersion: version.schemaVersion,
              createdById: version.createdById,
            },
          });
          return toVersion(created);
        };
        if (root === null) return write(db);
        // Two saves racing for the same number: the unique index rejects one, which then takes the next number.
        for (let attempt = 0; ; attempt += 1) {
          try {
            return await root.$transaction((tx) => write(tx));
          } catch (error) {
            if (!isCode(error, 'P2002') || attempt >= 4) throw error;
          }
        }
      },
      list: async (ownerId, projectId) =>
        (
          await db.circuitVersion.findMany({
            where: { projectId, project: { ownerId } },
            orderBy: { number: 'desc' },
          })
        ).map(toVersion),
      get: async (ownerId, projectId, versionId) => {
        const v = await db.circuitVersion.findFirst({
          where: { id: versionId, projectId, project: { ownerId } },
        });
        return v === null ? null : toVersion(v);
      },
      count: (ownerId, projectId) =>
        db.circuitVersion.count({ where: { projectId, project: { ownerId } } }),
      listAllForOwner: async (ownerId) =>
        (
          await db.circuitVersion.findMany({
            where: { project: { ownerId } },
            orderBy: [{ projectId: 'asc' }, { number: 'asc' }],
          })
        ).map(toVersion),
    },

    folders: {
      list: async (ownerId) =>
        (
          await db.folder.findMany({
            where: { ownerId },
            orderBy: [{ name: 'asc' }, { id: 'asc' }],
          })
        ).map(toFolder),
      get: async (ownerId, id) => {
        const f = await db.folder.findFirst({ where: { id, ownerId } });
        return f === null ? null : toFolder(f);
      },
      create: async (folder) => toFolder(await db.folder.create({ data: folder })),
      update: async (ownerId, id, patch) => {
        const { count } = await db.folder.updateMany({
          where: { id, ownerId },
          data: { ...patch, updatedAt: new Date() },
        });
        if (count === 0) return null;
        return toFolder((await db.folder.findFirst({ where: { id, ownerId } }))!);
      },
      deleteMany: async (ownerId, ids) =>
        (await db.folder.deleteMany({ where: { ownerId, id: { in: ids } } })).count,
    },

    learning: {
      listProgress: async (userId) =>
        (
          await db.lessonProgress.findMany({ where: { userId }, orderBy: { lessonSlug: 'asc' } })
        ).map(toProgress),
      upsertProgress: async (userId, lessonSlug, progress) => {
        const data = {
          status: STATUS_TO[progress.status],
          lastStepIndex: progress.lastStepIndex,
          completedAt: progress.completedAt,
        };
        return toProgress(
          await db.lessonProgress.upsert({
            where: { userId_lessonSlug: { userId, lessonSlug } },
            create: { userId, lessonSlug, ...data },
            update: data,
          }),
        );
      },
      recordAttempt: async (attempt) =>
        toAttempt(
          await db.practiceAttempt.create({ data: { ...attempt, answer: json(attempt.answer) } }),
        ),
      countAttempts: (userId, problemId, variantSeed) =>
        db.practiceAttempt.count({ where: { userId, problemId, variantSeed } }),
      listAttempts: async (userId) =>
        (
          await db.practiceAttempt.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } })
        ).map(toAttempt),
    },

    runs: {
      create: async (ownerId, run) => {
        const owned = await db.project.findFirst({
          where: { id: run.projectId, ownerId },
          select: { id: true },
        });
        if (owned === null) return null;
        return toRun(
          await db.simulationRun.create({
            data: {
              projectId: run.projectId,
              versionId: run.versionId,
              userId: run.userId,
              kind: RUN_KIND_TO[run.kind],
              status: run.status === 'completed' ? 'COMPLETED' : 'FAILED',
              config: json(run.config),
              result: jsonOrNull(run.result),
              diagnostics: jsonOrNull(run.diagnostics),
              engineVersion: run.engineVersion,
              verified: run.verified,
              durationMs: run.durationMs,
            },
          }),
        );
      },
      list: async (ownerId, projectId) =>
        (
          await db.simulationRun.findMany({
            where: { projectId, project: { ownerId } },
            orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
            select: RUN_SUMMARY_SELECT,
          })
        ).map(toRunSummary),
      listRecent: async (ownerId, limit) =>
        (
          await db.simulationRun.findMany({
            where: { project: { ownerId, deletedAt: null } },
            orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
            take: limit,
            select: RUN_SUMMARY_SELECT,
          })
        ).map(toRunSummary),
      get: async (ownerId, id) => {
        const run = await db.simulationRun.findFirst({ where: { id, project: { ownerId } } });
        return run === null ? null : toRun(run);
      },
      delete: async (ownerId, id) =>
        (await db.simulationRun.deleteMany({ where: { id, project: { ownerId } } })).count > 0,
      count: (ownerId, projectId) =>
        db.simulationRun.count({ where: { projectId, project: { ownerId } } }),
    },

    notes: {
      create: async (note) => {
        if (note.projectId !== null) {
          const owned = await db.project.findFirst({
            where: { id: note.projectId, ownerId: note.userId },
            select: { id: true },
          });
          if (owned === null) return null;
        }
        return toNote(await db.note.create({ data: note }));
      },
      list: async (userId, filter) =>
        (
          await db.note.findMany({
            where: {
              userId,
              ...(filter.projectId !== undefined && { projectId: filter.projectId }),
              ...(filter.lessonSlug !== undefined && { lessonSlug: filter.lessonSlug }),
            },
            orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
          })
        ).map(toNote),
      get: async (userId, id) => {
        const note = await db.note.findFirst({ where: { id, userId } });
        return note === null ? null : toNote(note);
      },
      update: async (userId, id, patch) => {
        const { count } = await db.note.updateMany({
          where: { id, userId },
          data: { ...patch, updatedAt: new Date() },
        });
        if (count === 0) return null;
        return toNote((await db.note.findFirst({ where: { id, userId } }))!);
      },
      delete: async (userId, id) => (await db.note.deleteMany({ where: { id, userId } })).count > 0,
      count: (userId) => db.note.count({ where: { userId } }),
    },

    labSessions: {
      create: async (session) =>
        toLab(
          await db.labSession.create({
            data: {
              userId: session.userId,
              name: session.name,
              experimentSlug: session.experimentSlug,
              mode: LAB_MODE_TO[session.mode],
              document: json(session.document),
              schemaVersion: session.schemaVersion,
              partCount: session.partCount,
            },
          }),
        ),
      list: async (userId, filter) => {
        const where = {
          userId,
          ...(filter.status !== undefined && { status: LAB_STATUS_TO[filter.status] }),
          ...(filter.experimentSlug !== undefined && { experimentSlug: filter.experimentSlug }),
        };
        const [rows, total] = await Promise.all([
          db.labSession.findMany({
            where,
            select: LAB_SUMMARY_SELECT,
            orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
            skip: (filter.page - 1) * filter.pageSize,
            take: filter.pageSize,
          }),
          db.labSession.count({ where }),
        ]);
        return { data: rows.map(toLabSummary), total };
      },
      get: async (userId, id) => {
        const row = await db.labSession.findFirst({ where: { id, userId } });
        return row === null ? null : toLab(row);
      },
      saveDocument: async (userId, id, expected, document, schemaVersion, partCount) => {
        const { count } = await db.labSession.updateMany({
          where: { id, userId, revision: expected },
          data: {
            document: json(document),
            schemaVersion,
            partCount,
            revision: { increment: 1 },
            updatedAt: new Date(),
          },
        });
        const current = await db.labSession.findFirst({ where: { id, userId } });
        if (current === null) return { kind: 'not_found' };
        if (count === 0) return { kind: 'conflict', currentRevision: current.revision };
        return { kind: 'saved', session: toLab(current) };
      },
      update: async (userId, id, patch) => {
        const { count } = await db.labSession.updateMany({
          where: { id, userId },
          data: {
            ...(patch.name !== undefined && { name: patch.name }),
            ...(patch.mode !== undefined && { mode: LAB_MODE_TO[patch.mode] }),
            updatedAt: new Date(),
          },
        });
        if (count === 0) return null;
        return toLab((await db.labSession.findFirst({ where: { id, userId } }))!);
      },
      delete: async (userId, id) =>
        (await db.labSession.deleteMany({ where: { id, userId } })).count > 0,
      count: (userId) => db.labSession.count({ where: { userId } }),
      listAll: async (userId) =>
        (
          await db.labSession.findMany({
            where: { userId },
            orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
          })
        ).map(toLab),
    },

    favorites: {
      listComponents: async (userId) =>
        (
          await db.favoriteComponent.findMany({
            where: { userId },
            orderBy: { componentType: 'asc' },
          })
        ).map((f) => f.componentType),
      addComponent: async (userId, componentType) => {
        await db.favoriteComponent.createMany({
          data: [{ userId, componentType }],
          skipDuplicates: true,
        });
      },
      removeComponent: async (userId, componentType) => {
        await db.favoriteComponent.deleteMany({ where: { userId, componentType } });
      },
      listTools: async (userId) =>
        (await db.favoriteTool.findMany({ where: { userId }, orderBy: { toolId: 'asc' } })).map(
          (f) => f.toolId,
        ),
      addTool: async (userId, toolId) => {
        await db.favoriteTool.createMany({ data: [{ userId, toolId }], skipDuplicates: true });
      },
      removeTool: async (userId, toolId) => {
        await db.favoriteTool.deleteMany({ where: { userId, toolId } });
      },
      recordToolUse: async (userId, toolId, at) => {
        await db.recentTool.upsert({
          where: { userId_toolId: { userId, toolId } },
          create: { userId, toolId, useCount: 1, lastUsedAt: at },
          update: { useCount: { increment: 1 }, lastUsedAt: at },
        });
      },
      listRecentTools: async (userId, limit) =>
        (
          await db.recentTool.findMany({
            where: { userId },
            orderBy: [{ lastUsedAt: 'desc' }, { toolId: 'asc' }],
            take: limit,
          })
        ).map((t) => ({ toolId: t.toolId, useCount: t.useCount, lastUsedAt: t.lastUsedAt })),
    },

    passwordResets: oneTimeTokens(db.passwordResetToken as unknown as TokenDelegate),
    emailVerifications: oneTimeTokens(db.emailVerificationToken as unknown as TokenDelegate),

    maintenance: {
      purge: async (now, graceDays) => {
        const cutoff = new Date(now.getTime() - graceDays * 86_400_000);
        // Trashed projects first, so that what a purged account owned is not counted twice.
        const projects = (await db.project.deleteMany({ where: { deletedAt: { lt: cutoff } } }))
          .count;
        const users = (await db.user.deleteMany({ where: { deletedAt: { lt: cutoff } } })).count;
        const refreshTokens = (
          await db.refreshToken.deleteMany({ where: { expiresAt: { lt: now } } })
        ).count;
        const oneTimeTokens =
          (await db.passwordResetToken.deleteMany({ where: { expiresAt: { lt: now } } })).count +
          (await db.emailVerificationToken.deleteMany({ where: { expiresAt: { lt: now } } })).count;
        return { projects, users, refreshTokens, oneTimeTokens };
      },
    },

    transaction: async (work) => {
      if (root === null) return work(store);
      return root.$transaction((tx) => work(createPrismaStore(tx, null)));
    },
  };
  return store;
}

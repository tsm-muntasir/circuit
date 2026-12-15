import type { SchematicDocument } from '@eee/circuit-engine';
import type { BenchDocument } from '@eee/lab-core';
import type {
  AuditRecord,
  FolderRecord,
  LabMode,
  LabSessionRecord,
  LabSessionStatus,
  LabSessionSummaryRecord,
  LessonProgressRecord,
  LessonStatus,
  NoteRecord,
  OneTimeTokenRecord,
  PracticeAttemptRecord,
  ProjectRecord,
  PurgeCounts,
  RecentToolRecord,
  RefreshTokenRecord,
  RunKind,
  RunRecord,
  RunSummaryRecord,
  SymbolStandard,
  Theme,
  UserRecord,
  VersionKind,
  VersionRecord,
} from '../domain/records';

/**
 * Persistence ports. Every call that reads or writes a user's data takes the owner's id, and the implementation
 * puts it in the query itself. There is no "load by id, then check the owner" anywhere (docs/02 section 7), so a
 * forgotten check cannot leak another user's project.
 */

export interface NewUser {
  email: string;
  passwordHash: string;
  displayName: string;
}

export type UserPatch = Partial<{
  passwordHash: string;
  displayName: string;
  institution: string | null;
  theme: Theme;
  symbolStandard: SymbolStandard;
  lastLoginAt: Date;
  deletedAt: Date;
  emailVerifiedAt: Date;
}>;

export interface UserRepository {
  /** `duplicate` when the e-mail is taken. */
  create(user: NewUser): Promise<UserRecord | 'duplicate'>;
  findByEmail(email: string): Promise<UserRecord | null>;
  findById(id: string): Promise<UserRecord | null>;
  update(id: string, patch: UserPatch): Promise<UserRecord | null>;
}

export interface NewRefreshToken {
  userId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
  userAgent: string | null;
}

export interface RefreshTokenRepository {
  create(token: NewRefreshToken): Promise<RefreshTokenRecord>;
  findByHash(tokenHash: string): Promise<RefreshTokenRecord | null>;
  /**
   * Revoke one token if it is not revoked yet. Returns true only for the call that revoked it, so two requests
   * racing to rotate the same token cannot both succeed.
   */
  revoke(id: string, at: Date): Promise<boolean>;
  revokeFamily(familyId: string, at: Date): Promise<void>;
  revokeAllForUser(userId: string, at: Date): Promise<void>;
  /** Whether the family still has a token that is neither revoked nor expired. */
  familyHasLiveToken(familyId: string, at: Date): Promise<boolean>;
  /** Tokens that are neither revoked nor expired, oldest first. One per signed-in device. */
  listLive(userId: string, at: Date): Promise<RefreshTokenRecord[]>;
}

export interface NewAuditEntry {
  userId: string | null;
  action: string;
  ip: string | null;
  meta?: Record<string, unknown>;
}

export interface AuditRepository {
  record(entry: NewAuditEntry): Promise<void>;
  countSince(userId: string, action: string, since: Date): Promise<number>;
  listForUser(userId: string): Promise<AuditRecord[]>;
}

export interface NewProject {
  ownerId: string;
  folderId: string | null;
  name: string;
  description: string | null;
  draft: SchematicDocument;
  schemaVersion: number;
}

export type ProjectPatch = Partial<{
  name: string;
  description: string | null;
  folderId: string | null;
  isFavorite: boolean;
}>;

export interface ProjectFilter {
  /** A folder id, `root` for projects in no folder, or undefined for all. */
  folderId?: string;
  q?: string;
  favorite?: boolean;
  trashed: boolean;
  sort: 'updatedAt' | 'name';
  skip: number;
  take: number;
}

export type SaveDraftOutcome =
  | { kind: 'saved'; project: ProjectRecord }
  | { kind: 'conflict'; currentRevision: number }
  | { kind: 'not_found' };

export interface ProjectRepository {
  create(project: NewProject): Promise<ProjectRecord>;
  /** Projects that are not in the trash. */
  countActive(ownerId: string): Promise<number>;
  list(ownerId: string, filter: ProjectFilter): Promise<{ items: ProjectRecord[]; total: number }>;
  listAll(ownerId: string): Promise<ProjectRecord[]>;
  get(
    ownerId: string,
    id: string,
    options?: { includeTrashed?: boolean },
  ): Promise<ProjectRecord | null>;
  update(ownerId: string, id: string, patch: ProjectPatch): Promise<ProjectRecord | null>;
  /**
   * Replace the draft only if its revision is still `expectedRevision`, and add one to the revision. The check and
   * the write are one statement, so two tabs saving at once cannot both win.
   */
  saveDraft(
    ownerId: string,
    id: string,
    expectedRevision: number,
    document: SchematicDocument,
    schemaVersion: number,
  ): Promise<SaveDraftOutcome>;
  /** Replace the draft whatever its revision (a restore), adding one to the revision. */
  replaceDraft(
    ownerId: string,
    id: string,
    document: SchematicDocument,
    schemaVersion: number,
  ): Promise<ProjectRecord | null>;
  setTrashed(ownerId: string, id: string, deletedAt: Date | null): Promise<ProjectRecord | null>;
  /** Delete for good. Returns false when there was nothing to delete. */
  purge(ownerId: string, id: string): Promise<boolean>;
  /** Move to the trash every active project in these folders. */
  trashInFolders(ownerId: string, folderIds: string[], at: Date): Promise<number>;
  /** Take every project out of these folders, to the root. */
  moveOutOfFolders(ownerId: string, folderIds: string[]): Promise<number>;
}

export interface NewVersion {
  label: string | null;
  kind: VersionKind;
  document: SchematicDocument;
  schemaVersion: number;
  createdById: string;
}

export interface VersionRepository {
  /** Numbered one more than the project's highest version. `null` when the project is not the owner's. */
  create(ownerId: string, projectId: string, version: NewVersion): Promise<VersionRecord | null>;
  /** Newest first. */
  list(ownerId: string, projectId: string): Promise<VersionRecord[]>;
  get(ownerId: string, projectId: string, versionId: string): Promise<VersionRecord | null>;
  count(ownerId: string, projectId: string): Promise<number>;
  listAllForOwner(ownerId: string): Promise<VersionRecord[]>;
}

export interface FolderRepository {
  list(ownerId: string): Promise<FolderRecord[]>;
  get(ownerId: string, id: string): Promise<FolderRecord | null>;
  create(folder: { ownerId: string; parentId: string | null; name: string }): Promise<FolderRecord>;
  update(
    ownerId: string,
    id: string,
    patch: Partial<{ name: string; parentId: string | null }>,
  ): Promise<FolderRecord | null>;
  /** Delete these folders. Callers delete a whole subtree at once. */
  deleteMany(ownerId: string, ids: string[]): Promise<number>;
}

export interface LearningRepository {
  listProgress(userId: string): Promise<LessonProgressRecord[]>;
  upsertProgress(
    userId: string,
    lessonSlug: string,
    progress: { status: LessonStatus; lastStepIndex: number; completedAt: Date | null },
  ): Promise<LessonProgressRecord>;
  recordAttempt(
    attempt: Omit<PracticeAttemptRecord, 'id' | 'createdAt'>,
  ): Promise<PracticeAttemptRecord>;
  /** Number of attempts on this problem and seed so far, so only the first one counts toward the score. */
  countAttempts(userId: string, problemId: string, variantSeed: number): Promise<number>;
  listAttempts(userId: string): Promise<PracticeAttemptRecord[]>;
}

export interface NewRun {
  projectId: string;
  versionId: string | null;
  userId: string;
  kind: RunKind;
  status: 'completed' | 'failed';
  config: Record<string, unknown>;
  result: unknown;
  diagnostics: unknown;
  engineVersion: string;
  verified: boolean | null;
  durationMs: number;
}

export interface RunRepository {
  /** Null when the project is not the owner's. */
  create(ownerId: string, run: NewRun): Promise<RunRecord | null>;
  /** Newest first, without results. Empty when the project is not the owner's. */
  list(ownerId: string, projectId: string): Promise<RunSummaryRecord[]>;
  /** Newest first across the owner's projects that are not in the trash. */
  listRecent(ownerId: string, limit: number): Promise<RunSummaryRecord[]>;
  get(ownerId: string, id: string): Promise<RunRecord | null>;
  delete(ownerId: string, id: string): Promise<boolean>;
  count(ownerId: string, projectId: string): Promise<number>;
}

export interface NewNote {
  userId: string;
  projectId: string | null;
  lessonSlug: string | null;
  title: string;
  body: string;
}

export interface NoteRepository {
  /** Null when `projectId` is given and is not the owner's. */
  create(note: NewNote): Promise<NoteRecord | null>;
  /** Newest edit first. Filters combine with "and". */
  list(
    userId: string,
    filter: { projectId?: string | undefined; lessonSlug?: string | undefined },
  ): Promise<NoteRecord[]>;
  get(userId: string, id: string): Promise<NoteRecord | null>;
  update(
    userId: string,
    id: string,
    patch: Partial<{ title: string; body: string }>,
  ): Promise<NoteRecord | null>;
  delete(userId: string, id: string): Promise<boolean>;
  count(userId: string): Promise<number>;
}

export interface NewLabSession {
  userId: string;
  name: string;
  experimentSlug: string | null;
  mode: LabMode;
  document: BenchDocument;
  schemaVersion: number;
  partCount: number;
}

export type SaveLabOutcome =
  | { kind: 'saved'; session: LabSessionRecord }
  | { kind: 'conflict'; currentRevision: number }
  | { kind: 'not_found' };

export interface LabSessionRepository {
  create(session: NewLabSession): Promise<LabSessionRecord>;
  /** Most recently saved first. Never reads the documents. */
  list(
    userId: string,
    filter: {
      status?: LabSessionStatus | undefined;
      experimentSlug?: string | undefined;
      page: number;
      pageSize: number;
    },
  ): Promise<{ data: LabSessionSummaryRecord[]; total: number }>;
  get(userId: string, id: string): Promise<LabSessionRecord | null>;
  /** Writes only when the stored revision is `expected`, so a stale tab cannot overwrite newer work. */
  saveDocument(
    userId: string,
    id: string,
    expected: number,
    document: BenchDocument,
    schemaVersion: number,
    partCount: number,
  ): Promise<SaveLabOutcome>;
  update(
    userId: string,
    id: string,
    patch: Partial<{ name: string; mode: LabMode }>,
  ): Promise<LabSessionRecord | null>;
  delete(userId: string, id: string): Promise<boolean>;
  count(userId: string): Promise<number>;
  /** Every session with its document, for the data export. */
  listAll(userId: string): Promise<LabSessionRecord[]>;
}

export interface FavoriteRepository {
  listComponents(userId: string): Promise<string[]>;
  /** Idempotent. */
  addComponent(userId: string, componentType: string): Promise<void>;
  removeComponent(userId: string, componentType: string): Promise<void>;
  listTools(userId: string): Promise<string[]>;
  addTool(userId: string, toolId: string): Promise<void>;
  removeTool(userId: string, toolId: string): Promise<void>;
  /** Counts a use of a tool and notes when. */
  recordToolUse(userId: string, toolId: string, at: Date): Promise<void>;
  /** Most recently used first. */
  listRecentTools(userId: string, limit: number): Promise<RecentToolRecord[]>;
}

export interface NewOneTimeToken {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
}

export interface OneTimeTokenRepository {
  create(token: NewOneTimeToken): Promise<OneTimeTokenRecord>;
  findByHash(tokenHash: string): Promise<OneTimeTokenRecord | null>;
  /** Mark it used if it was not. True only for the call that used it, so a link cannot be used twice. */
  consume(id: string, at: Date): Promise<boolean>;
  /** Used or not, tokens of this user are no longer needed: remove them all. */
  deleteForUser(userId: string): Promise<void>;
}

export interface MaintenanceRepository {
  /**
   * Remove what has outlived its time: projects and accounts in the trash for more than `graceDays`, and tokens
   * that have expired. Revoked refresh tokens that have not expired are kept, because reuse detection needs them.
   */
  purge(now: Date, graceDays: number): Promise<PurgeCounts>;
}

export interface Store {
  users: UserRepository;
  refreshTokens: RefreshTokenRepository;
  audit: AuditRepository;
  projects: ProjectRepository;
  versions: VersionRepository;
  folders: FolderRepository;
  learning: LearningRepository;
  runs: RunRepository;
  notes: NoteRepository;
  labSessions: LabSessionRepository;
  favorites: FavoriteRepository;
  passwordResets: OneTimeTokenRepository;
  emailVerifications: OneTimeTokenRepository;
  maintenance: MaintenanceRepository;
  /** Run several writes so that either all happen or none do. */
  transaction<T>(work: (store: Store) => Promise<T>): Promise<T>;
}

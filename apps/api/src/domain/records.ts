import type { SchematicDocument } from '@eee/circuit-engine';
import type { BenchDocument } from '@eee/lab-core';

/**
 * What the repositories store and return. The service layer works with these, never with Prisma's generated
 * types, so the same services run on PostgreSQL and on the in-memory store used by tests.
 */

export type UserRole = 'student' | 'instructor' | 'admin';
export type Theme = 'system' | 'light' | 'dark';
export type SymbolStandard = 'ANSI' | 'IEC';

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  displayName: string;
  role: UserRole;
  institution: string | null;
  theme: Theme;
  symbolStandard: SymbolStandard;
  emailVerifiedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  lastLoginAt: Date | null;
  deletedAt: Date | null;
}

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
  userAgent: string | null;
}

export interface FolderRecord {
  id: string;
  ownerId: string;
  parentId: string | null;
  name: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProjectRecord {
  id: string;
  ownerId: string;
  folderId: string | null;
  name: string;
  description: string | null;
  isFavorite: boolean;
  draft: SchematicDocument;
  draftRevision: number;
  schemaVersion: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export type VersionKind = 'manual' | 'auto' | 'restore';

export interface VersionRecord {
  id: string;
  projectId: string;
  number: number;
  label: string | null;
  kind: VersionKind;
  document: SchematicDocument;
  schemaVersion: number;
  createdById: string;
  createdAt: Date;
}

export type LessonStatus = 'not_started' | 'in_progress' | 'completed';

export interface LessonProgressRecord {
  userId: string;
  lessonSlug: string;
  status: LessonStatus;
  lastStepIndex: number;
  completedAt: Date | null;
  updatedAt: Date;
}

export interface PracticeAttemptRecord {
  id: string;
  userId: string;
  /** `template/unknown`. */
  problemId: string;
  variantSeed: number;
  answer: { text: string };
  isCorrect: boolean;
  score: number;
  createdAt: Date;
}

export interface AuditRecord {
  id: string;
  userId: string | null;
  action: string;
  ip: string | null;
  meta: Record<string, unknown> | null;
  createdAt: Date;
}

export type RunKind = 'dc' | 'ac' | 'ac-sweep' | 'transient' | 'theorem' | 'method';

/**
 * A saved analysis (NFR-17). It keeps the request and points at the saved version of the circuit it was made from,
 * so the same inputs can be solved again, and it keeps the engine version that produced the result, so a different
 * answer can be traced to a different solver.
 */
export interface RunRecord {
  id: string;
  projectId: string;
  /** The saved version of the circuit the run was made from. Null only if that version no longer exists. */
  versionId: string | null;
  userId: string;
  kind: RunKind;
  status: 'completed' | 'failed';
  /** The analysis request: for a transient run `{ stopTime, timeStep, initial }`, and so on. */
  config: Record<string, unknown>;
  result: unknown;
  diagnostics: unknown;
  engineVersion: string;
  /** The result's own verification verdict. Null when the analysis has none (a failure). */
  verified: boolean | null;
  durationMs: number;
  createdAt: Date;
}

/** A run without its result, for lists. */
export type RunSummaryRecord = Omit<RunRecord, 'result'>;

export interface NoteRecord {
  id: string;
  userId: string;
  projectId: string | null;
  lessonSlug: string | null;
  title: string;
  body: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface RecentToolRecord {
  toolId: string;
  useCount: number;
  lastUsedAt: Date;
}

/** A single-use token that was e-mailed (password reset, address confirmation). Only its hash is stored. */
export interface OneTimeTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

export interface PurgeCounts {
  projects: number;
  users: number;
  refreshTokens: number;
  oneTimeTokens: number;
}

export type LabMode = 'learning' | 'assessment';
export type LabSessionStatus = 'in-progress' | 'submitted';

export interface LabSessionRecord {
  id: string;
  userId: string;
  name: string;
  experimentSlug: string | null;
  mode: LabMode;
  status: LabSessionStatus;
  document: BenchDocument;
  schemaVersion: number;
  revision: number;
  partCount: number;
  createdAt: Date;
  updatedAt: Date;
}

/** A session as listed: everything but the document. */
export type LabSessionSummaryRecord = Omit<LabSessionRecord, 'document'>;

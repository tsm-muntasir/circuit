import type { SchematicDocument } from '@eee/circuit-engine';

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

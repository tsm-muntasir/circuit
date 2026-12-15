import type {
  Folder,
  LabSessionDetail,
  LabSessionSummary,
  LessonProgress,
  Note,
  ProjectDetail,
  ProjectSummary,
  RunDetail,
  RunSummary,
  SessionInfo,
  User,
  VersionSummary,
} from '@eee/schemas';
import type {
  FolderRecord,
  LabSessionRecord,
  LabSessionSummaryRecord,
  LessonProgressRecord,
  NoteRecord,
  ProjectRecord,
  RunRecord,
  RunSummaryRecord,
  UserRecord,
  VersionRecord,
} from '../domain/records';
import type { SessionView } from './auth.service';

/** Records to response bodies. A password hash, an owner id or a token never leaves the server. */

export function toUserDto(user: UserRecord): User {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    institution: user.institution,
    theme: user.theme,
    symbolStandard: user.symbolStandard,
    emailVerified: user.emailVerifiedAt !== null,
    createdAt: user.createdAt.toISOString(),
  };
}

export function toProjectSummary(project: ProjectRecord): ProjectSummary {
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    folderId: project.folderId,
    isFavorite: project.isFavorite,
    draftRevision: project.draftRevision,
    componentCount: Object.keys(project.draft.components ?? {}).length,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
    deletedAt: project.deletedAt === null ? null : project.deletedAt.toISOString(),
  };
}

export function toProjectDetail(project: ProjectRecord): ProjectDetail {
  return { ...toProjectSummary(project), draft: project.draft };
}

export function toVersionSummary(version: VersionRecord): VersionSummary {
  return {
    id: version.id,
    number: version.number,
    label: version.label,
    kind: version.kind,
    createdAt: version.createdAt.toISOString(),
  };
}

export function toFolderDto(folder: FolderRecord): Folder {
  return {
    id: folder.id,
    name: folder.name,
    parentId: folder.parentId,
    createdAt: folder.createdAt.toISOString(),
    updatedAt: folder.updatedAt.toISOString(),
  };
}

export function toProgressDto(progress: LessonProgressRecord): LessonProgress {
  return {
    lessonSlug: progress.lessonSlug,
    status: progress.status,
    lastStepIndex: progress.lastStepIndex,
    completedAt: progress.completedAt === null ? null : progress.completedAt.toISOString(),
    updatedAt: progress.updatedAt.toISOString(),
  };
}

export function toRunSummary(run: RunSummaryRecord): RunSummary {
  return {
    id: run.id,
    projectId: run.projectId,
    versionId: run.versionId,
    kind: run.kind,
    status: run.status,
    verified: run.verified,
    engineVersion: run.engineVersion,
    durationMs: run.durationMs,
    createdAt: run.createdAt.toISOString(),
    config: run.config,
  };
}

export function toRunDetail(run: RunRecord): RunDetail {
  return { ...toRunSummary(run), result: run.result, diagnostics: run.diagnostics };
}

export function toNoteDto(note: NoteRecord): Note {
  return {
    id: note.id,
    projectId: note.projectId,
    lessonSlug: note.lessonSlug,
    title: note.title,
    body: note.body,
    createdAt: note.createdAt.toISOString(),
    updatedAt: note.updatedAt.toISOString(),
  };
}

export function toSessionDto(session: SessionView): SessionInfo {
  return {
    id: session.id,
    lastActiveAt: session.lastActiveAt.toISOString(),
    expiresAt: session.expiresAt.toISOString(),
    userAgent: session.userAgent,
    current: session.current,
  };
}

export function toLabSessionSummary(session: LabSessionSummaryRecord): LabSessionSummary {
  return {
    id: session.id,
    name: session.name,
    experimentSlug: session.experimentSlug,
    mode: session.mode,
    status: session.status,
    revision: session.revision,
    partCount: session.partCount,
    createdAt: session.createdAt.toISOString(),
    updatedAt: session.updatedAt.toISOString(),
  };
}

export function toLabSessionDetail(session: LabSessionRecord): LabSessionDetail {
  return { ...toLabSessionSummary(session), document: session.document };
}

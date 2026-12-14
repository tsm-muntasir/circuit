import type {
  Folder,
  LessonProgress,
  ProjectDetail,
  ProjectSummary,
  User,
  VersionSummary,
} from '@eee/schemas';
import type {
  FolderRecord,
  LessonProgressRecord,
  ProjectRecord,
  UserRecord,
  VersionRecord,
} from '../domain/records';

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

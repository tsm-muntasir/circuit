import { CURRENT_SCHEMA_VERSION, createEmptyDocument } from '@eee/circuit-engine';
import type { SchematicDocument } from '@eee/circuit-engine';
import { PROJECT_FILE_FORMAT, parseSchematicDocument } from '@eee/schemas';
import type {
  CreateProjectRequest,
  ListProjectsQuery,
  ProjectPage,
  UpdateProjectRequest,
} from '@eee/schemas';
import { randomUUID } from 'node:crypto';
import type { ProjectRecord, UserRecord, VersionRecord } from '../domain/records';
import type { Store } from '../repositories/store';
import { AppError } from '../utils/errors';
import { toProjectSummary } from './dto';

export interface ProjectLimits {
  maxProjects: number;
  maxVersions: number;
}

const NOT_FOUND = (): AppError => AppError.notFound('There is no such project.');
const NO_FOLDER = (): AppError =>
  AppError.validation([{ path: 'folderId', message: 'There is no such folder.' }]);

/** Reads the revision out of an `If-Match` header: `"3"`, `3` or `W/"3"`. */
export function parseRevision(header: string | undefined): number | undefined | 'invalid' {
  if (header === undefined || header.trim() === '') return undefined;
  const match = /^(?:W\/)?"?(\d{1,9})"?$/.exec(header.trim());
  return match === null ? 'invalid' : Number(match[1]);
}

/** JSON with the keys in a fixed order, so two equal documents compare equal however their keys were created. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    typeof v === 'object' && v !== null && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}

export interface ProjectFile {
  format: typeof PROJECT_FILE_FORMAT;
  formatVersion: 1;
  exportedAt: string;
  project: { name: string; description: string | null };
  document: SchematicDocument;
}

/**
 * Projects, autosave and versions (docs/05-api-spec.md section 3.3). Every repository call carries the owner's id,
 * so another user's project is simply not found (404), and its existence is never revealed.
 */
export class ProjectService {
  private readonly store: Store;
  private readonly limits: ProjectLimits;
  private readonly now: () => Date;

  constructor(store: Store, limits: ProjectLimits, now: () => Date = () => new Date()) {
    this.store = store;
    this.limits = limits;
    this.now = now;
  }

  private async requireRoom(
    user: UserRecord,
    adding = 1,
    store: Store = this.store,
  ): Promise<void> {
    if ((await store.projects.countActive(user.id)) + adding > this.limits.maxProjects) {
      throw AppError.conflict(
        'PROJECT_LIMIT',
        `An account can hold at most ${this.limits.maxProjects} projects. Delete some from the trash, or permanently, to make room.`,
      );
    }
  }

  private async requireFolder(
    user: UserRecord,
    folderId: string | null | undefined,
  ): Promise<void> {
    if (folderId === undefined || folderId === null) return;
    if ((await this.store.folders.get(user.id, folderId)) === null) throw NO_FOLDER();
  }

  async list(user: UserRecord, query: ListProjectsQuery): Promise<ProjectPage> {
    const { items, total } = await this.store.projects.list(user.id, {
      ...(query.folderId !== undefined && { folderId: query.folderId }),
      ...(query.q !== undefined && { q: query.q }),
      ...(query.favorite !== undefined && { favorite: query.favorite }),
      trashed: query.trashed ?? false,
      sort: query.sort,
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    });
    return { data: items.map(toProjectSummary), page: query.page, pageSize: query.pageSize, total };
  }

  async create(user: UserRecord, request: CreateProjectRequest): Promise<ProjectRecord> {
    await this.requireRoom(user);
    await this.requireFolder(user, request.folderId);
    const draft =
      request.document ?? createEmptyDocument(randomUUID(), request.name, this.now().toISOString());
    return this.store.projects.create({
      ownerId: user.id,
      folderId: request.folderId ?? null,
      name: request.name,
      description: request.description ?? null,
      draft,
      schemaVersion: draft.schemaVersion,
    });
  }

  async get(user: UserRecord, id: string): Promise<ProjectRecord> {
    return (await this.store.projects.get(user.id, id)) ?? NOT_FOUND_THROW();
  }

  async update(user: UserRecord, id: string, patch: UpdateProjectRequest): Promise<ProjectRecord> {
    await this.requireFolder(user, patch.folderId);
    const updated = await this.store.projects.update(user.id, id, {
      ...(patch.name !== undefined && { name: patch.name }),
      ...(patch.description !== undefined && {
        description: patch.description === '' ? null : patch.description,
      }),
      ...(patch.folderId !== undefined && { folderId: patch.folderId }),
      ...(patch.isFavorite !== undefined && { isFavorite: patch.isFavorite }),
    });
    return updated ?? NOT_FOUND_THROW();
  }

  /** Move to the trash, or delete for good. A project already in the trash can be deleted for good. */
  async remove(user: UserRecord, id: string, permanent: boolean): Promise<void> {
    if (permanent) {
      if (!(await this.store.projects.purge(user.id, id))) throw NOT_FOUND();
      return;
    }
    const project = await this.store.projects.get(user.id, id, { includeTrashed: true });
    if (project === null) throw NOT_FOUND();
    if (project.deletedAt === null) await this.store.projects.setTrashed(user.id, id, this.now());
  }

  async restore(user: UserRecord, id: string): Promise<ProjectRecord> {
    const project = await this.store.projects.get(user.id, id, { includeTrashed: true });
    if (project === null) throw NOT_FOUND();
    if (project.deletedAt === null) return project;
    await this.requireRoom(user);
    return (await this.store.projects.setTrashed(user.id, id, null)) ?? NOT_FOUND_THROW();
  }

  async duplicate(user: UserRecord, id: string, name: string | undefined): Promise<ProjectRecord> {
    const source = await this.get(user, id);
    await this.requireRoom(user);
    const copyName = name ?? `${source.name} (copy)`.slice(0, 120);
    return this.store.projects.create({
      ownerId: user.id,
      folderId: source.folderId,
      name: copyName,
      description: source.description,
      draft: { ...source.draft, id: randomUUID(), meta: { ...source.draft.meta, name: copyName } },
      schemaVersion: source.schemaVersion,
    });
  }

  /**
   * Autosave. The client sends the revision it last saw. If another tab or device has saved since, nothing is
   * written and the answer is a 409 with the current revision, so the client can ask the user what to keep.
   */
  async saveDraft(
    user: UserRecord,
    id: string,
    ifMatch: string | undefined,
    document: SchematicDocument,
  ): Promise<ProjectRecord> {
    const revision = parseRevision(ifMatch);
    if (revision === undefined) {
      throw AppError.preconditionRequired(
        'Send the revision you are saving over in an If-Match header, for example If-Match: "3".',
      );
    }
    if (revision === 'invalid')
      throw AppError.badRequest(
        'BAD_IF_MATCH',
        'If-Match must be a revision number, for example "3".',
      );
    const outcome = await this.store.projects.saveDraft(
      user.id,
      id,
      revision,
      document,
      document.schemaVersion,
    );
    if (outcome.kind === 'not_found') throw NOT_FOUND();
    if (outcome.kind === 'conflict') {
      throw AppError.conflict(
        'REVISION_CONFLICT',
        `This project was saved somewhere else since revision ${revision}. It is now at revision ${outcome.currentRevision}.`,
        { currentRevision: outcome.currentRevision },
      );
    }
    return outcome.project;
  }

  async listVersions(user: UserRecord, id: string): Promise<VersionRecord[]> {
    await this.get(user, id);
    return this.store.versions.list(user.id, id);
  }

  async createVersion(
    user: UserRecord,
    id: string,
    label: string | undefined,
  ): Promise<VersionRecord> {
    const project = await this.get(user, id);
    await this.requireVersionRoom(user, id, 1);
    const version = await this.store.versions.create(user.id, id, {
      label: label === undefined || label === '' ? null : label,
      kind: 'manual',
      document: project.draft,
      schemaVersion: project.schemaVersion,
      createdById: user.id,
    });
    return version ?? NOT_FOUND_THROW();
  }

  /**
   * The saved version a run is made from: the latest version if it is the draft exactly, otherwise a new automatic
   * one. A run needs a version so that it can be repeated later, after the draft has moved on.
   */
  async snapshotForRun(user: UserRecord, project: ProjectRecord): Promise<VersionRecord> {
    const latest = (await this.store.versions.list(user.id, project.id))[0];
    if (latest !== undefined && canonical(latest.document) === canonical(project.draft))
      return latest;
    await this.requireVersionRoom(user, project.id, 1);
    const created = await this.store.versions.create(user.id, project.id, {
      label: 'Saved run',
      kind: 'auto',
      document: project.draft,
      schemaVersion: project.schemaVersion,
      createdById: user.id,
    });
    return created ?? NOT_FOUND_THROW();
  }

  async getVersion(user: UserRecord, id: string, versionId: string): Promise<VersionRecord> {
    const version = await this.store.versions.get(user.id, id, versionId);
    if (version === null) throw AppError.notFound('There is no such version.');
    return version;
  }

  /**
   * Put a version back as the draft. The draft it replaces is kept as an automatic version first, so a restore
   * never loses work, and the restore itself is recorded.
   */
  async restoreVersion(user: UserRecord, id: string, versionId: string): Promise<ProjectRecord> {
    const project = await this.get(user, id);
    const version = await this.getVersion(user, id, versionId);
    await this.requireVersionRoom(user, id, 2);
    return this.store.transaction(async (store) => {
      await store.versions.create(user.id, id, {
        label: `Before restoring version ${version.number}`,
        kind: 'auto',
        document: project.draft,
        schemaVersion: project.schemaVersion,
        createdById: user.id,
      });
      const restored = await store.projects.replaceDraft(
        user.id,
        id,
        version.document,
        version.schemaVersion,
      );
      if (restored === null) throw NOT_FOUND();
      await store.versions.create(user.id, id, {
        label: `Restored version ${version.number}`,
        kind: 'restore',
        document: version.document,
        schemaVersion: version.schemaVersion,
        createdById: user.id,
      });
      return restored;
    });
  }

  private async requireVersionRoom(user: UserRecord, id: string, adding: number): Promise<void> {
    if ((await this.store.versions.count(user.id, id)) + adding > this.limits.maxVersions) {
      throw AppError.conflict(
        'VERSION_LIMIT',
        `A project can keep at most ${this.limits.maxVersions} versions.`,
      );
    }
  }

  async exportFile(user: UserRecord, id: string): Promise<ProjectFile> {
    const project = await this.get(user, id);
    return {
      format: PROJECT_FILE_FORMAT,
      formatVersion: 1,
      exportedAt: this.now().toISOString(),
      project: { name: project.name, description: project.description },
      document: project.draft,
    };
  }

  /**
   * Create a project from a file: an export of this API, or a circuit saved from the designer. Whatever it is, the
   * document passes the full schema check before anything is stored (docs/02 section 8, malicious import).
   */
  async importFile(
    user: UserRecord,
    file: unknown,
    options: { name?: string; folderId?: string | null },
  ): Promise<ProjectRecord> {
    let candidate = file;
    let fileName: string | undefined;
    let description: string | null = null;
    if (
      typeof file === 'object' &&
      file !== null &&
      (file as { format?: unknown }).format === PROJECT_FILE_FORMAT
    ) {
      const wrapped = file as Partial<ProjectFile>;
      candidate = wrapped.document;
      if (typeof wrapped.project?.name === 'string')
        fileName = wrapped.project.name.trim().slice(0, 120);
      if (typeof wrapped.project?.description === 'string')
        description = wrapped.project.description.slice(0, 2000);
    }
    const parsed = parseSchematicDocument(candidate);
    if (!parsed.ok) throw AppError.validation([{ path: 'file', message: parsed.error }]);
    if (parsed.doc.schemaVersion !== CURRENT_SCHEMA_VERSION) {
      throw AppError.validation([
        {
          path: 'file',
          message: `This file uses schema version ${parsed.doc.schemaVersion}, which this version of the app cannot read.`,
        },
      ]);
    }
    const name =
      options.name ?? (fileName !== undefined && fileName !== '' ? fileName : parsed.doc.meta.name);
    await this.requireRoom(user);
    await this.requireFolder(user, options.folderId);
    return this.store.projects.create({
      ownerId: user.id,
      folderId: options.folderId ?? null,
      name,
      description,
      draft: { ...parsed.doc, id: randomUUID() },
      schemaVersion: parsed.doc.schemaVersion,
    });
  }
}

function NOT_FOUND_THROW(): never {
  throw NOT_FOUND();
}

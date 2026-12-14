import type {
  CreateProjectRequest,
  ListProjectsQuery,
  SaveDraftRequest,
  UpdateProjectRequest,
} from '@eee/schemas';
import type { RequestHandler } from 'express';
import { currentUser } from '../middleware/auth';
import { getValidated } from '../middleware/validate';
import { toFolderDto, toProjectDetail, toProjectSummary, toVersionSummary } from '../services/dto';
import type { FolderService } from '../services/folder.service';
import type { ProjectService } from '../services/project.service';

type Id = { id: string };
type VersionId = { id: string; versionId: string };
type DeleteQuery = { permanent?: boolean; cascade?: boolean };

export interface ProjectController {
  list: RequestHandler;
  create: RequestHandler;
  get: RequestHandler;
  update: RequestHandler;
  remove: RequestHandler;
  restore: RequestHandler;
  duplicate: RequestHandler;
  saveDraft: RequestHandler;
  listVersions: RequestHandler;
  createVersion: RequestHandler;
  getVersion: RequestHandler;
  restoreVersion: RequestHandler;
  exportFile: RequestHandler;
  importFile: RequestHandler;
}

/** A file name safe in a Content-Disposition header. */
function fileName(name: string): string {
  const safe = name
    .replace(/[^A-Za-z0-9 ._-]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 80);
  return `${safe === '' ? 'circuit' : safe}.eee.json`;
}

export function createProjectController(service: ProjectService): ProjectController {
  const id = (res: Parameters<RequestHandler>[1]): string => getValidated<Id>(res, 'params').id;
  return {
    list: async (_req, res) => {
      res.json(await service.list(currentUser(res), getValidated<ListProjectsQuery>(res, 'query')));
    },
    create: async (_req, res) => {
      const project = await service.create(
        currentUser(res),
        getValidated<CreateProjectRequest>(res, 'body'),
      );
      res.status(201).set('ETag', `"${project.draftRevision}"`).json(toProjectDetail(project));
    },
    get: async (_req, res) => {
      const project = await service.get(currentUser(res), id(res));
      res.set('ETag', `"${project.draftRevision}"`).json(toProjectDetail(project));
    },
    update: async (_req, res) => {
      res.json(
        toProjectSummary(
          await service.update(
            currentUser(res),
            id(res),
            getValidated<UpdateProjectRequest>(res, 'body'),
          ),
        ),
      );
    },
    remove: async (_req, res) => {
      await service.remove(
        currentUser(res),
        id(res),
        getValidated<DeleteQuery>(res, 'query').permanent ?? false,
      );
      res.status(204).end();
    },
    restore: async (_req, res) => {
      res.json(toProjectSummary(await service.restore(currentUser(res), id(res))));
    },
    duplicate: async (_req, res) => {
      const copy = await service.duplicate(
        currentUser(res),
        id(res),
        getValidated<{ name?: string }>(res, 'body').name,
      );
      res.status(201).json(toProjectSummary(copy));
    },
    saveDraft: async (req, res) => {
      const project = await service.saveDraft(
        currentUser(res),
        id(res),
        req.get('if-match'),
        getValidated<SaveDraftRequest>(res, 'body').document,
      );
      res
        .set('ETag', `"${project.draftRevision}"`)
        .json({ draftRevision: project.draftRevision, savedAt: project.updatedAt.toISOString() });
    },
    listVersions: async (_req, res) => {
      res.json((await service.listVersions(currentUser(res), id(res))).map(toVersionSummary));
    },
    createVersion: async (_req, res) => {
      const version = await service.createVersion(
        currentUser(res),
        id(res),
        getValidated<{ label?: string }>(res, 'body').label,
      );
      res.status(201).json(toVersionSummary(version));
    },
    getVersion: async (_req, res) => {
      const { id: projectId, versionId } = getValidated<VersionId>(res, 'params');
      const version = await service.getVersion(currentUser(res), projectId, versionId);
      res.json({ ...toVersionSummary(version), document: version.document });
    },
    restoreVersion: async (_req, res) => {
      const { id: projectId, versionId } = getValidated<VersionId>(res, 'params');
      const project = await service.restoreVersion(currentUser(res), projectId, versionId);
      res.set('ETag', `"${project.draftRevision}"`).json(toProjectDetail(project));
    },
    exportFile: async (_req, res) => {
      const file = await service.exportFile(currentUser(res), id(res));
      res.set('Content-Disposition', `attachment; filename="${fileName(file.project.name)}"`);
      res.json(file);
    },
    importFile: async (_req, res) => {
      const body = getValidated<{ file: unknown; name?: string; folderId?: string | null }>(
        res,
        'body',
      );
      const project = await service.importFile(currentUser(res), body.file, {
        ...(body.name !== undefined && { name: body.name }),
        ...(body.folderId !== undefined && { folderId: body.folderId }),
      });
      res.status(201).json(toProjectDetail(project));
    },
  };
}

export interface FolderController {
  list: RequestHandler;
  create: RequestHandler;
  update: RequestHandler;
  remove: RequestHandler;
}

export function createFolderController(service: FolderService): FolderController {
  return {
    list: async (_req, res) => {
      res.json((await service.list(currentUser(res))).map(toFolderDto));
    },
    create: async (_req, res) => {
      res
        .status(201)
        .json(
          toFolderDto(
            await service.create(
              currentUser(res),
              getValidated<{ name: string; parentId?: string | null }>(res, 'body'),
            ),
          ),
        );
    },
    update: async (_req, res) => {
      const patch = getValidated<{ name?: string; parentId?: string | null }>(res, 'body');
      res.json(
        toFolderDto(
          await service.update(currentUser(res), getValidated<Id>(res, 'params').id, patch),
        ),
      );
    },
    remove: async (_req, res) => {
      await service.remove(
        currentUser(res),
        getValidated<Id>(res, 'params').id,
        getValidated<DeleteQuery>(res, 'query').cascade ?? false,
      );
      res.status(204).end();
    },
  };
}

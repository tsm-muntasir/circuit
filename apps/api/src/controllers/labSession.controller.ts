import type {
  CreateLabSessionRequest,
  ListLabSessionsQuery,
  SaveLabDocumentRequest,
  UpdateLabSessionRequest,
} from '@eee/schemas';
import type { RequestHandler } from 'express';
import { currentUser } from '../middleware/auth';
import { getValidated } from '../middleware/validate';
import { toLabSessionDetail, toLabSessionSummary } from '../services/dto';
import type { LabSessionService } from '../services/labSession.service';

export interface LabSessionController {
  list: RequestHandler;
  create: RequestHandler;
  get: RequestHandler;
  saveDocument: RequestHandler;
  update: RequestHandler;
  remove: RequestHandler;
}

export function createLabSessionController(service: LabSessionService): LabSessionController {
  const id = (res: Parameters<RequestHandler>[1]): string =>
    getValidated<{ id: string }>(res, 'params').id;
  return {
    list: async (_req, res) => {
      const page = await service.list(
        currentUser(res),
        getValidated<ListLabSessionsQuery>(res, 'query'),
      );
      res.json({ ...page, data: page.data.map(toLabSessionSummary) });
    },
    create: async (_req, res) => {
      const session = await service.create(
        currentUser(res),
        getValidated<CreateLabSessionRequest>(res, 'body'),
      );
      res.status(201).set('ETag', `"${session.revision}"`).json(toLabSessionDetail(session));
    },
    get: async (_req, res) => {
      const session = await service.get(currentUser(res), id(res));
      res.set('ETag', `"${session.revision}"`).json(toLabSessionDetail(session));
    },
    saveDocument: async (req, res) => {
      const session = await service.saveDocument(
        currentUser(res),
        id(res),
        req.get('if-match'),
        getValidated<SaveLabDocumentRequest>(res, 'body').document,
      );
      res
        .set('ETag', `"${session.revision}"`)
        .json({ revision: session.revision, savedAt: session.updatedAt.toISOString() });
    },
    update: async (_req, res) => {
      const session = await service.update(
        currentUser(res),
        id(res),
        getValidated<UpdateLabSessionRequest>(res, 'body'),
      );
      res.json(toLabSessionSummary(session));
    },
    remove: async (_req, res) => {
      await service.remove(currentUser(res), id(res));
      res.status(204).end();
    },
  };
}

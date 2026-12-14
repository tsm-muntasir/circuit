import type { RequestHandler } from 'express';
import { currentUser } from '../middleware/auth';
import { getValidated } from '../middleware/validate';
import type { FavoriteService } from '../services/favorite.service';

export interface FavoriteController {
  list: RequestHandler;
  addTool: RequestHandler;
  removeTool: RequestHandler;
  addComponent: RequestHandler;
  removeComponent: RequestHandler;
  recordUse: RequestHandler;
  recent: RequestHandler;
  dashboard: RequestHandler;
}

export function createFavoriteController(
  service: FavoriteService,
  now: () => Date,
): FavoriteController {
  const tool = (res: Parameters<RequestHandler>[1]): string =>
    getValidated<{ toolId: string }>(res, 'params').toolId;
  const component = (res: Parameters<RequestHandler>[1]): string =>
    getValidated<{ componentType: string }>(res, 'params').componentType;
  return {
    list: async (_req, res) => {
      res.json(await service.list(currentUser(res)));
    },
    // PUT and DELETE are idempotent: repeating one changes nothing and answers the same.
    addTool: async (_req, res) => {
      await service.addTool(currentUser(res), tool(res));
      res.status(204).end();
    },
    removeTool: async (_req, res) => {
      await service.removeTool(currentUser(res), tool(res));
      res.status(204).end();
    },
    addComponent: async (_req, res) => {
      await service.addComponent(currentUser(res), component(res));
      res.status(204).end();
    },
    removeComponent: async (_req, res) => {
      await service.removeComponent(currentUser(res), component(res));
      res.status(204).end();
    },
    recordUse: async (_req, res) => {
      await service.recordToolUse(
        currentUser(res),
        getValidated<{ toolId: string }>(res, 'body').toolId,
        now(),
      );
      res.status(204).end();
    },
    recent: async (_req, res) => {
      res.json(await service.recentTools(currentUser(res)));
    },
    dashboard: async (_req, res) => {
      res.json(await service.dashboard(currentUser(res)));
    },
  };
}

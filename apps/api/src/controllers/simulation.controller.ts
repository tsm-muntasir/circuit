import type { CreateRunRequest } from '@eee/schemas';
import type { RequestHandler } from 'express';
import { currentUser } from '../middleware/auth';
import { getValidated } from '../middleware/validate';
import { toRunDetail, toRunSummary } from '../services/dto';
import type { SimulationService } from '../services/simulation.service';

export interface SimulationController {
  list: RequestHandler;
  create: RequestHandler;
  get: RequestHandler;
  remove: RequestHandler;
  compare: RequestHandler;
}

export function createSimulationController(service: SimulationService): SimulationController {
  const id = (res: Parameters<RequestHandler>[1]): string =>
    getValidated<{ id: string }>(res, 'params').id;
  return {
    list: async (_req, res) => {
      res.json((await service.list(currentUser(res), id(res))).map(toRunSummary));
    },
    create: async (_req, res) => {
      const run = await service.create(
        currentUser(res),
        id(res),
        getValidated<CreateRunRequest>(res, 'body'),
      );
      res.status(201).json(toRunDetail(run));
    },
    get: async (_req, res) => {
      res.json(toRunDetail(await service.get(currentUser(res), id(res))));
    },
    remove: async (_req, res) => {
      await service.remove(currentUser(res), id(res));
      res.status(204).end();
    },
    compare: async (_req, res) => {
      res.json(await service.compare(currentUser(res), id(res)));
    },
  };
}

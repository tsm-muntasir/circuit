import type { RequestHandler } from 'express';
import type { HealthService } from '../services/health.service';

export interface HealthController {
  health: RequestHandler;
  ready: RequestHandler;
  version: RequestHandler;
}

/** HTTP in and out only. Logic lives in the service. */
export function createHealthController(service: HealthService): HealthController {
  return {
    health: (_req, res) => {
      res.json(service.liveness());
    },
    ready: async (_req, res) => {
      res.json(await service.readiness());
    },
    version: (_req, res) => {
      res.json(service.version());
    },
  };
}

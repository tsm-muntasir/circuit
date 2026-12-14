import { Router } from 'express';
import type { HealthController } from '../controllers/health.controller';
import { createHealthRouter } from './health.routes';

export interface ApiControllers {
  health: HealthController;
}

/** Mounted at `/api/v1`. Later phases add one router per resource here. */
export function createApiRouter(controllers: ApiControllers): Router {
  const router = Router();
  router.use(createHealthRouter(controllers.health));
  return router;
}

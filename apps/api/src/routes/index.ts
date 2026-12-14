import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { AnalysisController } from '../controllers/analysis.controller';
import type { HealthController } from '../controllers/health.controller';
import { createAnalysisRouter } from './analysis.routes';
import { createHealthRouter } from './health.routes';

export interface ApiControllers {
  health: HealthController;
  analysis: AnalysisController;
  analysisLimiter: RequestHandler;
}

/** Mounted at `/api/v1`. Later phases add one router per resource here. */
export function createApiRouter(controllers: ApiControllers): Router {
  const router = Router();
  router.use(createHealthRouter(controllers.health));
  router.use(createAnalysisRouter(controllers.analysis, controllers.analysisLimiter));
  return router;
}

import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { AnalysisController } from '../controllers/analysis.controller';
import type { HealthController } from '../controllers/health.controller';
import type { AccountRouterDeps } from './account.routes';
import { createAccountRouter } from './account.routes';
import { createAnalysisRouter } from './analysis.routes';
import { createHealthRouter } from './health.routes';
import { createObservabilityRouter } from './observability.routes';
import type { ErrorReporter } from '../observability/errorReporter';
import type { Logger } from '../utils/logger';

export interface ApiControllers {
  health: HealthController;
  analysis: AnalysisController;
  analysisLimiter: RequestHandler;
  accounts: AccountRouterDeps;
  observability: { reporter: ErrorReporter; logger: Logger; limiter: RequestHandler };
}

/** Mounted at `/api/v1`. Later phases add one router per resource here. */
export function createApiRouter(controllers: ApiControllers): Router {
  const router = Router();
  router.use(createHealthRouter(controllers.health));
  router.use(createAnalysisRouter(controllers.analysis, controllers.analysisLimiter));
  router.use(createAccountRouter(controllers.accounts));
  router.use(createObservabilityRouter(controllers.observability));
  return router;
}

import { Router } from 'express';
import type { HealthController } from '../controllers/health.controller';

export function createHealthRouter(controller: HealthController): Router {
  const router = Router();
  router.get('/health', controller.health);
  router.get('/ready', controller.ready);
  router.get('/version', controller.version);
  return router;
}

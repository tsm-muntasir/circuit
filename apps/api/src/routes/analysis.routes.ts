import {
  analysisParamsSchemas,
  documentBodySchema,
  fundamentalBodySchema,
  optionsBodySchema,
  problemRequestSchema,
} from '@eee/schemas';
import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { AnalysisController } from '../controllers/analysis.controller';
import { validate } from '../middleware/validate';

/** `POST /analysis/...`. Stateless: nothing is stored. Saved runs come with projects, in a later phase. */
export function createAnalysisRouter(
  controller: AnalysisController,
  limiter: RequestHandler,
): Router {
  const router = Router();
  router.use('/analysis', limiter);
  router.post('/analysis/validate', validate('body', documentBodySchema), controller.validate);
  router.post('/analysis/dc', validate('body', documentBodySchema), controller.dc);
  router.post('/analysis/ac', validate('body', optionsBodySchema), controller.ac);
  router.post('/analysis/ac-sweep', validate('body', optionsBodySchema), controller.acSweep);
  router.post('/analysis/transient', validate('body', optionsBodySchema), controller.transient);
  router.post('/analysis/solve', validate('body', problemRequestSchema), controller.solve);
  router.post(
    '/analysis/theorems/:theorem',
    validate('params', analysisParamsSchemas.theorem),
    validate('body', optionsBodySchema),
    controller.theorem,
  );
  router.post(
    '/analysis/methods/:method',
    validate('params', analysisParamsSchemas.method),
    validate('body', optionsBodySchema),
    controller.method,
  );
  router.post(
    '/analysis/fundamentals/:topic',
    validate('params', analysisParamsSchemas.topic),
    validate('body', fundamentalBodySchema),
    controller.fundamental,
  );
  return router;
}

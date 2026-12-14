import { clientErrorReportSchema, type ClientErrorReport } from '@eee/schemas';
import { Router } from 'express';
import type { RequestHandler } from 'express';
import { getValidated, validate } from '../middleware/validate';
import type { ErrorReporter } from '../observability/errorReporter';
import type { Logger } from '../utils/logger';

/** `POST /client-errors`: errors from the web app, logged and passed to the error reporter. Answers 204. */
export function createObservabilityRouter(deps: {
  reporter: ErrorReporter;
  logger: Logger;
  limiter: RequestHandler;
}): Router {
  const router = Router();
  router.post(
    '/client-errors',
    deps.limiter,
    validate('body', clientErrorReportSchema),
    (_req, res) => {
      const report = getValidated<ClientErrorReport>(res, 'body');
      const requestId = res.locals.requestId as string | undefined;
      deps.logger.warn(
        {
          clientError: { name: report.name, message: report.message, page: report.page },
          requestId,
        },
        'Error reported by the web app',
      );
      deps.reporter.report({
        source: 'web',
        ...report,
        ...(requestId !== undefined && { requestId }),
      });
      res.status(204).end();
    },
  );
  return router;
}

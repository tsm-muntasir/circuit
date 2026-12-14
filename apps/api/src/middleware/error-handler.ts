import type { ErrorRequestHandler } from 'express';
import { API_PREFIX } from '../config/constants';
import { clip, type ErrorReporter, noopReporter } from '../observability/errorReporter';
import { AppError } from '../utils/errors';
import type { Logger } from '../utils/logger';
import { toProblemDetails } from '../utils/problem';

interface HttpLikeError {
  status?: unknown;
  type?: unknown;
}

/** Map any thrown value to an AppError. Only AppErrors and known body-parser errors keep their meaning. */
export function normalizeError(error: unknown): AppError {
  if (error instanceof AppError) return error;

  if (typeof error === 'object' && error !== null) {
    const { status, type } = error as HttpLikeError;
    if (type === 'entity.too.large') return AppError.payloadTooLarge();
    if (type === 'entity.parse.failed') {
      return AppError.badRequest('MALFORMED_JSON', 'The request body is not valid JSON.');
    }
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return AppError.badRequest('BAD_REQUEST', 'The request could not be processed.');
    }
  }
  return AppError.internal(error);
}

/**
 * Central error handler. Responds with `application/problem+json`. Details of unexpected
 * errors go to the log only, never to the client. Unexpected errors (500) also go to the error reporter,
 * with the route pattern rather than the URL, so no ids or query values leave the server.
 */
export function createErrorHandler(
  logger: Logger,
  reporter: ErrorReporter = noopReporter,
): ErrorRequestHandler {
  return (error: unknown, req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const requestId = res.locals.requestId as string | undefined;
    const appError = normalizeError(error);

    if (appError.status >= 500) {
      logger.error({ err: appError.cause ?? appError, requestId }, 'Unhandled error');
    }
    if (appError.status === 500) {
      const cause = appError.cause instanceof Error ? appError.cause : appError;
      const pattern = (req.route as { path?: unknown } | undefined)?.path;
      reporter.report({
        source: 'api',
        name: cause.name,
        message: clip(cause.message, 2000) ?? '',
        ...(cause.stack !== undefined && { stack: clip(cause.stack, 8000) }),
        // The app-level handler runs after the routers have restored req.baseUrl, so add the prefix back.
        route: `${req.method} ${typeof pattern === 'string' ? `${API_PREFIX}${pattern}` : '(no route)'}`,
        ...(requestId !== undefined && { requestId }),
      });
    }
    res
      .status(appError.status)
      .type('application/problem+json')
      .json(toProblemDetails(appError, requestId));
  };
}

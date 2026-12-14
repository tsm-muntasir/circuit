import type { ErrorRequestHandler } from 'express';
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
 * errors go to the log only, never to the client.
 */
export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, _req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const requestId = res.locals.requestId as string | undefined;
    const appError = normalizeError(error);

    if (appError.status >= 500) {
      logger.error({ err: appError.cause ?? appError, requestId }, 'Unhandled error');
    }
    res
      .status(appError.status)
      .type('application/problem+json')
      .json(toProblemDetails(appError, requestId));
  };
}

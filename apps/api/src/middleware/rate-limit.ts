import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { AppError } from '../utils/errors';

export interface RateLimitOptions {
  windowMs: number;
  max: number;
}

/**
 * Per-IP fixed-window limiter. Responds with a problem+json 429 and a `Retry-After` header.
 * Stricter per-route limits (login, reset, analysis) are added with the routes in later phases.
 */
export function createRateLimiter({ windowMs, max }: RateLimitOptions): RequestHandler {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(AppError.tooManyRequests());
    },
  });
}

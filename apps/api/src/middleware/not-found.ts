import type { RequestHandler } from 'express';
import { AppError } from '../utils/errors';

/** Terminal handler for unmatched routes. */
export const notFound: RequestHandler = (_req, _res, next) => {
  next(AppError.notFound());
};

import type { RequestHandler, Response } from 'express';
import type { z } from 'zod';
import { AppError } from '../utils/errors';
import { fieldErrorsFromZod } from '../utils/zod';

export type RequestSource = 'body' | 'query' | 'params';

/**
 * Validate part of the request against a Zod schema at the trust boundary.
 * Parsed (and coerced) data is stored in `res.locals.validated[source]`; read it with
 * `getValidated`. `req.query` is read-only in Express 5, so it is never reassigned.
 */
export function validate(source: RequestSource, schema: z.ZodType): RequestHandler {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      next(AppError.validation(fieldErrorsFromZod(result.error)));
      return;
    }
    res.locals.validated = {
      ...(res.locals.validated as object | undefined),
      [source]: result.data,
    };
    next();
  };
}

export function getValidated<T>(res: Response, source: RequestSource): T {
  const validated = res.locals.validated as Partial<Record<RequestSource, unknown>> | undefined;
  if (validated === undefined || !(source in validated)) {
    throw new Error(`No validated ${source}. Add validate('${source}', schema) to the route.`);
  }
  return validated[source] as T;
}

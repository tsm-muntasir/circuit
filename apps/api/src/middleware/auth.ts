import { CSRF_HEADER, CSRF_HEADER_VALUE } from '@eee/schemas';
import type { RequestHandler, Response } from 'express';
import type { UserRecord } from '../domain/records';
import type { AuthService } from '../services/auth.service';
import { AppError } from '../utils/errors';

/** Requires `Authorization: Bearer <access token>` and puts the signed-in user in `res.locals.user`. */
export function requireAuth(auth: AuthService): RequestHandler {
  return async (req, res, next) => {
    const header = req.get('authorization');
    const match = header === undefined ? null : /^Bearer\s+(\S+)$/i.exec(header);
    res.locals.user = await auth.authenticate(match?.[1]);
    next();
  };
}

export function currentUser(res: Response): UserRecord {
  const user = res.locals.user as UserRecord | undefined;
  if (user === undefined) throw new Error('No signed-in user. Add requireAuth to the route.');
  return user;
}

/**
 * The refresh cookie is sent by the browser on its own, so the endpoints that read it also require a header that
 * a cross-site form or image cannot set (docs/02-architecture.md section 8, CSRF).
 */
export const requireCsrfHeader: RequestHandler = (req, _res, next) => {
  if (req.get(CSRF_HEADER) !== CSRF_HEADER_VALUE) {
    next(
      AppError.forbidden(
        'CSRF_HEADER_MISSING',
        `This request must carry the header ${CSRF_HEADER}: ${CSRF_HEADER_VALUE}.`,
      ),
    );
    return;
  }
  next();
};

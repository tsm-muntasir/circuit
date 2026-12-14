import type { ForgotPasswordRequest, ResetPasswordRequest, VerifyEmailRequest } from '@eee/schemas';
import type { RequestHandler } from 'express';
import { currentUser } from '../middleware/auth';
import { getValidated } from '../middleware/validate';
import type { AuthService } from '../services/auth.service';
import { toSessionDto } from '../services/dto';
import type { RecoveryService } from '../services/recovery.service';
import { readCookie } from '../utils/cookies';
import { REFRESH_COOKIE, requestMeta } from './auth.controller';

export interface RecoveryController {
  forgotPassword: RequestHandler;
  resetPassword: RequestHandler;
  verifyEmail: RequestHandler;
  sendVerification: RequestHandler;
  listSessions: RequestHandler;
  endSession: RequestHandler;
  endOtherSessions: RequestHandler;
}

/** Forgotten passwords, address confirmation, and the list of signed-in devices. */
export function createRecoveryController(
  recovery: RecoveryService,
  auth: AuthService,
): RecoveryController {
  const refreshCookie = (req: Parameters<RequestHandler>[0]): string | undefined =>
    readCookie(req.headers.cookie, REFRESH_COOKIE);
  return {
    // The same answer whether or not the address has an account.
    forgotPassword: async (req, res) => {
      await recovery.forgotPassword(
        getValidated<ForgotPasswordRequest>(res, 'body').email,
        requestMeta(req),
      );
      res.status(202).json({ status: 'accepted' });
    },
    resetPassword: async (req, res) => {
      const { token, password } = getValidated<ResetPasswordRequest>(res, 'body');
      await recovery.resetPassword(token, password, requestMeta(req));
      res.status(204).end();
    },
    verifyEmail: async (req, res) => {
      await recovery.verifyEmail(
        getValidated<VerifyEmailRequest>(res, 'body').token,
        requestMeta(req),
      );
      res.status(204).end();
    },
    sendVerification: async (_req, res) => {
      const sent = await recovery.sendVerification(currentUser(res));
      res.status(sent ? 202 : 204).end();
    },
    listSessions: async (req, res) => {
      const sessions = await auth.listSessions(currentUser(res), refreshCookie(req));
      res.set('Cache-Control', 'no-store').json(sessions.map(toSessionDto));
    },
    endSession: async (req, res) => {
      await auth.endSession(
        currentUser(res),
        getValidated<{ id: string }>(res, 'params').id,
        requestMeta(req),
      );
      res.status(204).end();
    },
    endOtherSessions: async (req, res) => {
      const ended = await auth.endOtherSessions(
        currentUser(res),
        refreshCookie(req),
        requestMeta(req),
      );
      res.json({ ended });
    },
  };
}

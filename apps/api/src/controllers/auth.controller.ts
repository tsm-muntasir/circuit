import type { LoginRequest, RegisterRequest } from '@eee/schemas';
import type { Request, RequestHandler, Response } from 'express';
import { API_PREFIX } from '../config/constants';
import { getValidated } from '../middleware/validate';
import type { AuthService, RequestMeta, Session } from '../services/auth.service';
import { toUserDto } from '../services/dto';
import { readCookie } from '../utils/cookies';

export const REFRESH_COOKIE = 'eee_refresh';
/** The cookie is sent only to the auth endpoints, never with other API calls. */
export const REFRESH_COOKIE_PATH = `${API_PREFIX}/auth`;

export interface CookieSettings {
  secure: boolean;
}

export function requestMeta(req: Request): RequestMeta {
  return { ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null };
}

/** Set the refresh cookie and answer with the access token and the user. */
export function sendSession(
  res: Response,
  session: Session,
  cookie: CookieSettings,
  status = 200,
): void {
  res.cookie(REFRESH_COOKIE, session.refreshToken, {
    httpOnly: true,
    secure: cookie.secure,
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
    expires: session.refreshExpiresAt,
  });
  res.set('Cache-Control', 'no-store');
  res.status(status).json({
    accessToken: session.accessToken,
    expiresIn: session.expiresIn,
    user: toUserDto(session.user),
  });
}

export function clearSessionCookie(res: Response, cookie: CookieSettings): void {
  res.clearCookie(REFRESH_COOKIE, {
    httpOnly: true,
    secure: cookie.secure,
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
  });
}

export interface AuthController {
  register: RequestHandler;
  login: RequestHandler;
  refresh: RequestHandler;
  logout: RequestHandler;
}

export function createAuthController(auth: AuthService, cookie: CookieSettings): AuthController {
  return {
    register: async (req, res) => {
      sendSession(
        res,
        await auth.register(getValidated<RegisterRequest>(res, 'body'), requestMeta(req)),
        cookie,
        201,
      );
    },
    login: async (req, res) => {
      sendSession(
        res,
        await auth.login(getValidated<LoginRequest>(res, 'body'), requestMeta(req)),
        cookie,
      );
    },
    refresh: async (req, res) => {
      try {
        sendSession(
          res,
          await auth.refresh(readCookie(req.get('cookie'), REFRESH_COOKIE), requestMeta(req)),
          cookie,
        );
      } catch (error) {
        clearSessionCookie(res, cookie);
        throw error;
      }
    },
    logout: async (req, res) => {
      await auth.logout(readCookie(req.get('cookie'), REFRESH_COOKIE), requestMeta(req));
      clearSessionCookie(res, cookie);
      res.status(204).end();
    },
  };
}

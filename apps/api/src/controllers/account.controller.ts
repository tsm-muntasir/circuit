import type {
  ChangePasswordRequest,
  DeleteAccountRequest,
  UpdateProfileRequest,
} from '@eee/schemas';
import type { RequestHandler } from 'express';
import { currentUser } from '../middleware/auth';
import { getValidated } from '../middleware/validate';
import type { AccountService } from '../services/account.service';
import { toUserDto } from '../services/dto';
import type { CookieSettings } from './auth.controller';
import { clearSessionCookie, requestMeta, sendSession } from './auth.controller';

export interface AccountController {
  me: RequestHandler;
  update: RequestHandler;
  changePassword: RequestHandler;
  remove: RequestHandler;
  exportData: RequestHandler;
}

export function createAccountController(
  service: AccountService,
  cookie: CookieSettings,
): AccountController {
  return {
    me: (_req, res) => {
      res.json(toUserDto(currentUser(res)));
    },
    update: async (_req, res) => {
      res.json(
        toUserDto(
          await service.updateProfile(
            currentUser(res),
            getValidated<UpdateProfileRequest>(res, 'body'),
          ),
        ),
      );
    },
    changePassword: async (req, res) => {
      sendSession(
        res,
        await service.changePassword(
          currentUser(res),
          getValidated<ChangePasswordRequest>(res, 'body'),
          requestMeta(req),
        ),
        cookie,
      );
    },
    remove: async (req, res) => {
      await service.deleteAccount(
        currentUser(res),
        getValidated<DeleteAccountRequest>(res, 'body').password,
        requestMeta(req),
      );
      clearSessionCookie(res, cookie);
      res.status(204).end();
    },
    exportData: async (_req, res) => {
      const data = await service.exportData(currentUser(res));
      res.set('Content-Disposition', 'attachment; filename="eee-circuit-studio-account.json"');
      res.set('Cache-Control', 'no-store');
      res.json(data);
    },
  };
}

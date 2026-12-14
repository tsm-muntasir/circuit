import {
  changePasswordSchema,
  createFolderSchema,
  createProjectSchema,
  createVersionSchema,
  deleteAccountSchema,
  deleteQuerySchema,
  duplicateProjectSchema,
  idParamsSchema,
  importProjectSchema,
  lessonSlugParamsSchema,
  listProjectsQuerySchema,
  loginRequestSchema,
  practiceAttemptSchema,
  registerRequestSchema,
  saveDraftSchema,
  updateFolderSchema,
  updateProfileSchema,
  updateProgressSchema,
  updateProjectSchema,
  versionParamsSchema,
} from '@eee/schemas';
import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { AccountController } from '../controllers/account.controller';
import type { AuthController } from '../controllers/auth.controller';
import type { LearningController } from '../controllers/learning.controller';
import type { FolderController, ProjectController } from '../controllers/project.controller';
import { requireCsrfHeader } from '../middleware/auth';
import { validate } from '../middleware/validate';

export interface AccountRouterDeps {
  auth: AuthController;
  account: AccountController;
  projects: ProjectController;
  folders: FolderController;
  learning: LearningController;
  requireAuth: RequestHandler;
  loginLimiter: RequestHandler;
  registerLimiter: RequestHandler;
}

/** Auth, the user's own account, projects, folders and learning (docs/05-api-spec.md sections 3.1 to 3.3 and 3.7). */
export function createAccountRouter(deps: AccountRouterDeps): Router {
  const router = Router();
  const { auth, account, projects, folders, learning, requireAuth } = deps;
  const body = (schema: Parameters<typeof validate>[1]) => validate('body', schema);
  const params = (schema: Parameters<typeof validate>[1]) => validate('params', schema);

  router.post('/auth/register', deps.registerLimiter, body(registerRequestSchema), auth.register);
  router.post('/auth/login', deps.loginLimiter, body(loginRequestSchema), auth.login);
  router.post('/auth/refresh', requireCsrfHeader, auth.refresh);
  router.post('/auth/logout', requireCsrfHeader, auth.logout);

  router.get('/users/me', requireAuth, account.me);
  router.patch('/users/me', requireAuth, body(updateProfileSchema), account.update);
  router.post(
    '/users/me/change-password',
    requireAuth,
    body(changePasswordSchema),
    account.changePassword,
  );
  router.delete('/users/me', requireAuth, body(deleteAccountSchema), account.remove);
  router.get('/users/me/export', requireAuth, account.exportData);

  router.get('/projects', requireAuth, validate('query', listProjectsQuerySchema), projects.list);
  router.post('/projects', requireAuth, body(createProjectSchema), projects.create);
  router.post('/projects/import', requireAuth, body(importProjectSchema), projects.importFile);
  router.get('/projects/:id', requireAuth, params(idParamsSchema), projects.get);
  router.patch(
    '/projects/:id',
    requireAuth,
    params(idParamsSchema),
    body(updateProjectSchema),
    projects.update,
  );
  router.delete(
    '/projects/:id',
    requireAuth,
    params(idParamsSchema),
    validate('query', deleteQuerySchema),
    projects.remove,
  );
  router.post('/projects/:id/restore', requireAuth, params(idParamsSchema), projects.restore);
  router.post(
    '/projects/:id/duplicate',
    requireAuth,
    params(idParamsSchema),
    body(duplicateProjectSchema),
    projects.duplicate,
  );
  router.put(
    '/projects/:id/draft',
    requireAuth,
    params(idParamsSchema),
    body(saveDraftSchema),
    projects.saveDraft,
  );
  router.get('/projects/:id/versions', requireAuth, params(idParamsSchema), projects.listVersions);
  router.post(
    '/projects/:id/versions',
    requireAuth,
    params(idParamsSchema),
    body(createVersionSchema),
    projects.createVersion,
  );
  router.get(
    '/projects/:id/versions/:versionId',
    requireAuth,
    params(versionParamsSchema),
    projects.getVersion,
  );
  router.post(
    '/projects/:id/versions/:versionId/restore',
    requireAuth,
    params(versionParamsSchema),
    projects.restoreVersion,
  );
  router.get('/projects/:id/export', requireAuth, params(idParamsSchema), projects.exportFile);

  router.get('/folders', requireAuth, folders.list);
  router.post('/folders', requireAuth, body(createFolderSchema), folders.create);
  router.patch(
    '/folders/:id',
    requireAuth,
    params(idParamsSchema),
    body(updateFolderSchema),
    folders.update,
  );
  router.delete(
    '/folders/:id',
    requireAuth,
    params(idParamsSchema),
    validate('query', deleteQuerySchema),
    folders.remove,
  );

  router.get('/learning/progress', requireAuth, learning.progress);
  router.put(
    '/learning/progress/:slug',
    requireAuth,
    params(lessonSlugParamsSchema),
    body(updateProgressSchema),
    learning.updateProgress,
  );
  router.post('/practice/attempts', requireAuth, body(practiceAttemptSchema), learning.attempt);
  router.get('/practice/scores', requireAuth, learning.scores);
  return router;
}

import {
  changePasswordSchema,
  componentParamsSchema,
  createFolderSchema,
  createLabSessionSchema,
  createNoteSchema,
  createRunSchema,
  createProjectSchema,
  createVersionSchema,
  deleteAccountSchema,
  deleteQuerySchema,
  duplicateProjectSchema,
  forgotPasswordSchema,
  idParamsSchema,
  importProjectSchema,
  lessonSlugParamsSchema,
  labSessionIdParamsSchema,
  listLabSessionsQuerySchema,
  listNotesQuerySchema,
  listProjectsQuerySchema,
  loginRequestSchema,
  noteIdParamsSchema,
  practiceAttemptSchema,
  recordToolUseSchema,
  registerRequestSchema,
  resetPasswordSchema,
  runParamsSchema,
  saveDraftSchema,
  sessionParamsSchema,
  toolParamsSchema,
  updateFolderSchema,
  saveLabDocumentSchema,
  updateLabSessionSchema,
  updateNoteSchema,
  updateProfileSchema,
  updateProgressSchema,
  updateProjectSchema,
  verifyEmailSchema,
  versionParamsSchema,
} from '@eee/schemas';
import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { AccountController } from '../controllers/account.controller';
import type { AuthController } from '../controllers/auth.controller';
import type { LearningController } from '../controllers/learning.controller';
import type { FavoriteController } from '../controllers/favorite.controller';
import type { LabSessionController } from '../controllers/labSession.controller';
import type { NoteController } from '../controllers/note.controller';
import type { FolderController, ProjectController } from '../controllers/project.controller';
import type { RecoveryController } from '../controllers/recovery.controller';
import type { SimulationController } from '../controllers/simulation.controller';
import { requireCsrfHeader } from '../middleware/auth';
import { validate } from '../middleware/validate';

export interface AccountRouterDeps {
  auth: AuthController;
  account: AccountController;
  projects: ProjectController;
  folders: FolderController;
  learning: LearningController;
  recovery: RecoveryController;
  simulations: SimulationController;
  notes: NoteController;
  favorites: FavoriteController;
  /** Absent when the Virtual Lab is turned off. */
  labSessions: LabSessionController | undefined;
  requireAuth: RequestHandler;
  loginLimiter: RequestHandler;
  registerLimiter: RequestHandler;
  /** For asking for a reset mail: few per hour per address. */
  resetLimiter: RequestHandler;
}

/** Auth, the user's own account, projects, folders and learning (docs/05-api-spec.md sections 3.1 to 3.3 and 3.7). */
export function createAccountRouter(deps: AccountRouterDeps): Router {
  const router = Router();
  const {
    auth,
    account,
    projects,
    folders,
    learning,
    recovery,
    simulations,
    notes,
    favorites,
    labSessions,
    requireAuth,
  } = deps;
  const body = (schema: Parameters<typeof validate>[1]) => validate('body', schema);
  const params = (schema: Parameters<typeof validate>[1]) => validate('params', schema);

  router.post('/auth/register', deps.registerLimiter, body(registerRequestSchema), auth.register);
  router.post('/auth/login', deps.loginLimiter, body(loginRequestSchema), auth.login);
  router.post('/auth/refresh', requireCsrfHeader, auth.refresh);
  router.post('/auth/logout', requireCsrfHeader, auth.logout);

  router.post(
    '/auth/forgot-password',
    deps.resetLimiter,
    body(forgotPasswordSchema),
    recovery.forgotPassword,
  );
  router.post(
    '/auth/reset-password',
    deps.resetLimiter,
    body(resetPasswordSchema),
    recovery.resetPassword,
  );
  router.post(
    '/auth/verify-email',
    deps.resetLimiter,
    body(verifyEmailSchema),
    recovery.verifyEmail,
  );
  router.post('/auth/send-verification', requireAuth, deps.resetLimiter, recovery.sendVerification);
  // Under /auth so that the browser sends the refresh cookie, which is how the current device is recognised.
  router.get('/auth/sessions', requireAuth, recovery.listSessions);
  router.delete('/auth/sessions', requireAuth, recovery.endOtherSessions);
  router.delete(
    '/auth/sessions/:id',
    requireAuth,
    params(sessionParamsSchema),
    recovery.endSession,
  );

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

  router.get('/projects/:id/simulations', requireAuth, params(idParamsSchema), simulations.list);
  router.post(
    '/projects/:id/simulations',
    requireAuth,
    params(idParamsSchema),
    body(createRunSchema),
    simulations.create,
  );
  router.get('/simulations/:id', requireAuth, params(runParamsSchema), simulations.get);
  router.delete('/simulations/:id', requireAuth, params(runParamsSchema), simulations.remove);
  router.post(
    '/simulations/:id/compare',
    requireAuth,
    params(runParamsSchema),
    simulations.compare,
  );

  router.get('/notes', requireAuth, validate('query', listNotesQuerySchema), notes.list);
  router.post('/notes', requireAuth, body(createNoteSchema), notes.create);
  router.patch(
    '/notes/:id',
    requireAuth,
    params(noteIdParamsSchema),
    body(updateNoteSchema),
    notes.update,
  );
  router.delete('/notes/:id', requireAuth, params(noteIdParamsSchema), notes.remove);

  if (labSessions !== undefined) {
    const idParams = params(labSessionIdParamsSchema);
    router.get(
      '/lab/sessions',
      requireAuth,
      validate('query', listLabSessionsQuerySchema),
      labSessions.list,
    );
    router.post('/lab/sessions', requireAuth, body(createLabSessionSchema), labSessions.create);
    router.get('/lab/sessions/:id', requireAuth, idParams, labSessions.get);
    router.put(
      '/lab/sessions/:id/document',
      requireAuth,
      idParams,
      body(saveLabDocumentSchema),
      labSessions.saveDocument,
    );
    router.patch(
      '/lab/sessions/:id',
      requireAuth,
      idParams,
      body(updateLabSessionSchema),
      labSessions.update,
    );
    router.delete('/lab/sessions/:id', requireAuth, idParams, labSessions.remove);
  }

  router.get('/favorites', requireAuth, favorites.list);
  router.put('/favorites/tools/:toolId', requireAuth, params(toolParamsSchema), favorites.addTool);
  router.delete(
    '/favorites/tools/:toolId',
    requireAuth,
    params(toolParamsSchema),
    favorites.removeTool,
  );
  router.put(
    '/favorites/components/:componentType',
    requireAuth,
    params(componentParamsSchema),
    favorites.addComponent,
  );
  router.delete(
    '/favorites/components/:componentType',
    requireAuth,
    params(componentParamsSchema),
    favorites.removeComponent,
  );
  router.post('/tools/use', requireAuth, body(recordToolUseSchema), favorites.recordUse);
  router.get('/tools/recent', requireAuth, favorites.recent);
  router.get('/dashboard/summary', requireAuth, favorites.dashboard);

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

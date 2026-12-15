import cors from 'cors';
import express from 'express';
import type { Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { API_PREFIX } from './config/constants';
import type { Env } from './config/env';
import { createAccountController } from './controllers/account.controller';
import { createFavoriteController } from './controllers/favorite.controller';
import { createLabSessionController } from './controllers/labSession.controller';
import { createNoteController } from './controllers/note.controller';
import { createRecoveryController } from './controllers/recovery.controller';
import { createSimulationController } from './controllers/simulation.controller';
import { createAnalysisController } from './controllers/analysis.controller';
import { createAuthController } from './controllers/auth.controller';
import { createLearningController } from './controllers/learning.controller';
import { createFolderController, createProjectController } from './controllers/project.controller';
import { requireAuth } from './middleware/auth';
import { createHealthController } from './controllers/health.controller';
import { createErrorHandler } from './middleware/error-handler';
import { notFound } from './middleware/not-found';
import { createRateLimiter } from './middleware/rate-limit';
import { requestId } from './middleware/request-id';
import type { HealthRepository } from './repositories/health.repository';
import type { Store } from './repositories/store';
import { createAccessTokenSigner } from './security/tokens';
import { AccountService } from './services/account.service';
import { AuthService } from './services/auth.service';
import { FolderService } from './services/folder.service';
import { FavoriteService } from './services/favorite.service';
import { LearningService } from './services/learning.service';
import { LabSessionService } from './services/labSession.service';
import { NoteService } from './services/note.service';
import { RecoveryService } from './services/recovery.service';
import { SimulationService } from './services/simulation.service';
import { ProjectService } from './services/project.service';
import { createApiRouter } from './routes';
import { createInlineRunner, type AnalysisRunner } from './analysis/pool';
import { type ErrorReporter, noopReporter } from './observability/errorReporter';
import { createLogMailer, type Mailer } from './mail/mailer';
import { noPasswordCheck, type PasswordCheck } from './security/breach';
import { AnalysisService } from './services/analysis.service';
import { HealthService } from './services/health.service';
import { jsonReplacer } from './utils/json';
import type { Logger } from './utils/logger';

export type AppConfig = Pick<
  Env,
  | 'CORS_ORIGINS'
  | 'BODY_LIMIT'
  | 'RATE_LIMIT_WINDOW_MS'
  | 'RATE_LIMIT_MAX'
  | 'TRUST_PROXY'
  | 'ANALYSIS_MAX_NODES'
  | 'ANALYSIS_MAX_TRANSIENT_STEPS'
  | 'ANALYSIS_RATE_LIMIT_MAX'
  | 'JWT_SECRET'
  | 'ACCESS_TOKEN_TTL_SECONDS'
  | 'REFRESH_TOKEN_TTL_DAYS'
  | 'COOKIE_SECURE'
  | 'AUTH_LOGIN_RATE_MAX'
  | 'AUTH_REGISTER_RATE_MAX'
  | 'MAX_PROJECTS_PER_USER'
  | 'MAX_VERSIONS_PER_PROJECT'
  | 'MAX_FOLDERS_PER_USER'
  | 'MAX_RUNS_PER_PROJECT'
  | 'MAX_RESULT_BYTES'
  | 'MAX_NOTES_PER_USER'
  | 'MAX_LAB_SESSIONS_PER_USER'
  | 'VIRTUAL_LAB'
  | 'AUTH_RESET_RATE_MAX'
  | 'APP_URL'
>;

export interface AppDependencies {
  config: AppConfig;
  logger: Logger;
  healthRepository: HealthRepository;
  store: Store;
  /** The clock, replaceable in tests. */
  now?: () => Date;
  /** How the login delay waits, replaceable in tests. */
  sleep?: (ms: number) => Promise<void>;
  /**
   * Runs analyses. server.ts passes a worker pool (and closes it on shutdown). Without one, analyses run on the
   * request thread, which is what most tests want.
   */
  analysis?: AnalysisRunner;
  /** Where unexpected errors are reported (NFR-14). server.ts passes a webhook reporter when one is set up. */
  errorReporter?: ErrorReporter;
  /** Sends e-mail. Without one, messages are dropped with a log line saying so. */
  mailer?: Mailer;
  /** Refuses breached passwords. Without one, no password is refused for that reason. */
  passwordCheck?: PasswordCheck;
}

/**
 * Build the Express app. Nothing is read from the environment or started here, so tests
 * can create an app with fakes and call it through Supertest without opening a port.
 */
export function createApp({
  config,
  logger,
  healthRepository,
  store,
  now = () => new Date(),
  sleep,
  analysis = createInlineRunner({ maxNodes: config.ANALYSIS_MAX_NODES }),
  errorReporter = noopReporter,
  mailer = createLogMailer(logger),
  passwordCheck = noPasswordCheck,
}: AppDependencies): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('json replacer', jsonReplacer);
  if (config.TRUST_PROXY > 0) app.set('trust proxy', config.TRUST_PROXY);

  app.use(requestId());
  app.use(
    pinoHttp({
      logger,
      customProps: (_req, res) => ({
        requestId: (res as unknown as express.Response).locals?.requestId,
      }),
      autoLogging: { ignore: (req) => req.url?.endsWith('/health') === true },
    }),
  );
  app.use(helmet());
  app.use(cors({ origin: config.CORS_ORIGINS, credentials: true }));
  app.use(createRateLimiter({ windowMs: config.RATE_LIMIT_WINDOW_MS, max: config.RATE_LIMIT_MAX }));
  app.use(express.json({ limit: config.BODY_LIMIT }));

  const healthService = new HealthService(healthRepository);
  const signer = createAccessTokenSigner(config.JWT_SECRET, config.ACCESS_TOKEN_TTL_SECONDS, now);
  const recovery = new RecoveryService(store, mailer, passwordCheck, {
    appUrl: config.APP_URL,
    logger,
    now,
  });
  const auth = new AuthService(store, signer, {
    refreshTokenTtlDays: config.REFRESH_TOKEN_TTL_DAYS,
    now,
    passwords: passwordCheck,
    // The confirmation mail goes out in the background and never holds up, or fails, a registration.
    afterRegister: (user) => {
      recovery.sendVerification(user).catch((error: unknown) => {
        logger.warn({ err: error }, 'Could not send the confirmation mail');
      });
    },
    ...(sleep !== undefined && { sleep }),
  });
  const cookie = { secure: config.COOKIE_SECURE };
  const analysisService = new AnalysisService(
    { maxTransientSteps: config.ANALYSIS_MAX_TRANSIENT_STEPS },
    analysis,
  );
  const projectService = new ProjectService(
    store,
    {
      maxProjects: config.MAX_PROJECTS_PER_USER,
      maxVersions: config.MAX_VERSIONS_PER_PROJECT,
    },
    now,
  );
  app.use(
    API_PREFIX,
    createApiRouter({
      health: createHealthController(healthService),
      analysis: createAnalysisController(analysisService),
      analysisLimiter: createRateLimiter({ windowMs: 60_000, max: config.ANALYSIS_RATE_LIMIT_MAX }),
      accounts: {
        auth: createAuthController(auth, cookie),
        account: createAccountController(
          new AccountService(store, auth, now, passwordCheck),
          cookie,
        ),
        projects: createProjectController(projectService),
        folders: createFolderController(
          new FolderService(store, { maxFolders: config.MAX_FOLDERS_PER_USER, maxDepth: 8 }, now),
        ),
        learning: createLearningController(new LearningService(store, now)),
        recovery: createRecoveryController(recovery, auth),
        simulations: createSimulationController(
          new SimulationService(store, projectService, analysisService, {
            maxRunsPerProject: config.MAX_RUNS_PER_PROJECT,
            maxResultBytes: config.MAX_RESULT_BYTES,
          }),
        ),
        notes: createNoteController(
          new NoteService(store, { maxNotesPerUser: config.MAX_NOTES_PER_USER }),
        ),
        favorites: createFavoriteController(new FavoriteService(store), now),
        labSessions: config.VIRTUAL_LAB
          ? createLabSessionController(
              new LabSessionService(
                store,
                { maxSessionsPerUser: config.MAX_LAB_SESSIONS_PER_USER },
                now,
              ),
            )
          : undefined,
        requireAuth: requireAuth(auth),
        loginLimiter: createRateLimiter({ windowMs: 15 * 60_000, max: config.AUTH_LOGIN_RATE_MAX }),
        registerLimiter: createRateLimiter({
          windowMs: 60 * 60_000,
          max: config.AUTH_REGISTER_RATE_MAX,
        }),
        resetLimiter: createRateLimiter({
          windowMs: 60 * 60_000,
          max: config.AUTH_RESET_RATE_MAX,
        }),
      },
      observability: {
        reporter: errorReporter,
        logger,
        // A page in an error loop must not flood the log or the tracker.
        limiter: createRateLimiter({ windowMs: 60_000, max: 10 }),
      },
    }),
  );

  app.use(notFound);
  app.use(createErrorHandler(logger, errorReporter));
  return app;
}

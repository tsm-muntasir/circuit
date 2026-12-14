import cors from 'cors';
import express from 'express';
import type { Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { API_PREFIX } from './config/constants';
import type { Env } from './config/env';
import { createHealthController } from './controllers/health.controller';
import { createErrorHandler } from './middleware/error-handler';
import { notFound } from './middleware/not-found';
import { createRateLimiter } from './middleware/rate-limit';
import { requestId } from './middleware/request-id';
import type { HealthRepository } from './repositories/health.repository';
import { createApiRouter } from './routes';
import { HealthService } from './services/health.service';
import type { Logger } from './utils/logger';

export type AppConfig = Pick<
  Env,
  'CORS_ORIGINS' | 'BODY_LIMIT' | 'RATE_LIMIT_WINDOW_MS' | 'RATE_LIMIT_MAX' | 'TRUST_PROXY'
>;

export interface AppDependencies {
  config: AppConfig;
  logger: Logger;
  healthRepository: HealthRepository;
}

/**
 * Build the Express app. Nothing is read from the environment or started here, so tests
 * can create an app with fakes and call it through Supertest without opening a port.
 */
export function createApp({ config, logger, healthRepository }: AppDependencies): Express {
  const app = express();
  app.disable('x-powered-by');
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
  app.use(API_PREFIX, createApiRouter({ health: createHealthController(healthService) }));

  app.use(notFound);
  app.use(createErrorHandler(logger));
  return app;
}

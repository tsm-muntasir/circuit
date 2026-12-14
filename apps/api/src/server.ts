import { createInlineRunner, createWorkerPool } from './analysis/pool';
import { createApp } from './app';
import { createLogMailer, createSmtpMailer } from './mail/mailer';
import { createWebhookReporter, noopReporter } from './observability/errorReporter';
import { createPwnedPasswordCheck, noPasswordCheck } from './security/breach';
import { loadEnv } from './config/env';
import type { Env } from './config/env';
import { createPrismaClient } from './db/prisma';
import { PrismaHealthRepository } from './repositories/health.repository';
import { createPrismaStore } from './repositories/prisma.store';
import { createLogger } from './utils/logger';

let env: Env;
try {
  env = loadEnv();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

const logger = createLogger(env.LOG_LEVEL);
const prisma = createPrismaClient(env.DATABASE_URL);
const limits = { maxNodes: env.ANALYSIS_MAX_NODES };
const analysis =
  env.ANALYSIS_WORKERS > 0
    ? createWorkerPool({
        limits,
        size: env.ANALYSIS_WORKERS,
        timeoutMs: env.ANALYSIS_TIMEOUT_MS,
        maxQueue: env.ANALYSIS_QUEUE_MAX,
      })
    : createInlineRunner(limits);
if (env.ANALYSIS_WORKERS === 0) {
  logger.warn('ANALYSIS_WORKERS=0: analyses run on the request thread with no time limit');
}
const errorReporter =
  env.ERROR_REPORT_URL === undefined
    ? noopReporter
    : createWebhookReporter({ url: env.ERROR_REPORT_URL, logger });
const app = createApp({
  config: env,
  logger,
  healthRepository: new PrismaHealthRepository(prisma),
  store: createPrismaStore(prisma),
  analysis,
  errorReporter,
  mailer:
    env.SMTP_URL === undefined
      ? createLogMailer(logger, { logBody: env.MAIL_LOG_BODY })
      : createSmtpMailer(env.SMTP_URL, env.MAIL_FROM),
  passwordCheck: env.BREACH_CHECK ? createPwnedPasswordCheck({ logger }) : noPasswordCheck,
});

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'API listening');
});

function shutdown(signal: string): void {
  logger.info({ signal }, 'Shutting down');
  const forceExit = setTimeout(() => process.exit(1), 10_000);
  forceExit.unref();
  server.close(() => {
    Promise.all([analysis.close(), prisma.$disconnect()])
      .catch((error: unknown) => logger.error({ err: error }, 'Error during shutdown'))
      .finally(() => process.exit(0));
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

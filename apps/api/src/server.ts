import { createApp } from './app';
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
const app = createApp({
  config: env,
  logger,
  healthRepository: new PrismaHealthRepository(prisma),
  store: createPrismaStore(prisma),
});

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'API listening');
});

function shutdown(signal: string): void {
  logger.info({ signal }, 'Shutting down');
  const forceExit = setTimeout(() => process.exit(1), 10_000);
  forceExit.unref();
  server.close(() => {
    prisma
      .$disconnect()
      .catch((error: unknown) => logger.error({ err: error }, 'Error closing database'))
      .finally(() => process.exit(0));
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

import { loadEnv } from './config/env';
import { createPrismaClient } from './db/prisma';
import { createPrismaStore } from './repositories/prisma.store';
import { runPurge } from './services/maintenance';
import { createLogger } from './utils/logger';

/**
 * The nightly clean-up, as a command: `node dist/purge.js`. It removes projects and accounts that have been in the
 * trash for PURGE_GRACE_DAYS, and expired tokens, then exits. Schedule it however the host schedules jobs.
 */
const env = loadEnv();
const logger = createLogger(env.LOG_LEVEL);
const prisma = createPrismaClient(env.DATABASE_URL);
try {
  await runPurge(createPrismaStore(prisma), logger, env.PURGE_GRACE_DAYS);
} catch (error) {
  logger.error({ err: error }, 'Purge failed');
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}

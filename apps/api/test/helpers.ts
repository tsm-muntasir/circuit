import { pino } from 'pino';
import { createApp } from '../src/app';
import type { AppConfig } from '../src/app';
import type { HealthRepository } from '../src/repositories/health.repository';

export const testConfig: AppConfig = {
  CORS_ORIGINS: ['http://localhost:5173'],
  BODY_LIMIT: '2mb',
  RATE_LIMIT_WINDOW_MS: 60_000,
  RATE_LIMIT_MAX: 1000,
  TRUST_PROXY: 0,
  ANALYSIS_MAX_NODES: 200,
  ANALYSIS_MAX_TRANSIENT_STEPS: 20_000,
  ANALYSIS_RATE_LIMIT_MAX: 1000,
};

export const healthyRepository: HealthRepository = { ping: async () => undefined };

export function buildTestApp(
  overrides: { config?: Partial<AppConfig>; repository?: HealthRepository } = {},
) {
  return createApp({
    config: { ...testConfig, ...overrides.config },
    logger: pino({ level: 'silent' }),
    healthRepository: overrides.repository ?? healthyRepository,
  });
}

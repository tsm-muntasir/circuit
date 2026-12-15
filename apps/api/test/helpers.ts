import { pino } from 'pino';
import type { AnalysisRunner } from '../src/analysis/pool';
import type { Mailer } from '../src/mail/mailer';
import type { ErrorReporter } from '../src/observability/errorReporter';
import type { PasswordCheck } from '../src/security/breach';
import { createApp } from '../src/app';
import type { AppConfig } from '../src/app';
import type { HealthRepository } from '../src/repositories/health.repository';
import { createMemoryStore } from '../src/repositories/memory.store';
import type { Store } from '../src/repositories/store';

export const testConfig: AppConfig = {
  CORS_ORIGINS: ['http://localhost:5173'],
  BODY_LIMIT: '2mb',
  RATE_LIMIT_WINDOW_MS: 60_000,
  RATE_LIMIT_MAX: 1000,
  TRUST_PROXY: 0,
  ANALYSIS_MAX_NODES: 200,
  ANALYSIS_MAX_TRANSIENT_STEPS: 20_000,
  ANALYSIS_RATE_LIMIT_MAX: 1000,
  JWT_SECRET: 'test-secret-that-is-long-enough-for-hs256-0123456789',
  ACCESS_TOKEN_TTL_SECONDS: 900,
  REFRESH_TOKEN_TTL_DAYS: 7,
  COOKIE_SECURE: true,
  AUTH_LOGIN_RATE_MAX: 1000,
  AUTH_REGISTER_RATE_MAX: 1000,
  MAX_PROJECTS_PER_USER: 500,
  MAX_VERSIONS_PER_PROJECT: 200,
  MAX_FOLDERS_PER_USER: 200,
  MAX_RUNS_PER_PROJECT: 50,
  MAX_RESULT_BYTES: 2_000_000,
  MAX_NOTES_PER_USER: 1000,
  MAX_LAB_SESSIONS_PER_USER: 200,
  VIRTUAL_LAB: true,
  AUTH_RESET_RATE_MAX: 1000,
  APP_URL: 'https://studio.example.com',
};

export const healthyRepository: HealthRepository = { ping: async () => undefined };

export interface TestAppOptions {
  config?: Partial<AppConfig>;
  repository?: HealthRepository;
  store?: Store;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  analysis?: AnalysisRunner;
  errorReporter?: ErrorReporter;
  mailer?: Mailer;
  passwordCheck?: PasswordCheck;
}

export function buildTestApp(overrides: TestAppOptions = {}) {
  return createApp({
    config: { ...testConfig, ...overrides.config },
    logger: pino({ level: 'silent' }),
    healthRepository: overrides.repository ?? healthyRepository,
    store: overrides.store ?? createMemoryStore(overrides.now),
    ...(overrides.now !== undefined && { now: overrides.now }),
    sleep: overrides.sleep ?? (async () => undefined),
    ...(overrides.analysis !== undefined && { analysis: overrides.analysis }),
    ...(overrides.errorReporter !== undefined && { errorReporter: overrides.errorReporter }),
    ...(overrides.mailer !== undefined && { mailer: overrides.mailer }),
    ...(overrides.passwordCheck !== undefined && { passwordCheck: overrides.passwordCheck }),
  });
}

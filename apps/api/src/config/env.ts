import { availableParallelism } from 'node:os';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  /** Comma-separated list of allowed browser origins. */
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin !== ''),
    ),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Maximum request body size (docs/05 section 4). */
  BODY_LIMIT: z.string().default('2mb'),
  RATE_LIMIT_WINDOW_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 60 * 1000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  /** Largest circuit (in nodes) an analysis request may contain. The solver is dense, so cost grows with the cube. */
  ANALYSIS_MAX_NODES: z.coerce.number().int().positive().default(200),
  /** Most time steps a transient request may take. With the time limit below, this bounds the work one request can ask for. */
  ANALYSIS_MAX_TRANSIENT_STEPS: z.coerce.number().int().positive().default(20_000),
  /**
   * Worker threads that run analyses, so that a long one does not hold up other requests. 0 runs them on the
   * request thread with no time limit (for debugging only). The default leaves one core for the request thread.
   */
  ANALYSIS_WORKERS: z.coerce
    .number()
    .int()
    .min(0)
    .max(64)
    .default(() => Math.max(1, Math.min(4, availableParallelism() - 1))),
  /** How long one analysis may run before it is stopped and answered with E_TIMEOUT. */
  ANALYSIS_TIMEOUT_MS: z.coerce.number().int().min(100).max(120_000).default(10_000),
  /** Analyses that may wait for a worker. Beyond this the API answers 503 ANALYSIS_BUSY. */
  ANALYSIS_QUEUE_MAX: z.coerce.number().int().min(0).default(32),
  ANALYSIS_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(60),
  /** Key that signs access tokens. At least 32 characters; generate one with `openssl rand -base64 48`. */
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  /** Send the refresh cookie only over HTTPS. Browsers treat http://localhost as secure, so local development works with this on. */
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  /** Login attempts per IP in 15 minutes, and registrations per IP in an hour (docs/05 section 2). */
  AUTH_LOGIN_RATE_MAX: z.coerce.number().int().positive().default(10),
  AUTH_REGISTER_RATE_MAX: z.coerce.number().int().positive().default(5),
  MAX_PROJECTS_PER_USER: z.coerce.number().int().positive().default(500),
  MAX_VERSIONS_PER_PROJECT: z.coerce.number().int().positive().default(200),
  MAX_FOLDERS_PER_USER: z.coerce.number().int().positive().default(200),
  MAX_RUNS_PER_PROJECT: z.coerce.number().int().positive().default(50),
  /** The most JSON a saved result may take. A longer run must use fewer points. */
  MAX_RESULT_BYTES: z.coerce.number().int().positive().default(2_000_000),
  MAX_NOTES_PER_USER: z.coerce.number().int().positive().default(1000),
  MAX_LAB_SESSIONS_PER_USER: z.coerce.number().int().positive().default(200),
  /** The Virtual Lab module. Set to `false` to turn its routes off. */
  VIRTUAL_LAB: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  /** Reset and confirmation requests per IP in an hour (docs/05 section 2). */
  AUTH_RESET_RATE_MAX: z.coerce.number().int().positive().default(10),
  /** Where people reach the web app, for the links in e-mails. No trailing slash needed. */
  APP_URL: z.url().default('http://localhost:5173'),
  /** A mail server, for example `smtp://mailpit:1025` or `smtps://user:pass@smtp.example.com:465`. Unset: mail is not sent. */
  SMTP_URL: z.string().min(1).optional(),
  MAIL_FROM: z.string().min(3).default('EEE Circuit Studio <no-reply@localhost>'),
  /** For development with no mail server: put the text of each dropped message in the log. Never in production. */
  MAIL_LOG_BODY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  /** Refuse passwords found in known breaches (Pwned Passwords, with only a 5-character hash prefix sent). */
  BREACH_CHECK: z
    .enum(['on', 'off'])
    .default('off')
    .transform((value) => value === 'on'),
  /** Days a project or account stays in the trash before the purge removes it. */
  PURGE_GRACE_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  /**
   * Error tracking (NFR-14): unexpected server errors and errors reported by browsers are POSTed as JSON to this
   * URL. Unset, they are only logged.
   */
  ERROR_REPORT_URL: z.url().optional(),
  /** Number of reverse proxies in front of the API (0 = none). Needed for correct client IPs. */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Parse and validate environment variables. Throws one error listing every problem,
 * so the process refuses to start with a missing or invalid setting.
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map(
      (issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`,
    );
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  return result.data;
}

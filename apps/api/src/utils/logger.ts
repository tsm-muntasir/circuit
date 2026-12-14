import { pino } from 'pino';
import type { Logger } from 'pino';

export type { Logger };

/** Structured JSON logger. Pass `silent` in tests. */
export function createLogger(level: string): Logger {
  return pino({
    level,
    // Never log credentials if a request object is ever logged.
    redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
  });
}

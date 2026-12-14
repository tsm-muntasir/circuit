import { APP_VERSION } from '../config/constants';
import type { Logger } from '../utils/logger';

/**
 * The error-tracking hook (NFR-14). Unexpected server errors (5xx) and errors reported by browsers go to a
 * reporter. The default does nothing beyond the log line the error handler already writes; with
 * ERROR_REPORT_URL set, each report is also POSTed as JSON to that URL, which can be any service or relay that
 * accepts a webhook.
 *
 * Reports carry no request bodies, query strings, cookies, tokens or user ids: only what is needed to find the
 * fault (the error, the route pattern, the request id to find the log line, the release).
 */
export interface ErrorReport {
  source: 'api' | 'web';
  name: string;
  message: string;
  stack?: string;
  /** For API errors: method and route pattern, for example `POST /api/v1/projects/:id/draft`. */
  route?: string;
  /** For browser errors: the page path, without query or fragment. */
  page?: string;
  requestId?: string;
  release: string;
  occurredAt: string;
}

export interface ErrorReporter {
  /** Never throws and never waits: reporting must not affect the request that failed. */
  report(report: Omit<ErrorReport, 'release' | 'occurredAt'>): void;
}

export const noopReporter: ErrorReporter = { report: () => undefined };

export interface WebhookReporterOptions {
  url: string;
  logger: Logger;
  /** Reports sent per minute at most. More are dropped (and counted in the log), so an error storm stays cheap. */
  maxPerMinute?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

export function createWebhookReporter({
  url,
  logger,
  maxPerMinute = 60,
  timeoutMs = 3000,
  fetchImpl = fetch,
  now = () => new Date(),
}: WebhookReporterOptions): ErrorReporter {
  let windowStart = 0;
  let sent = 0;
  let dropped = 0;

  return {
    report(partial) {
      const at = now();
      if (at.getTime() - windowStart >= 60_000) {
        if (dropped > 0)
          logger.warn({ dropped }, 'Error reports dropped over the per-minute limit');
        windowStart = at.getTime();
        sent = 0;
        dropped = 0;
      }
      if (sent >= maxPerMinute) {
        dropped += 1;
        return;
      }
      sent += 1;
      const body: ErrorReport = { ...partial, release: APP_VERSION, occurredAt: at.toISOString() };
      void fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      })
        .then((res) => {
          if (!res.ok) logger.warn({ status: res.status }, 'The error report was not accepted');
        })
        .catch((error: unknown) => {
          logger.warn({ err: error }, 'Could not send an error report');
        });
    },
  };
}

/** Keep a report's text fields to a bounded size. */
export function clip(text: string | undefined, max: number): string | undefined {
  if (text === undefined) return undefined;
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}

/**
 * Browser half of the error-tracking hook (NFR-14). Uncaught errors, unhandled promise rejections and errors
 * caught by the page error boundary are sent to the API (`POST /client-errors`), which logs them and passes them
 * to the configured tracker. Sending to our own origin keeps the Content-Security-Policy strict.
 *
 * Only the error and the page path go out: no query string, no fragment, no form contents. At most a few
 * reports leave one page load, and the same error is sent once.
 */

const BASE_URL: string = import.meta.env?.VITE_API_BASE_URL ?? '/api/v1';
const MAX_REPORTS_PER_LOAD = 5;

const sent = new Set<string>();

export interface ReportableError {
  name: string;
  message: string;
  stack?: string;
}

function toReportable(value: unknown): ReportableError {
  if (value instanceof Error) {
    return {
      name: value.name || 'Error',
      message: value.message,
      ...(value.stack !== undefined && value.stack !== '' && { stack: value.stack }),
    };
  }
  return { name: 'NonError', message: typeof value === 'string' ? value : safeString(value) };
}

function safeString(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/** Send one error. Never throws; a failed report is dropped. */
export function reportError(value: unknown, send: typeof fetch = fetch): void {
  if (sent.size >= MAX_REPORTS_PER_LOAD) return;
  const error = toReportable(value);
  const key = `${error.name}: ${error.message}`;
  if (sent.has(key)) return;
  sent.add(key);
  const body = {
    name: error.name.slice(0, 200),
    message: error.message.slice(0, 2000),
    ...(error.stack !== undefined && { stack: error.stack.slice(0, 8000) }),
    page: window.location.pathname.slice(0, 300) || '/',
  };
  try {
    void send(`${BASE_URL}/client-errors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      // Lets the report finish even if the page is being closed.
      keepalive: true,
      credentials: 'same-origin',
    }).catch(() => undefined);
  } catch {
    // Reporting must never cause a second error.
  }
}

/** Listen for uncaught errors and rejections on `target` (the window). Returns a function that stops listening. */
export function installErrorReporting(
  send: typeof fetch = fetch,
  target: EventTarget = window,
): () => void {
  const onError = (event: Event): void => {
    const { error, message } = event as ErrorEvent;
    reportError(error ?? message, send);
  };
  const onRejection = (event: Event): void =>
    reportError((event as PromiseRejectionEvent).reason, send);
  target.addEventListener('error', onError);
  target.addEventListener('unhandledrejection', onRejection);
  return () => {
    target.removeEventListener('error', onError);
    target.removeEventListener('unhandledrejection', onRejection);
  };
}

/** For tests: forget what has been sent. */
export function resetErrorReporting(): void {
  sent.clear();
}

import type { FieldError } from '@eee/schemas';

export interface AppErrorOptions {
  status: number;
  /** Stable machine-readable code, for example `VALIDATION_FAILED`. */
  code: string;
  title: string;
  detail?: string;
  errors?: FieldError[];
  /** Extra members of the problem body, for example the current revision in a 409. */
  extensions?: Record<string, unknown>;
  cause?: unknown;
}

/**
 * Error with an HTTP meaning. Services throw these. The central error handler turns them
 * into `application/problem+json`. Anything else becomes a generic 500.
 */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly title: string;
  readonly detail: string | undefined;
  readonly errors: FieldError[] | undefined;
  readonly extensions: Record<string, unknown> | undefined;

  constructor(options: AppErrorOptions) {
    super(options.detail ?? options.title, { cause: options.cause });
    this.name = 'AppError';
    this.status = options.status;
    this.code = options.code;
    this.title = options.title;
    this.detail = options.detail;
    this.errors = options.errors;
    this.extensions = options.extensions;
  }

  static badRequest(code: string, detail: string): AppError {
    return new AppError({ status: 400, code, title: 'Bad request', detail });
  }

  static unauthorized(code = 'UNAUTHORIZED', detail = 'Sign in to continue.'): AppError {
    return new AppError({ status: 401, code, title: 'Unauthorized', detail });
  }

  static forbidden(code: string, detail: string): AppError {
    return new AppError({ status: 403, code, title: 'Forbidden', detail });
  }

  static conflict(code: string, detail: string, extensions?: Record<string, unknown>): AppError {
    return new AppError({
      status: 409,
      code,
      title: 'Conflict',
      detail,
      ...(extensions !== undefined && { extensions }),
    });
  }

  static preconditionRequired(detail: string): AppError {
    return new AppError({
      status: 428,
      code: 'PRECONDITION_REQUIRED',
      title: 'Precondition required',
      detail,
    });
  }

  static notFound(detail = 'The requested resource does not exist.'): AppError {
    return new AppError({ status: 404, code: 'NOT_FOUND', title: 'Not found', detail });
  }

  static payloadTooLarge(): AppError {
    return new AppError({
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
      title: 'Payload too large',
      detail: 'The request body exceeds the allowed size.',
    });
  }

  static validation(errors: FieldError[]): AppError {
    return new AppError({
      status: 422,
      code: 'VALIDATION_FAILED',
      title: 'Validation failed',
      detail: `${errors.length} ${errors.length === 1 ? 'field is' : 'fields are'} invalid`,
      errors,
    });
  }

  static tooManyRequests(): AppError {
    return new AppError({
      status: 429,
      code: 'RATE_LIMITED',
      title: 'Too many requests',
      detail: 'Rate limit exceeded. Try again later.',
    });
  }

  static serviceUnavailable(code: string, detail: string, cause?: unknown): AppError {
    return new AppError({ status: 503, code, title: 'Service unavailable', detail, cause });
  }

  static internal(cause?: unknown): AppError {
    return new AppError({
      status: 500,
      code: 'INTERNAL_ERROR',
      title: 'Internal server error',
      detail: 'An unexpected error occurred.',
      cause,
    });
  }
}

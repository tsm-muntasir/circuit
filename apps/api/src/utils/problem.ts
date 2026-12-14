import type { ProblemDetails } from '@eee/schemas';
import { ERROR_TYPE_BASE } from '../config/constants';
import type { AppError } from './errors';

/** Build the RFC 9457 body for an error. `requestId` ties the response to the log line. */
export function toProblemDetails(
  error: AppError,
  requestId?: string,
): ProblemDetails & Record<string, unknown> {
  const problem: ProblemDetails & Record<string, unknown> = {
    // Extensions first, so they can never overwrite the standard members.
    ...error.extensions,
    type: `${ERROR_TYPE_BASE}/${error.code.toLowerCase().replace(/_/g, '-')}`,
    title: error.title,
    status: error.status,
    code: error.code,
  };
  if (error.detail !== undefined) problem.detail = error.detail;
  if (requestId !== undefined) problem.requestId = requestId;
  if (error.errors !== undefined) problem.errors = error.errors;
  return problem;
}

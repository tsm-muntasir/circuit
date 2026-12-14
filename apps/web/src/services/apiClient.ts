import {
  healthResponseSchema,
  problemDetailsSchema,
  readyResponseSchema,
  versionResponseSchema,
} from '@eee/schemas';
import type { ProblemDetails } from '@eee/schemas';
import type { z } from 'zod';

/** Error carrying the server's problem+json body when there is one. */
export class ApiError extends Error {
  readonly status: number;
  readonly problem: ProblemDetails | undefined;

  constructor(status: number, problem?: ProblemDetails) {
    super(problem?.detail ?? problem?.title ?? `Request failed with status ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.problem = problem;
  }
}

const BASE_URL: string = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';

async function request<T>(path: string, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${BASE_URL}${path}`, {
    headers: { Accept: 'application/json' },
    signal,
  });
  const body: unknown = await response.json().catch(() => undefined);

  if (!response.ok) {
    const problem = problemDetailsSchema.safeParse(body);
    throw new ApiError(response.status, problem.success ? problem.data : undefined);
  }
  // Validate at the boundary: a changed server response fails loudly here, not deep in the UI.
  return schema.parse(body);
}

export const api = {
  health: (signal?: AbortSignal) => request('/health', healthResponseSchema, signal),
  ready: (signal?: AbortSignal) => request('/ready', readyResponseSchema, signal),
  version: (signal?: AbortSignal) => request('/version', versionResponseSchema, signal),
};

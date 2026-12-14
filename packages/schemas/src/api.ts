import { z } from 'zod';

/** RFC 9457 problem details, as returned by every API error (docs/05 section 1). */
export const problemDetailsSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int().min(400).max(599),
  code: z.string(),
  detail: z.string().optional(),
  requestId: z.string().optional(),
  errors: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
});
export type ProblemDetails = z.infer<typeof problemDetailsSchema>;
export type FieldError = NonNullable<ProblemDetails['errors']>[number];

/** Query parameters for list endpoints: `?page=1&pageSize=20`, pageSize at most 100. */
export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  uptimeSeconds: z.number().nonnegative(),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const readyResponseSchema = z.object({
  status: z.literal('ready'),
});
export type ReadyResponse = z.infer<typeof readyResponseSchema>;

export const versionResponseSchema = z.object({
  app: z.string(),
  engine: z.string(),
});
export type VersionResponse = z.infer<typeof versionResponseSchema>;

/**
 * An error a browser reports (NFR-14). Text fields are bounded, and the page is a path only: no query string or
 * fragment, which could carry personal data.
 */
export const clientErrorReportSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  message: z.string().max(2000),
  stack: z.string().max(8000).optional(),
  page: z
    .string()
    .max(300)
    .regex(/^\/[^?#]*$/, 'A path starting with / and without a query or fragment.'),
});
export type ClientErrorReport = z.infer<typeof clientErrorReportSchema>;

import { z } from 'zod';

/** Saved runs (docs/05-api-spec.md section 3.5, NFR-17). */

export const RUN_KINDS = ['dc', 'ac', 'ac-sweep', 'transient', 'theorem', 'method'] as const;
export type RunKind = (typeof RUN_KINDS)[number];

const uuid = z.uuid('Not a valid id.');

/**
 * Save a run. The server solves it again from the project's own copy of the circuit, so a saved result is always
 * one the server produced. `name` picks the theorem or method for those kinds. Without `versionId` the run is made
 * from the working draft, which is first kept as a version so the run can be repeated.
 */
export const createRunSchema = z.strictObject({
  kind: z.enum(RUN_KINDS),
  name: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'A theorem or method name.')
    .max(40)
    .optional(),
  options: z.record(z.string(), z.unknown()).default({}),
  versionId: uuid.optional(),
});
export type CreateRunRequest = z.infer<typeof createRunSchema>;

export const runParamsSchema = z.strictObject({ id: uuid });

export const runSummarySchema = z.object({
  id: z.string(),
  projectId: z.string(),
  versionId: z.string().nullable(),
  kind: z.enum(RUN_KINDS),
  status: z.enum(['completed', 'failed']),
  /** The result's own verdict. Null when the run failed. */
  verified: z.boolean().nullable(),
  engineVersion: z.string(),
  durationMs: z.number(),
  createdAt: z.string(),
  /** The request: `{ name?, options }`. */
  config: z.record(z.string(), z.unknown()),
});
export type RunSummary = z.infer<typeof runSummarySchema>;

export const runDetailSchema = runSummarySchema.extend({
  result: z.unknown(),
  diagnostics: z.unknown(),
});
export type RunDetail = z.infer<typeof runDetailSchema>;

export const runComparisonSchema = z.object({
  runId: z.string(),
  engineVersionThen: z.string(),
  engineVersionNow: z.string(),
  sameEngineVersion: z.boolean(),
  /** Every number agrees to a relative 1e-9 and everything else is equal. */
  identical: z.boolean(),
  /** The largest relative difference between any two numbers, 0 when all are equal. */
  maxRelativeDifference: z.number(),
  verifiedThen: z.boolean().nullable(),
  verifiedNow: z.boolean().nullable(),
  /** The first differences beyond the tolerance, at most ten. */
  mismatches: z.array(z.object({ path: z.string(), then: z.unknown(), now: z.unknown() })),
});
export type RunComparison = z.infer<typeof runComparisonSchema>;

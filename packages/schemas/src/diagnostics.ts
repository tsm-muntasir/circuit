import { DIAGNOSTIC_CODES } from '@eee/circuit-engine';
import type { Diagnostic } from '@eee/circuit-engine';
import { z } from 'zod';

/**
 * Runtime validator for engine diagnostics crossing the API boundary.
 * The annotation makes the compiler fail if this schema drifts from the engine's
 * `Diagnostic` type, so the two cannot disagree silently.
 */
export const diagnosticSchema: z.ZodType<Diagnostic> = z.object({
  code: z.enum(DIAGNOSTIC_CODES),
  severity: z.enum(['error', 'warning', 'info']),
  message: z.string(),
  elementIds: z.array(z.string()).optional(),
  nodeIds: z.array(z.string()).optional(),
  componentIds: z.array(z.string()).optional(),
  wireIds: z.array(z.string()).optional(),
  junctionIds: z.array(z.string()).optional(),
  suggestion: z.string().optional(),
});

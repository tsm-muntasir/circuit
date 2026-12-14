import { createDiagnostic } from '../diagnostics/diagnostics.ts';
import type { Diagnostic } from '../diagnostics/diagnostics.ts';
import { ENGINE_VERSION } from '../version.ts';
import type { TheoremId, TheoremRefused } from './types.ts';

/** A refusal that carries reasons and no numbers. */
export function refuseTheorem(
  theorem: TheoremId,
  status: TheoremRefused['status'],
  reasons: string[],
  diagnostics: Diagnostic[] = reasons.map((r) => createDiagnostic('E_THEOREM_NOT_APPLICABLE', r)),
): TheoremRefused {
  return { status, theorem, reasons, diagnostics, engineVersion: ENGINE_VERSION };
}

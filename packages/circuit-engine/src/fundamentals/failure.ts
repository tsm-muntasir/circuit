import { createDiagnostic } from '../diagnostics/diagnostics.ts';
import { ENGINE_VERSION } from '../version.ts';
import type { FundamentalFailed, FundamentalTopic } from './types.ts';

export function failedFundamental(topic: FundamentalTopic, reasons: string[]): FundamentalFailed {
  return {
    status: 'failed',
    topic,
    reasons,
    diagnostics: reasons.map((reason) => createDiagnostic('E_INVALID_VALUE', reason)),
    engineVersion: ENGINE_VERSION,
  };
}

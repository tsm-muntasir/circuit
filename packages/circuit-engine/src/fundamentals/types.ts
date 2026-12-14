import type { Diagnostic } from '../diagnostics/diagnostics.ts';
import type { Quantity, Step } from '../trace/types.ts';
import type { VerificationReport } from '../verify/report.ts';

export type FundamentalTopic =
  'ohm' | 'kcl' | 'kvl' | 'voltage-divider' | 'current-divider' | 'power' | 'energy';

export interface FundamentalSolved {
  status: 'ok';
  topic: FundamentalTopic;
  answer: Record<string, Quantity>;
  steps: Step[];
  verification: VerificationReport;
  engineVersion: string;
}

export interface FundamentalFailed {
  status: 'failed';
  topic: FundamentalTopic;
  reasons: string[];
  diagnostics: Diagnostic[];
  engineVersion: string;
}

export type FundamentalResult = FundamentalSolved | FundamentalFailed;

import type { Circuit } from '../compile/circuit.ts';
import type { Diagnostic } from '../diagnostics/diagnostics.ts';
import type { Quantity, Step } from '../trace/types.ts';
import type { VerificationReport } from '../verify/report.ts';

export type TheoremId =
  | 'thevenin'
  | 'norton'
  | 'superposition'
  | 'max-power'
  | 'source-transformation'
  | 'millman'
  | 'reciprocity'
  | 'compensation'
  | 'substitution';

/** Every theorem result carries the parts listed in the PRD (FR-A8). */
export interface TheoremSolved {
  status: 'ok';
  theorem: TheoremId;
  /** Plain-language statement of the theorem and the formulas it uses. */
  theory: { summary: string; formulasLatex: string[] };
  /** How the theorem applies to this circuit. */
  interpretation: string;
  steps: Step[];
  /** The numerical answers, by name. */
  answer: Record<string, Quantity>;
  /** The equivalent circuit, ready to draw or solve. */
  equivalent?: Circuit;
  /** Points for a graph, when the theorem has one (for example power against load resistance). */
  plot?: { title: string; xLabel: string; yLabel: string; points: { x: number; y: number }[] };
  verification: VerificationReport;
  diagnostics: Diagnostic[];
  engineVersion: string;
}

export interface TheoremRefused {
  /** `not_applicable`: the theorem does not hold for this circuit. `failed`: it applies but the numbers could not be found. */
  status: 'not_applicable' | 'failed';
  theorem: TheoremId;
  reasons: string[];
  diagnostics: Diagnostic[];
  engineVersion: string;
}

export type TheoremResult = TheoremSolved | TheoremRefused;

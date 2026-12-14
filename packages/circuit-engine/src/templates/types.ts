import type { ACSolved } from '../analysis/acTypes.ts';
import type { DCSolved } from '../analysis/types.ts';
import type { Circuit } from '../compile/circuit.ts';
import type { Diagnostic } from '../diagnostics/diagnostics.ts';
import type { Quantity, Step } from '../trace/types.ts';
import type { VerificationReport } from '../verify/report.ts';

/**
 * Circuit templates for the Problem Solver and for practice problems: a known configuration with named
 * values (docs/01-PRD.md section 5.9). A template builds a netlist from its values, lists the quantities that can be
 * asked for, and for each one says which method suits it and why.
 *
 * Every unknown also carries the textbook formula for it, written without the engine. A solution is verified
 * only when the engine's answer, the method's answer and that formula agree.
 */

export type TemplateValues = Readonly<Record<string, number>>;

export interface TemplateParam {
  key: string;
  label: string;
  unit: string;
  defaultValue: number;
  /** `positive` for resistances and the like; `any` for a source that may have either polarity. */
  rule: 'positive' | 'any';
}

/** What a template's method returns when it runs. */
export interface PlanRun {
  steps: Step[];
  /** The method's own verification, when it has one. */
  verification: VerificationReport | undefined;
  /** The value the method found for the unknown, when it finds it directly. It is compared with the engine's value. */
  found: number | undefined;
  /** Why the method could not run, if it could not. */
  failed?: string[];
}

export interface ProblemPlan {
  /** Name of the method, for example "Voltage divider". */
  label: string;
  /** Why this method suits this unknown. */
  reason: string;
  run: () => PlanRun;
}

/** What a template has solved when it measures an unknown. */
export interface Measurement {
  circuit: Circuit;
  dc?: DCSolved;
  ac?: ACSolved;
}

export interface TemplateUnknown {
  id: string;
  label: string;
  unit: string;
  /** The textbook formula, evaluated without the engine. */
  expected: (values: TemplateValues) => number;
  /** The value from the solved circuit. */
  measured: (measurement: Measurement, values: TemplateValues) => number;
  plan: (circuit: Circuit, values: TemplateValues) => ProblemPlan;
}

export interface CircuitTemplate {
  id: string;
  name: string;
  summary: string;
  domain: 'dc' | 'ac';
  /** A drawing in monospace text. */
  diagram: string;
  params: readonly TemplateParam[];
  unknowns: readonly TemplateUnknown[];
  build: (values: TemplateValues) => Circuit;
}

export interface ProblemRequest {
  template: string;
  values: Record<string, number>;
  unknown: string;
}

export interface KnownValue {
  key: string;
  label: string;
  quantity: Quantity;
}

export interface ProblemSolved {
  status: 'ok';
  template: { id: string; name: string };
  knowns: KnownValue[];
  unknown: { id: string; label: string; unit: string };
  answer: Quantity;
  method: { label: string; reason: string };
  steps: Step[];
  verification: VerificationReport;
  circuit: Circuit;
  engineVersion: string;
}

/** The request itself is wrong: a missing or impossible value. Nothing was solved. */
export interface ProblemInvalid {
  status: 'invalid';
  errors: { field?: string; message: string }[];
  engineVersion: string;
}

/** The request is fine but the circuit could not be solved with these values. */
export interface ProblemFailed {
  status: 'failed';
  diagnostics: Diagnostic[];
  reasons: string[];
  engineVersion: string;
}

export type ProblemResult = ProblemSolved | ProblemInvalid | ProblemFailed;

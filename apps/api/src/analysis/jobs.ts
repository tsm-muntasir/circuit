/**
 * The engine work behind each analysis endpoint, as plain data in and plain data out, so it can run in a worker
 * thread (see pool.ts) as well as in-process.
 *
 * This file imports only the circuit engine. It is loaded directly by worker threads, so it must not import
 * the rest of the API, and any relative import it gains needs an explicit `.ts` extension.
 *
 * Requests are validated before they get here (a bad option is a 422 on the main thread). What happens here
 * cannot fail the request: a circuit that cannot be solved is an answer with diagnostics.
 */
import {
  ENGINE_VERSION,
  compile,
  createDiagnostic,
  solveAC,
  solveACSweep,
  solveOperatingPoint,
  solveFundamental,
  solveMethod,
  solveProblem,
  solveTheorem,
  solveTransient,
} from '@eee/circuit-engine';
import type {
  ACResult,
  ACSweepResult,
  Circuit,
  DCResult,
  Diagnostic,
  FundamentalResult,
  MethodResult,
  ProblemResult,
  SchematicDocument,
  TheoremResult,
  TransientResult,
} from '@eee/circuit-engine';

/** What an analysis returns when the circuit could not even be handed to a solver. */
export interface RejectedRequest {
  status: 'failed';
  diagnostics: Diagnostic[];
  engineVersion: string;
}

export interface ValidationSummary {
  /** True when the document compiled to a circuit without errors. */
  compiled: boolean;
  diagnostics: Diagnostic[];
  nodes: number;
  elements: number;
}

export interface JobLimits {
  maxNodes: number;
}

export type AnalysisJob =
  | { kind: 'validate'; document: SchematicDocument }
  | { kind: 'dc'; document: SchematicDocument }
  | { kind: 'ac'; document: SchematicDocument; options: Parameters<typeof solveAC>[1] }
  | { kind: 'acSweep'; document: SchematicDocument; options: Parameters<typeof solveACSweep>[1] }
  | {
      kind: 'transient';
      document: SchematicDocument;
      options: Parameters<typeof solveTransient>[1];
    }
  | { kind: 'theorem'; document: SchematicDocument; request: Parameters<typeof solveTheorem>[1] }
  | { kind: 'method'; document: SchematicDocument; request: Parameters<typeof solveMethod>[1] }
  | {
      kind: 'fundamental';
      document?: SchematicDocument;
      request: Parameters<typeof solveFundamental>[0];
    }
  | { kind: 'solve'; request: Parameters<typeof solveProblem>[0] };

export interface JobResults {
  validate: ValidationSummary;
  dc: DCResult | RejectedRequest;
  ac: ACResult | RejectedRequest;
  acSweep: ACSweepResult | RejectedRequest;
  transient: TransientResult | RejectedRequest;
  theorem: TheoremResult | RejectedRequest;
  method: MethodResult | RejectedRequest;
  fundamental: FundamentalResult | RejectedRequest;
  solve: ProblemResult;
}

export type JobOf<K extends AnalysisJob['kind']> = Extract<AnalysisJob, { kind: K }>;

export function rejected(diagnostics: Diagnostic[]): RejectedRequest {
  return { status: 'failed', diagnostics, engineVersion: ENGINE_VERSION };
}

/** Compile and check size. Returns a circuit, or the answer to send back instead. */
function prepare(
  document: SchematicDocument,
  limits: JobLimits,
): { circuit: Circuit } | { rejection: RejectedRequest } {
  const result = compile(document);
  if (result.circuit === undefined) return { rejection: rejected(result.diagnostics) };
  if (result.circuit.nodes.length > limits.maxNodes) {
    return {
      rejection: rejected([
        createDiagnostic(
          'E_LIMIT_EXCEEDED',
          `The circuit has ${result.circuit.nodes.length} nodes. This server solves at most ${limits.maxNodes}.`,
          { suggestion: 'Simplify the circuit, or run the analysis in the browser.' },
        ),
      ]),
    };
  }
  return { circuit: result.circuit };
}

function withCircuit<T>(
  document: SchematicDocument,
  limits: JobLimits,
  solve: (circuit: Circuit) => T,
): T | RejectedRequest {
  const prepared = prepare(document, limits);
  return 'rejection' in prepared ? prepared.rejection : solve(prepared.circuit);
}

export function runJob<K extends AnalysisJob['kind']>(
  job: JobOf<K>,
  limits: JobLimits,
): JobResults[K];
export function runJob(job: AnalysisJob, limits: JobLimits): JobResults[AnalysisJob['kind']] {
  switch (job.kind) {
    case 'validate': {
      const result = compile(job.document, { reportCrossings: true });
      return {
        compiled: result.circuit !== undefined,
        diagnostics: result.diagnostics,
        nodes: result.circuit?.nodes.length ?? 0,
        elements: result.circuit?.elements.length ?? 0,
      };
    }
    case 'dc':
      return withCircuit(job.document, limits, (c) => solveOperatingPoint(c));
    case 'ac':
      return withCircuit(job.document, limits, (c) => solveAC(c, job.options));
    case 'acSweep':
      return withCircuit(job.document, limits, (c) => solveACSweep(c, job.options));
    case 'transient':
      return withCircuit(job.document, limits, (c) => solveTransient(c, job.options));
    case 'theorem':
      return withCircuit(job.document, limits, (c) => solveTheorem(c, job.request));
    case 'method':
      return withCircuit(job.document, limits, (c) => solveMethod(c, job.request));
    case 'fundamental': {
      const { document, request } = job;
      if (document === undefined) return solveFundamental(request);
      return withCircuit(document, limits, (c) => solveFundamental(request, c));
    }
    case 'solve':
      return solveProblem(job.request);
  }
}

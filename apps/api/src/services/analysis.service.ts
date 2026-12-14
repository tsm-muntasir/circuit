import {
  ENGINE_VERSION,
  compile,
  createDiagnostic,
  solveAC,
  solveACSweep,
  solveDC,
  solveFundamental,
  solveMethod,
  solveTheorem,
  solveProblem,
  solveTransient,
  stepCount,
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
import {
  acOptionsSchema,
  acSweepOptionsSchema,
  fundamentalRequestSchema,
  methodRequestSchema,
  problemRequestSchema,
  theoremRequestSchema,
  transientOptionsSchema,
} from '@eee/schemas';
import type { ZodType } from 'zod';
import { AppError } from '../utils/errors';
import { fieldErrorsFromZod } from '../utils/zod';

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

function rejected(diagnostics: Diagnostic[]): RejectedRequest {
  return { status: 'failed', diagnostics, engineVersion: ENGINE_VERSION };
}

/**
 * Runs the circuit engine for the API. The server never trusts a client's idea of a circuit: it
 * receives the drawing, compiles it itself, and solves the result. Problems with the circuit
 * (no ground, a loop of voltage sources) are answers, not HTTP errors, so they come back as a
 * normal response with diagnostics for the editor to show.
 */
export class AnalysisService {
  private readonly maxNodes: number;
  private readonly maxTransientSteps: number;

  constructor(limits: { maxNodes: number; maxTransientSteps: number }) {
    this.maxNodes = limits.maxNodes;
    this.maxTransientSteps = limits.maxTransientSteps;
  }

  validate(document: SchematicDocument): ValidationSummary {
    const result = compile(document, { reportCrossings: true });
    return {
      compiled: result.circuit !== undefined,
      diagnostics: result.diagnostics,
      nodes: result.circuit?.nodes.length ?? 0,
      elements: result.circuit?.elements.length ?? 0,
    };
  }

  /** Compile and check size. Returns a circuit, or the answer to send back instead. */
  private prepare(
    document: SchematicDocument,
  ): { circuit: Circuit } | { rejection: RejectedRequest } {
    const result = compile(document);
    if (result.circuit === undefined) return { rejection: rejected(result.diagnostics) };
    if (result.circuit.nodes.length > this.maxNodes) {
      return {
        rejection: rejected([
          createDiagnostic(
            'E_LIMIT_EXCEEDED',
            `The circuit has ${result.circuit.nodes.length} nodes. This server solves at most ${this.maxNodes}.`,
            {
              suggestion: 'Simplify the circuit, or run the analysis in the browser.',
            },
          ),
        ]),
      };
    }
    return { circuit: result.circuit };
  }

  dc(document: SchematicDocument): DCResult | RejectedRequest {
    const prepared = this.prepare(document);
    return 'rejection' in prepared ? prepared.rejection : solveDC(prepared.circuit);
  }

  ac(document: SchematicDocument, options: Record<string, unknown>): ACResult | RejectedRequest {
    const parsed = this.parseRequest(acOptionsSchema, options);
    const prepared = this.prepare(document);
    return 'rejection' in prepared ? prepared.rejection : solveAC(prepared.circuit, parsed);
  }

  acSweep(
    document: SchematicDocument,
    options: Record<string, unknown>,
  ): ACSweepResult | RejectedRequest {
    const parsed = this.parseRequest(acSweepOptionsSchema, options);
    const prepared = this.prepare(document);
    return 'rejection' in prepared ? prepared.rejection : solveACSweep(prepared.circuit, parsed);
  }

  transient(
    document: SchematicDocument,
    options: Record<string, unknown>,
  ): TransientResult | RejectedRequest {
    const parsed = this.parseRequest(transientOptionsSchema, options);
    const steps = stepCount(parsed.stopTime, parsed.timeStep);
    if (steps > this.maxTransientSteps) {
      return rejected([
        createDiagnostic(
          'E_LIMIT_EXCEEDED',
          `This needs ${steps} time steps. This server runs at most ${this.maxTransientSteps}.`,
          {
            suggestion: `Use a time step of at least ${parsed.stopTime / this.maxTransientSteps} s, a shorter stop time, or run the analysis in the browser.`,
          },
        ),
      ]);
    }
    const prepared = this.prepare(document);
    return 'rejection' in prepared ? prepared.rejection : solveTransient(prepared.circuit, parsed);
  }

  /**
   * The Problem Solver. The template builds the circuit, so no document is involved. A missing or impossible
   * value is the caller's mistake and is a 422 that names the field; a circuit that cannot be solved is an answer.
   */
  solve(body: unknown): ProblemResult {
    const request = problemRequestSchema.safeParse(body);
    if (!request.success) {
      throw AppError.validation(fieldErrorsFromZod(request.error));
    }
    const result = solveProblem(request.data);
    if (result.status === 'invalid') {
      throw AppError.validation(
        result.errors.map((e) => ({
          path:
            e.field === undefined
              ? 'body'
              : e.field === 'template' || e.field === 'unknown'
                ? e.field
                : `values.${e.field}`,
          message: e.message,
        })),
      );
    }
    return result;
  }

  theorem(
    document: SchematicDocument,
    theorem: string,
    options: Record<string, unknown>,
  ): TheoremResult | RejectedRequest {
    const request = this.parseRequest(theoremRequestSchema, { theorem, ...options });
    const prepared = this.prepare(document);
    return 'rejection' in prepared ? prepared.rejection : solveTheorem(prepared.circuit, request);
  }

  method(
    document: SchematicDocument,
    method: string,
    options: Record<string, unknown>,
  ): MethodResult | RejectedRequest {
    const request = this.parseRequest(methodRequestSchema, { method, ...options });
    const prepared = this.prepare(document);
    return 'rejection' in prepared ? prepared.rejection : solveMethod(prepared.circuit, request);
  }

  fundamental(
    topic: string,
    options: Record<string, unknown>,
    document?: SchematicDocument,
  ): FundamentalResult | RejectedRequest {
    const request = this.parseRequest(fundamentalRequestSchema, { topic, ...options });
    if (document === undefined) return solveFundamental(request);
    const prepared = this.prepare(document);
    return 'rejection' in prepared
      ? prepared.rejection
      : solveFundamental(request, prepared.circuit);
  }

  /** Validate the analysis options. A bad option is the caller's mistake, so it is a 422. */
  private parseRequest<T>(schema: ZodType<T>, input: unknown): T {
    const result = schema.safeParse(input);
    if (!result.success) {
      throw AppError.validation(
        fieldErrorsFromZod(result.error).map((e) => ({
          path: e.path === '' ? 'options' : `options.${e.path}`,
          message: e.message,
        })),
      );
    }
    return result.data;
  }
}

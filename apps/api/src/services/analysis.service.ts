import { createDiagnostic, stepCount } from '@eee/circuit-engine';
import type {
  ACResult,
  ACSweepResult,
  DCResult,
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
import {
  type AnalysisJob,
  type JobOf,
  type JobResults,
  type RejectedRequest,
  type ValidationSummary,
  rejected,
} from '../analysis/jobs';
import { AnalysisBusyError, AnalysisTimeoutError, type AnalysisRunner } from '../analysis/pool';
import { AppError } from '../utils/errors';
import { fieldErrorsFromZod } from '../utils/zod';

export type { RejectedRequest, ValidationSummary } from '../analysis/jobs';

/**
 * Runs the circuit engine for the API. The server never trusts a client's idea of a circuit: it
 * receives the drawing, compiles it itself, and solves the result. Problems with the circuit
 * (no ground, a loop of voltage sources) are answers, not HTTP errors, so they come back as a
 * normal response with diagnostics for the editor to show.
 *
 * Options are checked here, on the request thread, so a bad one is a 422 at once. The engine work goes to the
 * runner (a worker pool in production), which stops a job that runs too long: that is an answer too, with an
 * E_TIMEOUT diagnostic.
 */
export class AnalysisService {
  private readonly maxTransientSteps: number;
  private readonly runner: AnalysisRunner;

  constructor(limits: { maxTransientSteps: number }, runner: AnalysisRunner) {
    this.maxTransientSteps = limits.maxTransientSteps;
    this.runner = runner;
  }

  /** Run a job. A timeout becomes an answer; a full queue is a 503, since trying again later can work. */
  private async execute<K extends Exclude<AnalysisJob['kind'], 'solve' | 'validate'>>(
    job: JobOf<K>,
  ): Promise<JobResults[K] | RejectedRequest> {
    try {
      return await this.runner.run<K>(job);
    } catch (error) {
      if (error instanceof AnalysisTimeoutError) {
        return rejected([
          createDiagnostic(
            'E_TIMEOUT',
            `The analysis did not finish within ${error.timeoutMs / 1000} s and was stopped.`,
            {
              suggestion:
                'Simplify the circuit, use fewer points or a larger time step, or run the analysis in the browser.',
            },
          ),
        ]);
      }
      throw this.unavailable(error);
    }
  }

  /** For jobs whose answer has no room for diagnostics: a timeout is a 503 as well. */
  private async executeOrFail<K extends 'solve' | 'validate'>(
    job: JobOf<K>,
  ): Promise<JobResults[K]> {
    try {
      return await this.runner.run<K>(job);
    } catch (error) {
      if (error instanceof AnalysisTimeoutError) {
        throw AppError.serviceUnavailable('ANALYSIS_TIMEOUT', error.message, error);
      }
      throw this.unavailable(error);
    }
  }

  private unavailable(error: unknown): unknown {
    return error instanceof AnalysisBusyError
      ? AppError.serviceUnavailable(
          'ANALYSIS_BUSY',
          'The server is busy. Try again in a moment.',
          error,
        )
      : error;
  }

  validate(document: SchematicDocument): Promise<ValidationSummary> {
    return this.executeOrFail<'validate'>({ kind: 'validate', document });
  }

  dc(document: SchematicDocument): Promise<DCResult | RejectedRequest> {
    return this.execute<'dc'>({ kind: 'dc', document });
  }

  ac(
    document: SchematicDocument,
    options: Record<string, unknown>,
  ): Promise<ACResult | RejectedRequest> {
    return this.execute<'ac'>({
      kind: 'ac',
      document,
      options: this.parseRequest(acOptionsSchema, options),
    });
  }

  acSweep(
    document: SchematicDocument,
    options: Record<string, unknown>,
  ): Promise<ACSweepResult | RejectedRequest> {
    return this.execute<'acSweep'>({
      kind: 'acSweep',
      document,
      options: this.parseRequest(acSweepOptionsSchema, options),
    });
  }

  async transient(
    document: SchematicDocument,
    options: Record<string, unknown>,
  ): Promise<TransientResult | RejectedRequest> {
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
    return this.execute<'transient'>({ kind: 'transient', document, options: parsed });
  }

  /**
   * The Problem Solver. The template builds the circuit, so no document is involved. A missing or impossible
   * value is the caller's mistake and is a 422 that names the field; a circuit that cannot be solved is an answer.
   */
  async solve(body: unknown): Promise<ProblemResult> {
    const request = problemRequestSchema.safeParse(body);
    if (!request.success) {
      throw AppError.validation(fieldErrorsFromZod(request.error));
    }
    const result = await this.executeOrFail<'solve'>({ kind: 'solve', request: request.data });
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
  ): Promise<TheoremResult | RejectedRequest> {
    const request = this.parseRequest(theoremRequestSchema, { theorem, ...options });
    return this.execute<'theorem'>({ kind: 'theorem', document, request });
  }

  method(
    document: SchematicDocument,
    method: string,
    options: Record<string, unknown>,
  ): Promise<MethodResult | RejectedRequest> {
    const request = this.parseRequest(methodRequestSchema, { method, ...options });
    return this.execute<'method'>({ kind: 'method', document, request });
  }

  fundamental(
    topic: string,
    options: Record<string, unknown>,
    document?: SchematicDocument,
  ): Promise<FundamentalResult | RejectedRequest> {
    const request = this.parseRequest(fundamentalRequestSchema, { topic, ...options });
    return this.execute<'fundamental'>({
      kind: 'fundamental',
      request,
      ...(document !== undefined && { document }),
    });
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

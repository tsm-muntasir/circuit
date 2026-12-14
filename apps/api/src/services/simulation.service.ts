import type { SchematicDocument } from '@eee/circuit-engine';
import type { CreateRunRequest, RunComparison } from '@eee/schemas';
import type { RunKind, RunRecord, RunSummaryRecord, UserRecord } from '../domain/records';
import type { Store } from '../repositories/store';
import { AppError } from '../utils/errors';
import type { AnalysisService } from './analysis.service';
import { compareResults } from './compare';
import type { ProjectService } from './project.service';

export interface SimulationLimits {
  /** Saved runs one project can hold. */
  maxRunsPerProject: number;
  /** The most JSON a stored result may take, so one run cannot fill the database. */
  maxResultBytes: number;
}

/** What the analysis service returns: a result with a status, and sometimes a verification and diagnostics. */
interface Outcome {
  status: string;
  engineVersion: string;
  diagnostics?: unknown;
  verification?: { verified: boolean };
}

const NOT_FOUND = (): AppError => AppError.notFound('There is no such saved run.');

/**
 * Saved runs (NFR-17, docs/05 section 3.5). A run is solved by the server from the project's own copy of the
 * circuit, never from a result the browser sends, so a saved result is always one this engine produced. The circuit
 * is kept as a version and the run points at it, which is what makes the run repeatable: `compare` solves the same
 * request on the same circuit again with the engine as it is now, and says how the answers differ.
 */
export class SimulationService {
  private readonly store: Store;
  private readonly projects: ProjectService;
  private readonly analysis: AnalysisService;
  private readonly limits: SimulationLimits;

  constructor(
    store: Store,
    projects: ProjectService,
    analysis: AnalysisService,
    limits: SimulationLimits,
  ) {
    this.store = store;
    this.projects = projects;
    this.analysis = analysis;
    this.limits = limits;
  }

  /** Solve and keep. A circuit that cannot be solved is kept as a failed run, with the engine's diagnostics. */
  async create(user: UserRecord, projectId: string, request: CreateRunRequest): Promise<RunRecord> {
    const project = await this.projects.get(user, projectId);
    if ((await this.store.runs.count(user.id, projectId)) + 1 > this.limits.maxRunsPerProject) {
      throw AppError.conflict(
        'RUN_LIMIT',
        `A project can keep at most ${this.limits.maxRunsPerProject} saved runs. Delete some first.`,
      );
    }
    const version =
      request.versionId === undefined
        ? await this.projects.snapshotForRun(user, project)
        : await this.projects.getVersion(user, projectId, request.versionId);

    const started = performance.now();
    const outcome = await this.solve(request.kind, request.name, version.document, request.options);
    const durationMs = Math.round(performance.now() - started);

    const size = JSON.stringify(outcome).length;
    if (size > this.limits.maxResultBytes) {
      throw AppError.conflict(
        'RESULT_TOO_LARGE',
        'This result is too large to keep. Use a larger time step, fewer frequency points or a shorter run.',
      );
    }
    const record = await this.store.runs.create(user.id, {
      projectId,
      versionId: version.id,
      userId: user.id,
      kind: request.kind,
      status: outcome.status === 'failed' ? 'failed' : 'completed',
      config: {
        ...(request.name !== undefined && { name: request.name }),
        options: request.options,
      },
      result: outcome,
      diagnostics: outcome.diagnostics ?? [],
      engineVersion: outcome.engineVersion,
      verified: outcome.verification?.verified ?? null,
      durationMs,
    });
    return record ?? this.throwNotFound();
  }

  list(user: UserRecord, projectId: string): Promise<RunSummaryRecord[]> {
    return this.projects.get(user, projectId).then(() => this.store.runs.list(user.id, projectId));
  }

  async get(user: UserRecord, id: string): Promise<RunRecord> {
    return (await this.store.runs.get(user.id, id)) ?? this.throwNotFound();
  }

  async remove(user: UserRecord, id: string): Promise<void> {
    if (!(await this.store.runs.delete(user.id, id))) this.throwNotFound();
  }

  /** Solve a saved run's request again, on the circuit it used, with the engine as it is now. Nothing is stored. */
  async compare(user: UserRecord, id: string): Promise<RunComparison> {
    const run = await this.get(user, id);
    const version =
      run.versionId === null
        ? null
        : await this.store.versions.get(user.id, run.projectId, run.versionId);
    if (version === null) {
      throw AppError.conflict(
        'VERSION_GONE',
        'The saved version of the circuit this run used no longer exists, so it cannot be solved again.',
      );
    }
    const name = typeof run.config['name'] === 'string' ? run.config['name'] : undefined;
    const options = (run.config['options'] ?? {}) as Record<string, unknown>;
    const now = await this.solve(run.kind, name, version.document, options);
    const comparison = compareResults(run.result, now);
    return {
      runId: run.id,
      engineVersionThen: run.engineVersion,
      engineVersionNow: now.engineVersion,
      sameEngineVersion: run.engineVersion === now.engineVersion,
      identical: comparison.identical,
      maxRelativeDifference: comparison.maxRelativeDifference,
      verifiedThen: run.verified,
      verifiedNow: now.verification?.verified ?? null,
      mismatches: comparison.mismatches,
    };
  }

  private async solve(
    kind: RunKind,
    name: string | undefined,
    document: SchematicDocument,
    options: Record<string, unknown>,
  ): Promise<Outcome> {
    const needName = (): string => {
      if (name === undefined)
        throw AppError.validation([{ path: 'name', message: `Name the ${kind} to solve.` }]);
      return name;
    };
    switch (kind) {
      case 'dc':
        return (await this.analysis.dc(document)) as Outcome;
      case 'ac':
        return (await this.analysis.ac(document, options)) as Outcome;
      case 'ac-sweep':
        return (await this.analysis.acSweep(document, options)) as Outcome;
      case 'transient':
        return (await this.analysis.transient(document, options)) as Outcome;
      case 'theorem':
        return (await this.analysis.theorem(document, needName(), options)) as Outcome;
      case 'method':
        return (await this.analysis.method(document, needName(), options)) as Outcome;
    }
  }

  private throwNotFound(): never {
    throw NOT_FOUND();
  }
}

import { createBench } from '@eee/lab-core';
import type { BenchDocument } from '@eee/lab-core';
import { MAX_DOCUMENT_BYTES } from '@eee/schemas';
import type {
  CreateLabSessionRequest,
  ListLabSessionsQuery,
  UpdateLabSessionRequest,
} from '@eee/schemas';
import { randomUUID } from 'node:crypto';
import type { LabSessionRecord, LabSessionSummaryRecord, UserRecord } from '../domain/records';
import type { Store } from '../repositories/store';
import { AppError } from '../utils/errors';
import { parseRevision } from './project.service';

const NOT_FOUND = (): AppError => AppError.notFound('There is no such lab session.');

/** The default name of a bench that has not been given one. */
export const DEFAULT_BENCH_NAME = 'Untitled bench';

/**
 * Saved Virtual Lab benches (docs/virtual-lab/05 section 4). The document is stored and returned whole. Autosave
 * follows the project rule: the client sends the revision it last saw in `If-Match`, and a stale save is refused
 * with the current revision rather than overwriting newer work.
 */
export class LabSessionService {
  private readonly store: Store;
  private readonly maxSessions: number;
  private readonly now: () => Date;

  constructor(
    store: Store,
    limits: { maxSessionsPerUser: number },
    now: () => Date = () => new Date(),
  ) {
    this.store = store;
    this.maxSessions = limits.maxSessionsPerUser;
    this.now = now;
  }

  async list(
    user: UserRecord,
    query: ListLabSessionsQuery,
  ): Promise<{ data: LabSessionSummaryRecord[]; total: number; page: number; pageSize: number }> {
    const { data, total } = await this.store.labSessions.list(user.id, query);
    return { data, total, page: query.page, pageSize: query.pageSize };
  }

  async create(user: UserRecord, request: CreateLabSessionRequest): Promise<LabSessionRecord> {
    if ((await this.store.labSessions.count(user.id)) + 1 > this.maxSessions) {
      throw AppError.conflict(
        'LAB_SESSION_LIMIT',
        `You can keep at most ${this.maxSessions} lab sessions. Delete some to make room.`,
      );
    }
    const name = request.name ?? request.document?.meta.name ?? DEFAULT_BENCH_NAME;
    const document: BenchDocument = {
      ...(request.document ?? createBench(randomUUID(), name, this.now().toISOString())),
    };
    this.requireSize(document);
    return this.store.labSessions.create({
      userId: user.id,
      name,
      experimentSlug: request.experimentSlug ?? null,
      mode: request.mode ?? 'learning',
      document: { ...document, meta: { ...document.meta, name } },
      schemaVersion: document.schemaVersion,
      partCount: document.parts.length,
    });
  }

  async get(user: UserRecord, id: string): Promise<LabSessionRecord> {
    return (await this.store.labSessions.get(user.id, id)) ?? this.throwNotFound();
  }

  async saveDocument(
    user: UserRecord,
    id: string,
    ifMatch: string | undefined,
    document: BenchDocument,
  ): Promise<LabSessionRecord> {
    const revision = parseRevision(ifMatch);
    if (revision === undefined) {
      throw AppError.preconditionRequired(
        'Send the revision you are saving over in an If-Match header, for example If-Match: "3".',
      );
    }
    if (revision === 'invalid') {
      throw AppError.badRequest(
        'BAD_IF_MATCH',
        'If-Match must be a revision number, for example "3".',
      );
    }
    this.requireSize(document);
    const existing = await this.get(user, id);
    if (existing.status === 'submitted') {
      throw AppError.conflict('LAB_SESSION_SUBMITTED', 'A submitted session cannot be changed.');
    }
    const outcome = await this.store.labSessions.saveDocument(
      user.id,
      id,
      revision,
      document,
      document.schemaVersion,
      document.parts.length,
    );
    if (outcome.kind === 'not_found') throw NOT_FOUND();
    if (outcome.kind === 'conflict') {
      throw AppError.conflict(
        'REVISION_CONFLICT',
        `This session was saved somewhere else since revision ${revision}. It is now at revision ${outcome.currentRevision}.`,
        { currentRevision: outcome.currentRevision },
      );
    }
    return outcome.session;
  }

  async update(
    user: UserRecord,
    id: string,
    patch: UpdateLabSessionRequest,
  ): Promise<LabSessionRecord> {
    const existing = await this.get(user, id);
    if (existing.status === 'submitted' && patch.mode !== undefined) {
      throw AppError.conflict(
        'LAB_SESSION_SUBMITTED',
        'The mode of a submitted session cannot be changed.',
      );
    }
    return (await this.store.labSessions.update(user.id, id, patch)) ?? this.throwNotFound();
  }

  async remove(user: UserRecord, id: string): Promise<void> {
    if (!(await this.store.labSessions.delete(user.id, id))) throw NOT_FOUND();
  }

  private requireSize(document: BenchDocument): void {
    if (JSON.stringify(document).length > MAX_DOCUMENT_BYTES) throw AppError.payloadTooLarge();
  }

  private throwNotFound(): never {
    throw NOT_FOUND();
  }
}

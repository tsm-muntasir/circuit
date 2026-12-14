import type { CreateNoteRequest, ListNotesQuery, UpdateNoteRequest } from '@eee/schemas';
import type { NoteRecord, UserRecord } from '../domain/records';
import type { Store } from '../repositories/store';
import { AppError } from '../utils/errors';

const NOT_FOUND = (): AppError => AppError.notFound('There is no such note.');

/** Personal notes on a lesson or a project (FR-L7). Every call carries the owner, like the rest of the data. */
export class NoteService {
  private readonly store: Store;
  private readonly maxNotes: number;

  constructor(store: Store, limits: { maxNotesPerUser: number }) {
    this.store = store;
    this.maxNotes = limits.maxNotesPerUser;
  }

  list(user: UserRecord, query: ListNotesQuery): Promise<NoteRecord[]> {
    return this.store.notes.list(user.id, query);
  }

  async create(user: UserRecord, request: CreateNoteRequest): Promise<NoteRecord> {
    if ((await this.store.notes.count(user.id)) + 1 > this.maxNotes) {
      throw AppError.conflict('NOTE_LIMIT', `You can keep at most ${this.maxNotes} notes.`);
    }
    const note = await this.store.notes.create({
      userId: user.id,
      projectId: request.projectId ?? null,
      lessonSlug: request.lessonSlug ?? null,
      title: request.title,
      body: request.body,
    });
    if (note === null)
      throw AppError.validation([{ path: 'projectId', message: 'There is no such project.' }]);
    return note;
  }

  async update(user: UserRecord, id: string, patch: UpdateNoteRequest): Promise<NoteRecord> {
    return (await this.store.notes.update(user.id, id, patch)) ?? NOT_FOUND_THROW();
  }

  async remove(user: UserRecord, id: string): Promise<void> {
    if (!(await this.store.notes.delete(user.id, id))) throw NOT_FOUND();
  }
}

function NOT_FOUND_THROW(): never {
  throw NOT_FOUND();
}

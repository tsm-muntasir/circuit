import type { FolderRecord, UserRecord } from '../domain/records';
import type { Store } from '../repositories/store';
import { AppError } from '../utils/errors';

export interface FolderLimits {
  maxFolders: number;
  maxDepth: number;
}

const NOT_FOUND = (): AppError => AppError.notFound('There is no such folder.');

/** Children of each folder id (null for the top level). */
function childrenOf(folders: readonly FolderRecord[]): Map<string | null, FolderRecord[]> {
  const map = new Map<string | null, FolderRecord[]>();
  for (const folder of folders)
    map.set(folder.parentId, [...(map.get(folder.parentId) ?? []), folder]);
  return map;
}

/** A folder and everything below it. */
export function subtreeIds(folders: readonly FolderRecord[], rootId: string): string[] {
  const children = childrenOf(folders);
  const out: string[] = [];
  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    out.push(id);
    for (const child of children.get(id) ?? []) stack.push(child.id);
  }
  return out;
}

/** 1 for a top-level folder. */
function depthOf(folders: readonly FolderRecord[], id: string | null): number {
  const byId = new Map(folders.map((f) => [f.id, f]));
  let depth = 0;
  for (let current = id; current !== null; current = byId.get(current)?.parentId ?? null) {
    depth += 1;
    if (depth > folders.length + 1) break;
  }
  return depth;
}

/** Levels below a folder, counting the folder itself: 1 for a folder with no children. */
function heightOf(folders: readonly FolderRecord[], id: string): number {
  const children = childrenOf(folders);
  const walk = (current: string): number =>
    1 + Math.max(0, ...(children.get(current) ?? []).map((c) => walk(c.id)));
  return walk(id);
}

/** Folders for projects (docs/05 section 3.3). A folder cannot be moved inside itself. */
export class FolderService {
  private readonly store: Store;
  private readonly limits: FolderLimits;
  private readonly now: () => Date;

  constructor(store: Store, limits: FolderLimits, now: () => Date = () => new Date()) {
    this.store = store;
    this.limits = limits;
    this.now = now;
  }

  list(user: UserRecord): Promise<FolderRecord[]> {
    return this.store.folders.list(user.id);
  }

  async create(
    user: UserRecord,
    request: { name: string; parentId?: string | null | undefined },
  ): Promise<FolderRecord> {
    const folders = await this.store.folders.list(user.id);
    if (folders.length >= this.limits.maxFolders) {
      throw AppError.conflict(
        'FOLDER_LIMIT',
        `An account can hold at most ${this.limits.maxFolders} folders.`,
      );
    }
    const parentId = request.parentId ?? null;
    if (parentId !== null && !folders.some((f) => f.id === parentId)) {
      throw AppError.validation([{ path: 'parentId', message: 'There is no such folder.' }]);
    }
    if (depthOf(folders, parentId) + 1 > this.limits.maxDepth) {
      throw AppError.conflict(
        'FOLDER_TOO_DEEP',
        `Folders can be nested at most ${this.limits.maxDepth} levels deep.`,
      );
    }
    return this.store.folders.create({ ownerId: user.id, parentId, name: request.name });
  }

  async update(
    user: UserRecord,
    id: string,
    patch: { name?: string | undefined; parentId?: string | null | undefined },
  ): Promise<FolderRecord> {
    const folders = await this.store.folders.list(user.id);
    if (!folders.some((f) => f.id === id)) throw NOT_FOUND();
    if (patch.parentId !== undefined) {
      const parentId = patch.parentId;
      if (parentId !== null) {
        if (!folders.some((f) => f.id === parentId))
          throw AppError.validation([{ path: 'parentId', message: 'There is no such folder.' }]);
        if (subtreeIds(folders, id).includes(parentId)) {
          throw AppError.conflict(
            'FOLDER_CYCLE',
            'A folder cannot be moved into itself or into one of its own folders.',
          );
        }
      }
      if (depthOf(folders, parentId) + heightOf(folders, id) > this.limits.maxDepth) {
        throw AppError.conflict(
          'FOLDER_TOO_DEEP',
          `Folders can be nested at most ${this.limits.maxDepth} levels deep.`,
        );
      }
    }
    const updated = await this.store.folders.update(user.id, id, {
      ...(patch.name !== undefined && { name: patch.name }),
      ...(patch.parentId !== undefined && { parentId: patch.parentId }),
    });
    if (updated === null) throw NOT_FOUND();
    return updated;
  }

  /**
   * Delete a folder and the folders inside it. Their projects go to the top level, or with `cascade` to the trash,
   * from where they can still be restored.
   */
  async remove(user: UserRecord, id: string, cascade: boolean): Promise<void> {
    const folders = await this.store.folders.list(user.id);
    if (!folders.some((f) => f.id === id)) throw NOT_FOUND();
    const ids = subtreeIds(folders, id);
    await this.store.transaction(async (store) => {
      if (cascade) await store.projects.trashInFolders(user.id, ids, this.now());
      await store.projects.moveOutOfFolders(user.id, ids);
      await store.folders.deleteMany(user.id, ids);
    });
  }
}

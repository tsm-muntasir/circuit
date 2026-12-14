import { COMPONENT_TYPES } from '@eee/circuit-engine';
import type { DashboardSummary, Favorites, RecentTool } from '@eee/schemas';
import type { UserRecord } from '../domain/records';
import type { Store } from '../repositories/store';
import { AppError } from '../utils/errors';
import { toProjectSummary, toRunSummary } from './dto';

/** Most favourite tools or components one user can keep. */
const MAX_FAVORITES = 200;
const RECENT_LIMIT = 8;

/** Favourite components and tools, recently used tools, and the dashboard summary (docs/05 sections 3.6 and 3.9). */
export class FavoriteService {
  private readonly store: Store;

  constructor(store: Store) {
    this.store = store;
  }

  async list(user: UserRecord): Promise<Favorites> {
    const [tools, components] = await Promise.all([
      this.store.favorites.listTools(user.id),
      this.store.favorites.listComponents(user.id),
    ]);
    return { tools, components };
  }

  async addTool(user: UserRecord, toolId: string): Promise<void> {
    const current = await this.store.favorites.listTools(user.id);
    if (!current.includes(toolId) && current.length >= MAX_FAVORITES) throw tooMany();
    await this.store.favorites.addTool(user.id, toolId);
  }

  removeTool(user: UserRecord, toolId: string): Promise<void> {
    return this.store.favorites.removeTool(user.id, toolId);
  }

  async addComponent(user: UserRecord, componentType: string): Promise<void> {
    if (!(COMPONENT_TYPES as readonly string[]).includes(componentType)) {
      throw AppError.validation([
        { path: 'componentType', message: 'There is no such component.' },
      ]);
    }
    const current = await this.store.favorites.listComponents(user.id);
    if (!current.includes(componentType) && current.length >= MAX_FAVORITES) throw tooMany();
    await this.store.favorites.addComponent(user.id, componentType);
  }

  removeComponent(user: UserRecord, componentType: string): Promise<void> {
    return this.store.favorites.removeComponent(user.id, componentType);
  }

  recordToolUse(user: UserRecord, toolId: string, at: Date): Promise<void> {
    return this.store.favorites.recordToolUse(user.id, toolId, at);
  }

  async recentTools(user: UserRecord): Promise<RecentTool[]> {
    return (await this.store.favorites.listRecentTools(user.id, RECENT_LIMIT)).map((t) => ({
      toolId: t.toolId,
      useCount: t.useCount,
      lastUsedAt: t.lastUsedAt.toISOString(),
    }));
  }

  /** What the dashboard shows beyond learning progress, which the browser already has. */
  async dashboard(user: UserRecord): Promise<DashboardSummary> {
    const [recent, runs, recentTools, favoriteTools, noteCount, projects] = await Promise.all([
      this.store.projects.list(user.id, { trashed: false, sort: 'updatedAt', skip: 0, take: 5 }),
      this.store.runs.listRecent(user.id, 5),
      this.recentTools(user),
      this.store.favorites.listTools(user.id),
      this.store.notes.count(user.id),
      this.store.projects.countActive(user.id),
    ]);
    const names = new Map<string, string>();
    for (const run of runs) {
      if (names.has(run.projectId)) continue;
      const project = await this.store.projects.get(user.id, run.projectId);
      if (project !== null) names.set(run.projectId, project.name);
    }
    return {
      circuitCount: projects,
      noteCount,
      recentProjects: recent.items.map(toProjectSummary),
      savedSimulations: runs.map((r) => ({
        ...toRunSummary(r),
        projectName: names.get(r.projectId) ?? null,
      })),
      recentTools,
      favoriteTools,
    };
  }
}

function tooMany(): AppError {
  return AppError.conflict(
    'FAVORITE_LIMIT',
    `You can keep at most ${MAX_FAVORITES} favourites of one kind.`,
  );
}

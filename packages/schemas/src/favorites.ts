import { z } from 'zod';
import { runSummarySchema } from './simulations';
import { projectSummarySchema } from './projects';

/** Favourite components and tools, recently used tools, and the dashboard summary (docs/05 sections 3.6 and 3.9). */

/** A tool id such as `calc.ohm` or `theorem.thevenin`. */
export const toolIdSchema = z
  .string()
  .regex(/^[a-z0-9]+([.-][a-z0-9]+)*$/, 'Not a tool id.')
  .max(60);

/** A component type such as `resistor`. The API checks it against the component catalogue. */
export const componentTypeSchema = z
  .string()
  .regex(/^[a-z0-9]+(_[a-z0-9]+)*$/, 'Not a component type.')
  .max(40);

export const toolParamsSchema = z.strictObject({ toolId: toolIdSchema });
export const componentParamsSchema = z.strictObject({ componentType: componentTypeSchema });
export const recordToolUseSchema = z.strictObject({ toolId: toolIdSchema });

export const favoritesSchema = z.object({
  tools: z.array(z.string()),
  components: z.array(z.string()),
});
export type Favorites = z.infer<typeof favoritesSchema>;

export const recentToolSchema = z.object({
  toolId: z.string(),
  useCount: z.number().int(),
  lastUsedAt: z.string(),
});
export type RecentTool = z.infer<typeof recentToolSchema>;

export const dashboardSummarySchema = z.object({
  circuitCount: z.number().int(),
  noteCount: z.number().int(),
  recentProjects: z.array(projectSummarySchema),
  savedSimulations: z.array(runSummarySchema.extend({ projectName: z.string().nullable() })),
  recentTools: z.array(recentToolSchema),
  favoriteTools: z.array(z.string()),
});
export type DashboardSummary = z.infer<typeof dashboardSummarySchema>;

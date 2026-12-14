import { z } from 'zod';
import { schematicDocumentSchema } from './schematic';

/** Projects, folders and versions (docs/05-api-spec.md section 3.3). */

const uuid = z.uuid('Not a valid id.');
const projectName = z
  .string()
  .trim()
  .min(1, 'Enter a name.')
  .max(120, 'A name has at most 120 characters.');
const folderName = z
  .string()
  .trim()
  .min(1, 'Enter a name.')
  .max(80, 'A folder name has at most 80 characters.');
const description = z.string().trim().max(2000).nullable();

/** Query strings carry text. `"true"` and `"false"` become booleans; anything else is an error. */
const booleanQuery = z.enum(['true', 'false']).transform((value) => value === 'true');

export const listProjectsQuerySchema = z.strictObject({
  /** A folder id, or `root` for projects outside any folder. Omitted means every folder. */
  folderId: z.union([uuid, z.literal('root')]).optional(),
  q: z.string().trim().max(120).optional(),
  favorite: booleanQuery.optional(),
  trashed: booleanQuery.optional(),
  sort: z.enum(['updatedAt', 'name']).default('updatedAt'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListProjectsQuery = z.infer<typeof listProjectsQuerySchema>;

export const createProjectSchema = z.strictObject({
  name: projectName,
  description: description.optional(),
  folderId: uuid.nullable().optional(),
  document: schematicDocumentSchema.optional(),
});
export type CreateProjectRequest = z.infer<typeof createProjectSchema>;

export const updateProjectSchema = z
  .strictObject({
    name: projectName.optional(),
    description: description.optional(),
    folderId: uuid.nullable().optional(),
    isFavorite: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Change at least one field.' });
export type UpdateProjectRequest = z.infer<typeof updateProjectSchema>;

export const duplicateProjectSchema = z.strictObject({ name: projectName.optional() });

export const saveDraftSchema = z.strictObject({ document: schematicDocumentSchema });
export type SaveDraftRequest = z.infer<typeof saveDraftSchema>;

export const createVersionSchema = z.strictObject({
  label: z.string().trim().max(120).optional(),
});

export const importProjectSchema = z.strictObject({
  /** The exported file, parsed as JSON. It is validated as a document on the server. */
  file: z.unknown(),
  name: projectName.optional(),
  folderId: uuid.nullable().optional(),
});

export const createFolderSchema = z.strictObject({
  name: folderName,
  parentId: uuid.nullable().optional(),
});

export const updateFolderSchema = z
  .strictObject({
    name: folderName.optional(),
    parentId: uuid.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Change at least one field.' });

export const idParamsSchema = z.strictObject({ id: uuid });
export const versionParamsSchema = z.strictObject({ id: uuid, versionId: uuid });

export const deleteQuerySchema = z.strictObject({
  permanent: booleanQuery.optional(),
  cascade: booleanQuery.optional(),
});

export const projectSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  folderId: z.string().nullable(),
  isFavorite: z.boolean(),
  draftRevision: z.number().int(),
  componentCount: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
});
export type ProjectSummary = z.infer<typeof projectSummarySchema>;

export const projectDetailSchema = projectSummarySchema.extend({
  draft: schematicDocumentSchema,
});
export type ProjectDetail = z.infer<typeof projectDetailSchema>;

export const projectPageSchema = z.object({
  data: z.array(projectSummarySchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
});
export type ProjectPage = z.infer<typeof projectPageSchema>;

export const VERSION_KINDS = ['manual', 'auto', 'restore'] as const;

export const versionSummarySchema = z.object({
  id: z.string(),
  number: z.number().int(),
  label: z.string().nullable(),
  kind: z.enum(VERSION_KINDS),
  createdAt: z.string(),
});
export type VersionSummary = z.infer<typeof versionSummarySchema>;

export const folderSchema = z.object({
  id: z.string(),
  name: z.string(),
  parentId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Folder = z.infer<typeof folderSchema>;

export const draftSavedSchema = z.object({
  draftRevision: z.number().int(),
  savedAt: z.string(),
});
export type DraftSaved = z.infer<typeof draftSavedSchema>;

/** The format marker of an exported project file. */
export const PROJECT_FILE_FORMAT = 'eee-circuit-studio/project';

/** Learning progress and practice attempts (docs/05-api-spec.md section 3.7). */
export const LESSON_STATUSES = ['not_started', 'in_progress', 'completed'] as const;

export const lessonSlugParamsSchema = z.strictObject({
  slug: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Not a lesson id.')
    .max(80),
});

export const updateProgressSchema = z.strictObject({
  status: z.enum(LESSON_STATUSES),
  lastStepIndex: z.number().int().min(0).max(10_000).default(0),
});

export const lessonProgressSchema = z.object({
  lessonSlug: z.string(),
  status: z.enum(LESSON_STATUSES),
  lastStepIndex: z.number().int(),
  completedAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type LessonProgress = z.infer<typeof lessonProgressSchema>;

const topicPart = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .max(64);

export const practiceAttemptSchema = z.strictObject({
  template: topicPart,
  unknown: topicPart,
  // Stored as a 32-bit signed integer.
  seed: z
    .number()
    .int()
    .min(0)
    .max(2 ** 31 - 1),
  answer: z.string().max(100),
});
export type PracticeAttemptRequest = z.infer<typeof practiceAttemptSchema>;

export const practiceTopicScoreSchema = z.object({
  topic: z.string(),
  attempts: z.number().int(),
  correct: z.number().int(),
});
export type PracticeTopicScore = z.infer<typeof practiceTopicScoreSchema>;

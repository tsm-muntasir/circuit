import { z } from 'zod';

/** Personal notes on a lesson or a project (FR-L7, docs/05-api-spec.md section 3.8). */

const uuid = z.uuid('Not a valid id.');
const slug = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Not a lesson id.')
  .max(80);

export const NOTE_TITLE_MAX = 120;
export const NOTE_BODY_MAX = 20_000;

const title = z.string().trim().min(1, 'Enter a title.').max(NOTE_TITLE_MAX);
const body = z.string().max(NOTE_BODY_MAX, `A note has at most ${NOTE_BODY_MAX} characters.`);

export const createNoteSchema = z
  .strictObject({
    title,
    body,
    projectId: uuid.nullable().optional(),
    lessonSlug: slug.nullable().optional(),
  })
  .refine((v) => v.projectId == null || v.lessonSlug == null, {
    message: 'A note belongs to a project or to a lesson, not both.',
    path: ['lessonSlug'],
  });
export type CreateNoteRequest = z.infer<typeof createNoteSchema>;

export const updateNoteSchema = z
  .strictObject({ title: title.optional(), body: body.optional() })
  .refine((v) => Object.keys(v).length > 0, { message: 'Change at least one field.' });
export type UpdateNoteRequest = z.infer<typeof updateNoteSchema>;

export const listNotesQuerySchema = z.strictObject({
  projectId: uuid.optional(),
  lessonSlug: slug.optional(),
});
export type ListNotesQuery = z.infer<typeof listNotesQuerySchema>;

export const noteIdParamsSchema = z.strictObject({ id: uuid });

export const noteSchema = z.object({
  id: z.string(),
  projectId: z.string().nullable(),
  lessonSlug: z.string().nullable(),
  title: z.string(),
  body: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Note = z.infer<typeof noteSchema>;

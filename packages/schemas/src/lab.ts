import {
  BENCH_SCHEMA_VERSION,
  MAX_ANSWERS,
  MAX_ANSWER_LENGTH,
  MAX_BOARDS,
  MAX_CONCLUSION_LENGTH,
  MAX_MISTAKES,
  MAX_INSTRUMENTS,
  MAX_NAME_LENGTH,
  MAX_OBSERVATIONS,
  MAX_PARTS,
  MAX_REF_LENGTH,
  MAX_WIRES,
  TABLE,
  checkParam,
  findBreadboardModel,
  isInstrumentType,
  isPartType,
  lengthsOf,
  objectDef,
  parseHoleId,
  wireKindOf,
} from '@eee/lab-core';
import type { BenchDocument } from '@eee/lab-core';
import { z } from 'zod';

/**
 * The Virtual Lab's documents and requests (docs/virtual-lab/05). The bench document is validated here for shape,
 * size and for the things the server relies on: every part is a type in the catalogue, every value is valid for its
 * property, ids and references are unique. What the bench means electrically is decided later, from the seatings.
 */

export { MAX_WIRES };
export const MAX_DOCUMENT_BYTES = 1_000_000;

const id = z.string().min(1).max(64);
const coordinate = z
  .number()
  .finite()
  .min(TABLE.x - 1)
  .max(TABLE.x + TABLE.w + 1);
const rotation = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]);
const paramValue = z.union([z.number().finite(), z.string().max(200), z.boolean()]);
const params = z.record(z.string().max(64), paramValue);
const reference = z.string().min(1).max(MAX_REF_LENGTH);

const seat = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('hole'), boardId: id, hole: z.string().min(1).max(32) }),
  z.object({ kind: z.literal('jack'), instrumentId: id, jack: z.string().min(1).max(16) }),
  z.object({ kind: z.literal('terminal'), partId: id, terminal: z.string().min(1).max(16) }),
  z.object({ kind: z.literal('free'), x: coordinate, y: coordinate }),
]);

const wire = z.object({
  id,
  kind: z.enum(['mm', 'mf', 'ff', 'banana', 'alligator']),
  colour: z.enum(['red', 'black', 'yellow', 'green', 'blue', 'white']),
  length: z.number().finite().positive().max(2000),
  a: seat,
  b: seat,
  route: z.array(z.object({ x: coordinate, y: coordinate })).max(100),
});

const board = z.object({ id, model: z.string().max(32), x: coordinate, y: coordinate, rotation });
const seating = z.object({
  boardId: id,
  holes: z.record(z.string().max(16), z.string().max(32)),
});
const part = z.object({
  id,
  type: z.string().max(32),
  ref: reference,
  x: coordinate,
  y: coordinate,
  rotation,
  params,
  seating: seating.optional(),
});
const instrument = z.object({
  id,
  type: z.string().max(32),
  ref: reference,
  x: coordinate,
  y: coordinate,
  rotation,
  panel: params,
});

const observation = z.object({
  task: id,
  value: z.number().finite(),
  text: z.string().max(40),
  unit: z.string().max(8),
  instrument: reference,
  expected: z.number().finite().optional(),
});

const experiment = z.object({
  slug: z.string().min(1).max(80),
  records: z.array(observation).max(MAX_OBSERVATIONS),
  answers: z.record(id, z.string().max(MAX_ANSWER_LENGTH)),
  conclusion: z.string().max(MAX_CONCLUSION_LENGTH),
  mistakes: z
    .record(z.string().min(1).max(120), z.number().int().min(1).max(1000))
    .refine((m) => Object.keys(m).length <= MAX_MISTAKES, 'Too many mistakes noted.')
    .optional(),
  submission: z
    .object({
      at: z.string().max(40),
      score: z.number().finite().min(0),
      max: z.number().finite().positive(),
    })
    .refine((s) => s.score <= s.max, 'The score is above the most there is.')
    .optional(),
});

const settings = z.object({
  mode: z.enum(['learning', 'assessment']),
  toleranceMode: z.enum(['nominal', 'sampled']),
  contactResistance: z.number().finite().min(0).max(10),
  damage: z.boolean(),
  instrumentAccuracy: z.boolean(),
});

export const benchDocumentSchema: z.ZodType<BenchDocument> = z
  .object({
    schemaVersion: z.literal(BENCH_SCHEMA_VERSION),
    id: z.string().min(1).max(64),
    meta: z.object({
      name: z.string().trim().min(1).max(MAX_NAME_LENGTH),
      createdAt: z.string().max(40),
      modifiedAt: z.string().max(40),
      experiment: z.string().max(80).optional(),
    }),
    seed: z.number().int().min(0).max(2_147_483_647),
    settings,
    boards: z.array(board).max(MAX_BOARDS),
    parts: z.array(part).max(MAX_PARTS),
    instruments: z.array(instrument).max(MAX_INSTRUMENTS),
    wires: z.array(wire).max(MAX_WIRES),
    experiment: experiment.optional(),
  })
  .superRefine((doc, ctx) => {
    const problem = (path: (string | number)[], message: string): void => {
      ctx.addIssue({ code: 'custom', path, message });
    };

    const ids = new Set<string>();
    for (const [list, name] of [
      [doc.boards, 'boards'],
      [doc.parts, 'parts'],
      [doc.instruments, 'instruments'],
      [doc.wires, 'wires'],
    ] as const) {
      list.forEach((o, i) => {
        if (ids.has(o.id)) problem([name, i, 'id'], 'Every object needs its own id.');
        ids.add(o.id);
      });
    }

    if (doc.experiment !== undefined) {
      const seen = new Set<string>();
      doc.experiment.records.forEach((r, i) => {
        if (seen.has(r.task))
          problem(['experiment', 'records', i, 'task'], 'A task has one reading.');
        seen.add(r.task);
      });
      if (Object.keys(doc.experiment.answers).length > MAX_ANSWERS)
        problem(['experiment', 'answers'], 'Too many answers.');
    }

    doc.boards.forEach((b, i) => {
      if (findBreadboardModel(b.model) === undefined)
        problem(['boards', i, 'model'], 'Unknown breadboard model.');
    });

    const refs = new Set<string>();
    const check = (
      list: readonly {
        type: string;
        ref: string;
        params?: Record<string, unknown>;
        panel?: Record<string, unknown>;
      }[],
      name: 'parts' | 'instruments',
    ): void => {
      list.forEach((o, i) => {
        const def = objectDef(o.type);
        const known = name === 'parts' ? isPartType(o.type) : isInstrumentType(o.type);
        if (def === undefined || !known) {
          problem([name, i, 'type'], 'Unknown type.');
          return;
        }
        if (refs.has(o.ref)) problem([name, i, 'ref'], 'Every reference must be different.');
        refs.add(o.ref);
        for (const [key, value] of Object.entries(o.params ?? o.panel ?? {})) {
          if (checkParam(def, key, value) === undefined) {
            problem(
              [name, i, name === 'parts' ? 'params' : 'panel', key],
              'Not a valid value for this property.',
            );
          }
        }
      });
    };
    check(doc.parts, 'parts');
    check(doc.instruments, 'instruments');

    // Seatings: what is connected is said here, so it must hold together. Every lead of a part is in a hole of a board
    // that exists, the hole exists in that board's model, and no hole holds two things.
    const taken = new Map<string, string>();
    const claim = (boardId: string, hole: string, who: string, path: (string | number)[]): void => {
      const key = `${boardId}|${hole}`;
      if (taken.has(key)) problem(path, 'Two things cannot be in one hole.');
      taken.set(key, who);
    };
    const modelOf = (boardId: string) => {
      const board = doc.boards.find((b) => b.id === boardId);
      return board === undefined ? undefined : findBreadboardModel(board.model);
    };
    doc.parts.forEach((p, i) => {
      if (p.seating === undefined) return;
      const def = objectDef(p.type);
      const model = modelOf(p.seating.boardId);
      if (model === undefined) {
        problem(['parts', i, 'seating', 'boardId'], 'There is no such breadboard.');
        return;
      }
      if (def === undefined || !def.seatable) {
        problem(['parts', i, 'seating'], 'This part cannot be put into a breadboard.');
        return;
      }
      const names = Object.keys(p.seating.holes).sort().join(',');
      if (
        names !==
        def.terminals
          .map((t) => t.name)
          .sort()
          .join(',')
      ) {
        problem(
          ['parts', i, 'seating', 'holes'],
          'A part is in a breadboard with all its leads or none.',
        );
        return;
      }
      for (const [terminal, hole] of Object.entries(p.seating.holes)) {
        if (parseHoleId(model, hole) === undefined) {
          problem(['parts', i, 'seating', 'holes', terminal], 'There is no such hole.');
        } else claim(p.seating.boardId, hole, p.id, ['parts', i, 'seating', 'holes', terminal]);
      }
    });
    doc.wires.forEach((w, i) => {
      if (w.a.kind === 'free' && w.b.kind === 'free')
        problem(['wires', i], 'A wire needs one end in something.');
      if (w.length > Math.max(...lengthsOf(w.kind)))
        problem(['wires', i, 'length'], 'No wire is that long.');
      for (const end of ['a', 'b'] as const) {
        const seat = w[end];
        const path = ['wires', i, end];
        if (seat.kind === 'hole') {
          const model = modelOf(seat.boardId);
          if (model === undefined) problem([...path, 'boardId'], 'There is no such breadboard.');
          else if (parseHoleId(model, seat.hole) === undefined)
            problem([...path, 'hole'], 'There is no such hole.');
          else claim(seat.boardId, seat.hole, w.id, [...path, 'hole']);
        } else if (seat.kind === 'terminal') {
          const owner = doc.parts.find((p) => p.id === seat.partId);
          if (owner === undefined) problem([...path, 'partId'], 'There is no such part.');
          else if (!objectDef(owner.type)?.terminals.some((t) => t.name === seat.terminal))
            problem([...path, 'terminal'], 'The part has no such lead.');
        } else if (seat.kind === 'jack') {
          const owner = doc.instruments.find((x) => x.id === seat.instrumentId);
          if (owner === undefined)
            problem([...path, 'instrumentId'], 'There is no such instrument.');
          else if (!objectDef(owner.type)?.terminals.some((t) => t.name === seat.jack))
            problem([...path, 'jack'], 'The instrument has no such socket.');
        }
      }
      if (w.kind !== wireKindOf(w.a, w.b))
        problem(['wires', i, 'kind'], 'The kind of a wire follows from what its ends are in.');
    });
  });

// ---------------------------------------------------------------------------------------------------------------
// Requests and responses

const uuid = z.uuid('Not a valid id.');
const sessionName = z.string().trim().min(1, 'Enter a name.').max(MAX_NAME_LENGTH);
const mode = z.enum(['learning', 'assessment']);

export const createLabSessionSchema = z.strictObject({
  name: sessionName.optional(),
  experimentSlug: z
    .string()
    .regex(/^[a-z0-9-]{1,80}$/, 'An experiment name has lower-case letters, digits and hyphens.')
    .optional(),
  mode: mode.optional(),
  document: benchDocumentSchema.optional(),
});
export type CreateLabSessionRequest = z.infer<typeof createLabSessionSchema>;

export const updateLabSessionSchema = z
  .strictObject({ name: sessionName.optional(), mode: mode.optional() })
  .refine((v) => Object.keys(v).length > 0, { message: 'Change at least one field.' });
export type UpdateLabSessionRequest = z.infer<typeof updateLabSessionSchema>;

export const saveLabDocumentSchema = z.strictObject({ document: benchDocumentSchema });
export type SaveLabDocumentRequest = z.infer<typeof saveLabDocumentSchema>;

export const listLabSessionsQuerySchema = z.strictObject({
  status: z.enum(['in-progress', 'submitted']).optional(),
  experimentSlug: z.string().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListLabSessionsQuery = z.infer<typeof listLabSessionsQuerySchema>;

export const labSessionIdParamsSchema = z.strictObject({ id: uuid });

export const labSessionSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  experimentSlug: z.string().nullable(),
  mode,
  status: z.enum(['in-progress', 'submitted']),
  revision: z.number().int(),
  partCount: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type LabSessionSummary = z.infer<typeof labSessionSummarySchema>;

export const labSessionDetailSchema = labSessionSummarySchema.extend({
  document: benchDocumentSchema,
});
export type LabSessionDetail = z.infer<typeof labSessionDetailSchema>;

export const labSessionPageSchema = z.object({
  data: z.array(labSessionSummarySchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type LabSessionPage = z.infer<typeof labSessionPageSchema>;

export const labSavedSchema = z.object({ revision: z.number().int(), savedAt: z.string() });
export type LabSaved = z.infer<typeof labSavedSchema>;

/**
 * Parse a bench document from storage or a file. Returns the document, or the first problem in words.
 * Also refuses a document larger than the limit, which the schema's own counts do not bound tightly enough.
 */
export function parseBenchDocument(
  data: unknown,
): { ok: true; doc: BenchDocument } | { ok: false; error: string } {
  const result = benchDocumentSchema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where =
      issue === undefined || issue.path.length === 0 ? '' : ` (${issue.path.join('.')})`;
    return { ok: false, error: `${issue?.message ?? 'Not a bench document.'}${where}` };
  }
  if (JSON.stringify(result.data).length > MAX_DOCUMENT_BYTES) {
    return { ok: false, error: 'The bench is larger than the limit.' };
  }
  return { ok: true, doc: result.data };
}

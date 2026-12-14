import { COMPONENT_TYPES, CURRENT_SCHEMA_VERSION } from '@eee/circuit-engine';
import type { SchematicDocument } from '@eee/circuit-engine';
import { z } from 'zod';

/**
 * Validator for documents that cross a trust boundary: files the user imports, data read
 * back from browser storage, and (later) request bodies. It checks shape and size only.
 * Whether the circuit makes electrical sense is decided by `compile()`.
 *
 * The annotation on `schematicDocumentSchema` makes the compiler fail if this schema and the
 * engine's `SchematicDocument` type drift apart.
 */

export const LIMITS = {
  components: 2000,
  wires: 5000,
  junctions: 5000,
  netLabels: 500,
  ports: 50,
  annotations: 500,
  waypointsPerWire: 100,
  coordinate: 1_000_000,
} as const;

const coordinate = z.number().finite().min(-LIMITS.coordinate).max(LIMITS.coordinate);
const point = z.object({ x: coordinate, y: coordinate });
const id = z.string().min(1).max(64);
const shortText = z.string().max(200);

const endpoint = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('terminal'), componentId: id, terminal: z.string().min(1).max(16) }),
  z.object({ kind: z.literal('junction'), junctionId: id }),
]);

const paramValue = z.union([z.number().finite(), z.string().max(200), z.boolean()]);

const rotation = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]);

const component = z.object({
  id,
  type: z.enum(COMPONENT_TYPES),
  ref: z.string().min(1).max(32),
  position: point,
  rotation,
  flip: z.object({ h: z.boolean(), v: z.boolean() }),
  params: z.record(z.string().max(64), paramValue),
});

/** A record keyed by id, limited in size, whose keys must match the `id` inside each value. */
function collection<T extends z.ZodType<{ id: string }>>(item: T, max: number) {
  return z
    .record(z.string(), item)
    .refine((record) => Object.keys(record).length <= max, { message: `At most ${max} items` })
    .refine((record) => Object.entries(record).every(([key, value]) => value.id === key), {
      message: 'Every item id must match its key',
    });
}

export const schematicDocumentSchema: z.ZodType<SchematicDocument> = z.object({
  schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
  id,
  meta: z.object({
    name: z.string().min(1).max(120),
    createdAt: shortText,
    modifiedAt: shortText,
  }),
  settings: z.object({
    gridSize: z.number().int().min(5).max(100),
    symbolStandard: z.enum(['ANSI', 'IEC']),
    showLabels: z.boolean(),
    showValues: z.boolean(),
  }),
  components: collection(component, LIMITS.components),
  junctions: collection(z.object({ id, position: point }), LIMITS.junctions),
  wires: collection(
    z.object({
      id,
      from: endpoint,
      to: endpoint,
      waypoints: z.array(point).max(LIMITS.waypointsPerWire),
    }),
    LIMITS.wires,
  ),
  netLabels: collection(
    z.object({ id, name: z.string().min(1).max(64), position: point, attachedTo: endpoint }),
    LIMITS.netLabels,
  ),
  ports: collection(
    z.object({ id, name: z.string().min(1).max(64), positive: endpoint, negative: endpoint }),
    LIMITS.ports,
  ),
  annotations: collection(
    z.object({ id, position: point, text: z.string().max(500) }),
    LIMITS.annotations,
  ),
});

export type SchematicDocumentInput = z.input<typeof schematicDocumentSchema>;

export type ParseDocumentResult =
  { ok: true; doc: SchematicDocument } | { ok: false; error: string };

/** Parse unknown data (for example a JSON file) into a document, with a short readable error. */
export function parseSchematicDocument(data: unknown): ParseDocumentResult {
  const result = schematicDocumentSchema.safeParse(data);
  if (result.success) return { ok: true, doc: result.data };
  const issue = result.error.issues[0];
  const where = issue === undefined || issue.path.length === 0 ? '' : ` at ${issue.path.join('.')}`;
  return {
    ok: false,
    error: `This is not a valid circuit file${where}: ${issue?.message ?? 'unknown error'}`,
  };
}

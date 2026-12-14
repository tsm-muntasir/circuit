import { MAX_OUTPUT_POINTS, MAX_SWEEP_POINTS } from '@eee/circuit-engine';
import type {
  ACOptions,
  ACSweepOptions,
  FundamentalRequest,
  MethodRequest,
  ProblemRequest,
  TheoremRequest,
  TransientOptions,
} from '@eee/circuit-engine';
import { z } from 'zod';
import { schematicDocumentSchema } from './schematic';

/**
 * Request bodies for the analysis endpoints (docs/05-api-spec.md section 3.4). Each schema is
 * annotated with the engine's own request type, so the compiler fails if they drift apart.
 */

const nodeName = z.string().min(1).max(64);
const elementName = z.string().min(1).max(64);
const finite = z.number().finite();

const port = { positive: nodeName, negative: nodeName, loadElementId: elementName.optional() };

export const theoremRequestSchema: z.ZodType<TheoremRequest> = z.union([
  z.object({ theorem: z.literal('thevenin'), ...port }),
  z.object({ theorem: z.literal('norton'), ...port }),
  z.object({ theorem: z.literal('max-power'), ...port }),
  z.object({
    theorem: z.literal('superposition'),
    target: z
      .union([
        z.object({ kind: z.literal('node'), node: nodeName }),
        z.object({ kind: z.literal('current'), elementId: elementName }),
      ])
      .optional(),
  }),
  z.object({
    theorem: z.literal('source-transformation'),
    sourceId: elementName,
    resistorId: elementName.optional(),
  }),
  z.object({ theorem: z.literal('millman'), positive: nodeName, negative: nodeName }),
  z.object({ theorem: z.literal('reciprocity'), sourceId: elementName, ammeterId: elementName }),
  z.object({ theorem: z.literal('compensation'), resistorId: elementName, newResistance: finite }),
  z.object({
    theorem: z.literal('substitution'),
    elementId: elementName,
    as: z.enum(['voltage', 'current']),
  }),
]);

export const methodRequestSchema: z.ZodType<MethodRequest> = z.union([
  z.object({ method: z.enum(['nodal', 'mesh', 'loop', 'branch']) }),
  z.object({ method: z.literal('equivalent-resistance'), positive: nodeName, negative: nodeName }),
]);

const resistances = z.array(finite).min(2).max(50);

export const fundamentalRequestSchema: z.ZodType<FundamentalRequest> = z.union([
  z.object({
    topic: z.literal('ohm'),
    voltage: finite.optional(),
    current: finite.optional(),
    resistance: finite.optional(),
    power: finite.optional(),
  }),
  z.object({
    topic: z.literal('voltage-divider'),
    voltage: finite,
    resistances,
    target: z.number().int().min(0),
  }),
  z.object({
    topic: z.literal('current-divider'),
    current: finite,
    resistances,
    target: z.number().int().min(0),
  }),
  z.object({ topic: z.literal('kcl'), node: nodeName }),
  z.object({ topic: z.literal('kvl'), loop: z.array(nodeName).min(3).max(200) }),
  z.object({ topic: z.literal('power') }),
  z.object({ topic: z.literal('energy'), power: finite, seconds: finite }),
  z.object({ topic: z.literal('energy'), stored: z.literal(true) }),
]);

/** Options for a phasor analysis. With no frequency, the common frequency of the AC sources is used. */
export const acOptionsSchema: z.ZodType<ACOptions> = z.object({
  frequencyHz: finite.positive().optional(),
});

/** Options for a frequency sweep. The engine repeats these checks, so a direct caller gets the same answers. */
export const acSweepOptionsSchema: z.ZodType<ACSweepOptions> = z.object({
  input: elementName,
  output: z.union([
    z.object({
      kind: z.literal('voltage'),
      positive: nodeName,
      negative: nodeName.optional(),
    }),
    z.object({ kind: z.literal('current'), elementId: elementName }),
  ]),
  startHz: finite.positive(),
  stopHz: finite.positive(),
  points: z.number().int().min(1).max(MAX_SWEEP_POINTS),
  spacing: z.enum(['log', 'linear']),
});

/** Options for a transient analysis. */
export const transientOptionsSchema: z.ZodType<TransientOptions> = z.object({
  stopTime: finite.positive(),
  timeStep: finite.positive(),
  initial: z.enum(['dc', 'zero', 'specified']),
  maxOutputPoints: z.number().int().min(2).max(MAX_OUTPUT_POINTS).optional(),
});

/** Names of the analyses, for the `:theorem`, `:method` and `:topic` path segments. */
export const THEOREM_IDS = [
  'thevenin',
  'norton',
  'superposition',
  'max-power',
  'source-transformation',
  'millman',
  'reciprocity',
  'compensation',
  'substitution',
] as const;
export const METHOD_IDS = ['nodal', 'mesh', 'loop', 'branch', 'equivalent-resistance'] as const;
export const FUNDAMENTAL_TOPICS = [
  'ohm',
  'voltage-divider',
  'current-divider',
  'kcl',
  'kvl',
  'power',
  'energy',
] as const;

export const analysisParamsSchemas = {
  theorem: z.object({ theorem: z.enum(THEOREM_IDS) }),
  method: z.object({ method: z.enum(METHOD_IDS) }),
  topic: z.object({ topic: z.enum(FUNDAMENTAL_TOPICS) }),
};

/** A body that carries a circuit document, and nothing else. */
export const documentBodySchema = z.object({ document: schematicDocumentSchema });

/** Body for theorems and methods: the document plus the options for that analysis, which the server validates against the named analysis. */
export const optionsBodySchema = z.object({
  document: schematicDocumentSchema,
  options: z.record(z.string(), z.unknown()).default({}),
});

/** Fundamentals take a document only when they need one (KCL, KVL, power, stored energy). */
export const fundamentalBodySchema = z.object({
  document: schematicDocumentSchema.optional(),
  options: z.record(z.string(), z.unknown()).default({}),
});

/** The Problem Solver: a template, the values for its parameters, and the quantity to find. */
export const problemRequestSchema: z.ZodType<ProblemRequest> = z.object({
  template: z.string().min(1).max(64),
  unknown: z.string().min(1).max(64),
  values: z.record(z.string().min(1).max(32), finite),
});

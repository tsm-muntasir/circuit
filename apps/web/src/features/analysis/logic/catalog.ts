import { parseValue } from '@eee/circuit-engine';
import type { FundamentalRequest, MethodRequest, TheoremRequest } from '@eee/circuit-engine';

/**
 * The analyses the panel offers, the inputs each one needs, and how the inputs become an engine
 * request. Everything here is plain data and pure functions, so it is tested without a browser.
 */

export type FieldKind =
  /** A node of the circuit, picked on the canvas or from a list. */
  | 'node'
  /** An element of the circuit, picked on the canvas or from a list. */
  | 'element'
  | 'number'
  | 'choice';

export interface FieldSpec {
  key: string;
  label: string;
  kind: FieldKind;
  optional?: boolean;
  hint?: string;
  /** For `element` fields: which element types are allowed. */
  elementTypes?: readonly string[];
  /** For `number` fields. */
  unit?: string;
  /** For `choice` fields. */
  choices?: readonly { value: string; label: string }[];
}

export type AnalysisRequest =
  | { kind: 'dc' }
  | { kind: 'theorem'; request: TheoremRequest }
  | { kind: 'method'; request: MethodRequest }
  | { kind: 'fundamental'; request: FundamentalRequest };

export type BuiltRequest = { ok: true; request: AnalysisRequest } | { ok: false; error: string };

export type AnalysisGroup = 'basic' | 'method' | 'theorem';

export interface AnalysisSpec {
  id: string;
  group: AnalysisGroup;
  label: string;
  summary: string;
  fields: readonly FieldSpec[];
  build: (values: Readonly<Record<string, string>>) => BuiltRequest;
}

const SOURCE_TYPES = ['dc_voltage'] as const;
const PORT_FIELDS: readonly FieldSpec[] = [
  {
    key: 'positive',
    label: 'Terminal a (positive)',
    kind: 'node',
    hint: 'The node whose voltage is measured as V(a) − V(b).',
  },
  { key: 'negative', label: 'Terminal b (negative)', kind: 'node' },
  {
    key: 'load',
    label: 'Load resistor',
    kind: 'element',
    optional: true,
    elementTypes: ['resistor'],
    hint: 'A resistor connected across the terminals. It is removed, and reconnected to the equivalent at the end.',
  },
];

function need(
  values: Readonly<Record<string, string>>,
  key: string,
  name: string,
): string | undefined {
  const value = values[key];
  return value === undefined || value === '' ? `Choose ${name}.` : undefined;
}

function firstError(...errors: (string | undefined)[]): string | undefined {
  return errors.find((e) => e !== undefined);
}

function port(
  values: Readonly<Record<string, string>>,
): { error: string } | { positive: string; negative: string; loadElementId?: string } {
  const error = firstError(
    need(values, 'positive', 'terminal a'),
    need(values, 'negative', 'terminal b'),
  );
  if (error !== undefined) return { error };
  if (values['positive'] === values['negative'])
    return { error: 'Terminals a and b must be different nodes.' };
  const load = values['load'];
  return {
    positive: values['positive']!,
    negative: values['negative']!,
    ...(load !== undefined && load !== '' && { loadElementId: load }),
  };
}

function portTheorem(
  theorem: 'thevenin' | 'norton' | 'max-power',
  label: string,
  summary: string,
): AnalysisSpec {
  return {
    id: theorem,
    group: 'theorem',
    label,
    summary,
    fields: PORT_FIELDS,
    build: (values) => {
      const p = port(values);
      return 'error' in p
        ? { ok: false, error: p.error }
        : { ok: true, request: { kind: 'theorem', request: { theorem, ...p } } };
    },
  };
}

function simpleMethod(
  method: 'nodal' | 'mesh' | 'loop' | 'branch',
  label: string,
  summary: string,
): AnalysisSpec {
  return {
    id: method,
    group: 'method',
    label,
    summary,
    fields: [],
    build: () => ({ ok: true, request: { kind: 'method', request: { method } } }),
  };
}

export const ANALYSES: readonly AnalysisSpec[] = [
  {
    id: 'dc',
    group: 'basic',
    label: 'DC operating point',
    summary:
      'Voltages, currents and power everywhere in the circuit, with a verification of the result.',
    fields: [],
    build: () => ({ ok: true, request: { kind: 'dc' } }),
  },
  {
    id: 'power',
    group: 'basic',
    label: 'Power and energy balance',
    summary:
      'Power in every element, and the check that what the sources deliver equals what the rest absorb.',
    fields: [],
    build: () => ({ ok: true, request: { kind: 'fundamental', request: { topic: 'power' } } }),
  },
  {
    id: 'kcl',
    group: 'basic',
    label: "Kirchhoff's current law at a node",
    summary: 'Tabulate the currents leaving a node and show that they add up to zero.',
    fields: [{ key: 'node', label: 'Node', kind: 'node' }],
    build: (values) => {
      const error = need(values, 'node', 'a node');
      return error !== undefined
        ? { ok: false, error }
        : {
            ok: true,
            request: { kind: 'fundamental', request: { topic: 'kcl', node: values['node']! } },
          };
    },
  },
  simpleMethod(
    'nodal',
    'Nodal analysis',
    'Write KCL at each node (a supernode for a floating voltage source) and solve for the node voltages.',
  ),
  simpleMethod(
    'mesh',
    'Mesh analysis',
    'Write KVL around each window of a planar circuit (a supermesh around a shared current source) and solve for the mesh currents.',
  ),
  simpleMethod(
    'loop',
    'Loop analysis',
    'Write KVL around independent loops. Works for any circuit, planar or not.',
  ),
  simpleMethod(
    'branch',
    'Branch-current analysis',
    'One unknown current per branch, with KCL at the nodes and KVL around loops.',
  ),
  {
    id: 'equivalent-resistance',
    group: 'method',
    label: 'Equivalent resistance',
    summary:
      'Reduce the resistors between two terminals step by step, with the sources switched off.',
    fields: [PORT_FIELDS[0]!, PORT_FIELDS[1]!],
    build: (values) => {
      const p = port(values);
      return 'error' in p
        ? { ok: false, error: p.error }
        : {
            ok: true,
            request: {
              kind: 'method',
              request: {
                method: 'equivalent-resistance',
                positive: p.positive,
                negative: p.negative,
              },
            },
          };
    },
  },
  portTheorem(
    'thevenin',
    "Thevenin's theorem",
    'Replace the network seen from two terminals by a voltage source and a series resistance.',
  ),
  portTheorem(
    'norton',
    "Norton's theorem",
    'Replace the network seen from two terminals by a current source and a parallel resistance.',
  ),
  portTheorem(
    'max-power',
    'Maximum power transfer',
    'Find the load resistance that takes the most power, and that power.',
  ),
  {
    id: 'superposition',
    group: 'theorem',
    label: 'Superposition',
    summary:
      'Find a voltage as the sum of the contributions of each independent source acting alone.',
    fields: [
      {
        key: 'node',
        label: 'Node to find the voltage of',
        kind: 'node',
        optional: true,
        hint: 'If left empty, the first node is used.',
      },
    ],
    build: (values) => {
      const node = values['node'];
      return {
        ok: true,
        request: {
          kind: 'theorem',
          request:
            node !== undefined && node !== ''
              ? { theorem: 'superposition', target: { kind: 'node', node } }
              : { theorem: 'superposition' },
        },
      };
    },
  },
  {
    id: 'source-transformation',
    group: 'theorem',
    label: 'Source transformation',
    summary:
      'Turn a voltage source with a series resistor into a current source with a parallel resistor, or back.',
    fields: [
      {
        key: 'source',
        label: 'Source',
        kind: 'element',
        elementTypes: ['dc_voltage', 'dc_current'],
      },
      {
        key: 'resistor',
        label: 'Resistor',
        kind: 'element',
        optional: true,
        elementTypes: ['resistor'],
        hint: 'Needed only if the source could pair with more than one resistor.',
      },
    ],
    build: (values) => {
      const error = need(values, 'source', 'a source');
      if (error !== undefined) return { ok: false, error };
      const resistor = values['resistor'];
      return {
        ok: true,
        request: {
          kind: 'theorem',
          request: {
            theorem: 'source-transformation',
            sourceId: values['source']!,
            ...(resistor !== undefined && resistor !== '' && { resistorId: resistor }),
          },
        },
      };
    },
  },
  {
    id: 'millman',
    group: 'theorem',
    label: "Millman's theorem",
    summary:
      'Combine parallel branches between two nodes into one equivalent voltage source and resistance.',
    fields: [PORT_FIELDS[0]!, PORT_FIELDS[1]!],
    build: (values) => {
      const p = port(values);
      return 'error' in p
        ? { ok: false, error: p.error }
        : {
            ok: true,
            request: {
              kind: 'theorem',
              request: { theorem: 'millman', positive: p.positive, negative: p.negative },
            },
          };
    },
  },
  {
    id: 'reciprocity',
    group: 'theorem',
    label: 'Reciprocity',
    summary: 'Exchange a source and an ammeter and check that the reading is the same.',
    fields: [
      { key: 'source', label: 'Voltage source', kind: 'element', elementTypes: SOURCE_TYPES },
      {
        key: 'ammeter',
        label: 'Ammeter (short circuit)',
        kind: 'element',
        elementTypes: ['short'],
        hint: 'Place a short-circuit element where the current should be measured.',
      },
    ],
    build: (values) => {
      const error = firstError(
        need(values, 'source', 'the source'),
        need(values, 'ammeter', 'the ammeter'),
      );
      return error !== undefined
        ? { ok: false, error }
        : {
            ok: true,
            request: {
              kind: 'theorem',
              request: {
                theorem: 'reciprocity',
                sourceId: values['source']!,
                ammeterId: values['ammeter']!,
              },
            },
          };
    },
  },
  {
    id: 'compensation',
    group: 'theorem',
    label: 'Compensation',
    summary: 'Find how every voltage and current changes when one resistor changes value.',
    fields: [
      { key: 'resistor', label: 'Resistor to change', kind: 'element', elementTypes: ['resistor'] },
      {
        key: 'newResistance',
        label: 'New resistance',
        kind: 'number',
        unit: 'Ω',
        hint: 'For example 4.7k.',
      },
    ],
    build: (values) => {
      const error = firstError(
        need(values, 'resistor', 'the resistor'),
        need(values, 'newResistance', 'the new resistance'),
      );
      if (error !== undefined) return { ok: false, error };
      const parsed = parseValue(values['newResistance']!, { unit: 'Ω' });
      if (!parsed.ok) return { ok: false, error: `New resistance: ${parsed.error}.` };
      return {
        ok: true,
        request: {
          kind: 'theorem',
          request: {
            theorem: 'compensation',
            resistorId: values['resistor']!,
            newResistance: parsed.value,
          },
        },
      };
    },
  },
  {
    id: 'substitution',
    group: 'theorem',
    label: 'Substitution',
    summary:
      'Replace a branch by an independent source of its own voltage or current and check that nothing changes.',
    fields: [
      {
        key: 'element',
        label: 'Branch to replace',
        kind: 'element',
        elementTypes: ['resistor', 'capacitor', 'inductor', 'short', 'switch'],
      },
      {
        key: 'as',
        label: 'Replace with',
        kind: 'choice',
        choices: [
          { value: 'voltage', label: 'A voltage source' },
          { value: 'current', label: 'A current source' },
        ],
      },
    ],
    build: (values) => {
      const error = firstError(
        need(values, 'element', 'the branch'),
        need(values, 'as', 'what to replace it with'),
      );
      if (error !== undefined) return { ok: false, error };
      return {
        ok: true,
        request: {
          kind: 'theorem',
          request: {
            theorem: 'substitution',
            elementId: values['element']!,
            as: values['as'] === 'current' ? 'current' : 'voltage',
          },
        },
      };
    },
  },
];

export function findAnalysis(id: string): AnalysisSpec | undefined {
  return ANALYSES.find((a) => a.id === id);
}

export const GROUP_LABELS: Record<AnalysisGroup, string> = {
  basic: 'Basic',
  method: 'Methods',
  theorem: 'Theorems',
};

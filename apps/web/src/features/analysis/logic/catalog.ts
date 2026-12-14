import { parseValue } from '@eee/circuit-engine';
import type {
  ACOptions,
  ACSweepOptions,
  FundamentalRequest,
  MethodRequest,
  TheoremRequest,
  TransientOptions,
} from '@eee/circuit-engine';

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
  /** The value the field starts with when the analysis is chosen. */
  defaultValue?: string;
}

export type AnalysisRequest =
  | { kind: 'dc' }
  | { kind: 'theorem'; request: TheoremRequest }
  | { kind: 'method'; request: MethodRequest }
  | { kind: 'fundamental'; request: FundamentalRequest }
  | { kind: 'ac'; options: ACOptions }
  | { kind: 'ac-sweep'; options: ACSweepOptions }
  | { kind: 'transient'; options: TransientOptions };

export type BuiltRequest = { ok: true; request: AnalysisRequest } | { ok: false; error: string };

export type AnalysisGroup = 'basic' | 'method' | 'theorem' | 'ac' | 'time';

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

/** A positive number typed in engineering notation, for example `10k` or `2.5 ms`. */
function positiveNumber(
  values: Readonly<Record<string, string>>,
  key: string,
  name: string,
  unit: string,
): { ok: true; value: number } | { ok: false; error: string } {
  const missing = need(values, key, name);
  if (missing !== undefined) return { ok: false, error: missing };
  const parsed = parseValue(values[key]!, { unit });
  if (!parsed.ok) return { ok: false, error: `${capitalise(name)}: ${parsed.error}.` };
  if (!(parsed.value > 0)) return { ok: false, error: `${capitalise(name)} must be above zero.` };
  return parsed;
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const AC_SOURCES = ['ac_voltage', 'ac_current'] as const;

const FREQUENCY_ANALYSES: readonly AnalysisSpec[] = [
  {
    id: 'ac',
    group: 'ac',
    label: 'AC phasor analysis',
    summary:
      'Steady-state voltages and currents as phasors (peak value and angle), with the average and reactive power of every part.',
    fields: [
      {
        key: 'frequency',
        label: 'Frequency',
        kind: 'number',
        unit: 'Hz',
        optional: true,
        hint: 'Leave empty to use the frequency of the AC sources.',
      },
    ],
    build: (values) => {
      const text = values['frequency'] ?? '';
      if (text.trim() === '') return { ok: true, request: { kind: 'ac', options: {} } };
      const frequency = positiveNumber(values, 'frequency', 'the frequency', 'Hz');
      return frequency.ok
        ? { ok: true, request: { kind: 'ac', options: { frequencyHz: frequency.value } } }
        : frequency;
    },
  },
  {
    id: 'ac-sweep',
    group: 'ac',
    label: 'Frequency response (Bode plot)',
    summary:
      'Gain and phase of an output against frequency, with the peak and the -3 dB frequencies. The other AC sources are switched off.',
    fields: [
      {
        key: 'input',
        label: 'Input source',
        kind: 'element',
        elementTypes: AC_SOURCES,
        hint: 'The response is the output divided by this source.',
      },
      {
        key: 'outNode',
        label: 'Output: node voltage',
        kind: 'node',
        optional: true,
        hint: 'Choose either a node here or an element below.',
      },
      {
        key: 'outReference',
        label: 'Output: reference node',
        kind: 'node',
        optional: true,
        hint: 'The voltage is measured against this node. Ground if empty.',
      },
      {
        key: 'outElement',
        label: 'Output: element current',
        kind: 'element',
        optional: true,
        hint: 'The current into its first terminal.',
      },
      { key: 'start', label: 'Start frequency', kind: 'number', unit: 'Hz', defaultValue: '10' },
      { key: 'stop', label: 'Stop frequency', kind: 'number', unit: 'Hz', defaultValue: '100k' },
      { key: 'points', label: 'Number of points', kind: 'number', defaultValue: '100' },
      {
        key: 'spacing',
        label: 'Spacing',
        kind: 'choice',
        defaultValue: 'log',
        choices: [
          { value: 'log', label: 'Logarithmic' },
          { value: 'linear', label: 'Linear' },
        ],
      },
    ],
    build: (values) => {
      const missing = need(values, 'input', 'the input source');
      if (missing !== undefined) return { ok: false, error: missing };
      const node = values['outNode'] ?? '';
      const element = values['outElement'] ?? '';
      if (node === '' && element === '') {
        return { ok: false, error: 'Choose an output: a node voltage or an element current.' };
      }
      if (node !== '' && element !== '') {
        return { ok: false, error: 'Choose either an output node or an output element, not both.' };
      }
      const start = positiveNumber(values, 'start', 'the start frequency', 'Hz');
      if (!start.ok) return start;
      const stop = positiveNumber(values, 'stop', 'the stop frequency', 'Hz');
      if (!stop.ok) return stop;
      if (stop.value <= start.value) {
        return { ok: false, error: 'The stop frequency must be above the start frequency.' };
      }
      const count = Number(values['points'] ?? '');
      if (!Number.isInteger(count) || count < 2 || count > 2000) {
        return { ok: false, error: 'The number of points must be a whole number from 2 to 2000.' };
      }
      const reference = values['outReference'] ?? '';
      return {
        ok: true,
        request: {
          kind: 'ac-sweep',
          options: {
            input: values['input']!,
            output:
              node !== ''
                ? {
                    kind: 'voltage',
                    positive: node,
                    ...(reference !== '' && { negative: reference }),
                  }
                : { kind: 'current', elementId: element },
            startHz: start.value,
            stopHz: stop.value,
            points: count,
            spacing: values['spacing'] === 'linear' ? 'linear' : 'log',
          },
        },
      };
    },
  },
];

const TIME_ANALYSES: readonly AnalysisSpec[] = [
  {
    id: 'transient',
    group: 'time',
    label: 'Transient response',
    summary:
      'Voltages and currents against time, from the moment the sources switch on. Capacitors and inductors start from the state you choose.',
    fields: [
      {
        key: 'stop',
        label: 'Stop time',
        kind: 'number',
        unit: 's',
        hint: 'For example 5m. "Suggest from circuit" fills this and the step in.',
      },
      { key: 'step', label: 'Time step', kind: 'number', unit: 's', hint: 'For example 10u.' },
      {
        key: 'initial',
        label: 'Initial state',
        kind: 'choice',
        defaultValue: 'zero',
        choices: [
          { value: 'zero', label: 'All capacitors and inductors empty' },
          { value: 'specified', label: "The parts' initial voltage and current" },
          { value: 'dc', label: 'The DC operating point' },
        ],
      },
    ],
    build: (values) => {
      if ((values['stop'] ?? '').trim() === '' && (values['step'] ?? '').trim() === '') {
        return {
          ok: false,
          error: 'Enter the stop time and the time step, or use "Suggest from circuit".',
        };
      }
      const stop = positiveNumber(values, 'stop', 'the stop time', 's');
      if (!stop.ok) return stop;
      const step = positiveNumber(values, 'step', 'the time step', 's');
      if (!step.ok) return step;
      if (step.value > stop.value) {
        return { ok: false, error: 'The time step must not be longer than the stop time.' };
      }
      const initial = values['initial'];
      return {
        ok: true,
        request: {
          kind: 'transient',
          options: {
            stopTime: stop.value,
            timeStep: step.value,
            initial: initial === 'dc' || initial === 'specified' ? initial : 'zero',
          },
        },
      };
    },
  },
];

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
  ...FREQUENCY_ANALYSES,
  ...TIME_ANALYSES,
];

export function findAnalysis(id: string): AnalysisSpec | undefined {
  return ANALYSES.find((a) => a.id === id);
}

export const GROUP_LABELS: Record<AnalysisGroup, string> = {
  basic: 'Basic',
  method: 'Methods',
  theorem: 'Theorems',
  ac: 'Frequency domain',
  time: 'Time domain',
};

/** The values a field starts with when its analysis is chosen. */
export function defaultValues(spec: AnalysisSpec): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of spec.fields) {
    if (field.defaultValue !== undefined) values[field.key] = field.defaultValue;
  }
  return values;
}

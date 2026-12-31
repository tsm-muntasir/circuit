/**
 * Component catalog: which parts exist, their terminals, and their parameters.
 * The designer's palette, the property editor, the compiler and the solvers all read this
 * one table (docs/03-circuit-engine.md section 4).
 */

import { WAVE_SHAPES } from './waveform.ts';

export const COMPONENT_TYPES = [
  'resistor',
  'capacitor',
  'inductor',
  'dc_voltage',
  'dc_current',
  'ac_voltage',
  'ac_current',
  'ground',
  'open',
  'short',
  'switch',
  'vcvs',
  'vccs',
  'ccvs',
  'cccs',
  'opamp_ideal',
  'amplifier_ideal',
  'transformer_ideal',
  'coupled_inductors',
  'diode',
  'zener',
  'led',
  'bjt_npn',
  'bjt_pnp',
  'mosfet_n',
  'mosfet_p',
  'relay',
] as const;

export type ComponentType = (typeof COMPONENT_TYPES)[number];

/** Types that become solver elements. `ground` and `open` only affect connectivity. */
export type ElementType = Exclude<ComponentType, 'ground' | 'open'>;

export type ComponentCategory = 'basic' | 'semiconductor' | 'ac' | 'advanced';

export type ParamKind = 'number' | 'boolean' | 'enum' | 'string';
export type ParamValue = number | boolean | string;

export interface ParamDef {
  key: string;
  label: string;
  kind: ParamKind;
  /** SI unit symbol, or '' when dimensionless. Used when parsing text such as "4.7k". */
  unit: string;
  default: ParamValue;
  /** Optional parameters may be absent. Required parameters must be present and valid to compile. */
  optional: boolean;
  min?: number;
  max?: number;
  /** When true the minimum itself is not allowed (value must be strictly greater). */
  minExclusive?: boolean;
  choices?: readonly string[];
}

export interface ComponentDef {
  type: ComponentType;
  label: string;
  category: ComponentCategory;
  /** Prefix of automatically assigned reference designators (R1, C2, ...). */
  refPrefix: string;
  /** Terminal names in a fixed order. The first one is "terminal 1" in the sign convention. */
  terminals: readonly string[];
  params: readonly ParamDef[];
  /** Release in which the solver supports this part. Before then it can be drawn but not solved. */
  release: string;
}

interface NumberOptions {
  optional?: boolean;
  min?: number;
  max?: number;
  minExclusive?: boolean;
}

function num(
  key: string,
  label: string,
  unit: string,
  defaultValue: number,
  options: NumberOptions = {},
): ParamDef {
  return {
    key,
    label,
    kind: 'number',
    unit,
    default: defaultValue,
    optional: options.optional ?? false,
    ...(options.min !== undefined && { min: options.min }),
    ...(options.max !== undefined && { max: options.max }),
    ...(options.minExclusive !== undefined && { minExclusive: options.minExclusive }),
  };
}

const positive = { min: 0, minExclusive: true } as const;
const nonNegative = { min: 0 } as const;

function bool(key: string, label: string, defaultValue: boolean): ParamDef {
  return { key, label, kind: 'boolean', unit: '', default: defaultValue, optional: false };
}

function choice(key: string, label: string, choices: readonly string[], def: string): ParamDef {
  return { key, label, kind: 'enum', unit: '', default: def, optional: false, choices };
}

function controller(label: string): ParamDef {
  return { key: 'controller', label, kind: 'string', unit: '', default: '', optional: false };
}

/** Waveform of an AC source. Optional: a source without a shape is a sine, as it was before shapes existed. */
const waveShape: ParamDef = {
  key: 'shape',
  label: 'Waveform',
  kind: 'enum',
  unit: '',
  default: 'sine',
  optional: true,
  choices: WAVE_SHAPES,
};
const waveDuty = num('duty', 'Duty cycle', '%', 50, { optional: true, min: 1, max: 99 });

const tolerance = num('tolerance', 'Tolerance', '%', 5, { optional: true, ...nonNegative });
const diodeIs = num('saturationCurrent', 'Saturation current', 'A', 1e-14, positive);
const diodeN = num('emissionCoefficient', 'Emission coefficient', '', 1, positive);

export const COMPONENT_DEFS: Readonly<Record<ComponentType, ComponentDef>> = {
  resistor: {
    type: 'resistor',
    label: 'Resistor',
    category: 'basic',
    refPrefix: 'R',
    terminals: ['A', 'B'],
    params: [
      num('resistance', 'Resistance', 'Ω', 1000, positive),
      tolerance,
      num('powerRating', 'Power rating', 'W', 0.25, { optional: true, ...positive }),
    ],
    release: '0.1',
  },
  capacitor: {
    type: 'capacitor',
    label: 'Capacitor',
    category: 'basic',
    refPrefix: 'C',
    terminals: ['A', 'B'],
    params: [
      num('capacitance', 'Capacitance', 'F', 1e-6, positive),
      num('initialVoltage', 'Initial voltage', 'V', 0, { optional: true }),
      tolerance,
      num('voltageRating', 'Voltage rating', 'V', 50, { optional: true, ...positive }),
    ],
    release: '0.2',
  },
  inductor: {
    type: 'inductor',
    label: 'Inductor',
    category: 'basic',
    refPrefix: 'L',
    terminals: ['A', 'B'],
    params: [
      num('inductance', 'Inductance', 'H', 1e-3, positive),
      num('initialCurrent', 'Initial current', 'A', 0, { optional: true }),
      tolerance,
      num('currentRating', 'Current rating', 'A', 1, { optional: true, ...positive }),
    ],
    release: '0.2',
  },
  dc_voltage: {
    type: 'dc_voltage',
    label: 'DC voltage source',
    category: 'basic',
    refPrefix: 'V',
    terminals: ['P', 'N'],
    params: [num('voltage', 'Voltage', 'V', 5)],
    release: '0.1',
  },
  dc_current: {
    type: 'dc_current',
    label: 'DC current source',
    category: 'basic',
    refPrefix: 'I',
    terminals: ['A', 'B'],
    params: [num('current', 'Current', 'A', 1e-3)],
    release: '0.1',
  },
  ac_voltage: {
    type: 'ac_voltage',
    label: 'AC voltage source',
    category: 'ac',
    refPrefix: 'V',
    terminals: ['P', 'N'],
    params: [
      num('amplitude', 'Amplitude (peak)', 'V', 1, nonNegative),
      num('frequency', 'Frequency', 'Hz', 1000, positive),
      num('phase', 'Phase', '°', 0),
      num('dcOffset', 'DC offset', 'V', 0, { optional: true }),
      waveShape,
      waveDuty,
    ],
    release: '0.2',
  },
  ac_current: {
    type: 'ac_current',
    label: 'AC current source',
    category: 'ac',
    refPrefix: 'I',
    terminals: ['A', 'B'],
    params: [
      num('amplitude', 'Amplitude (peak)', 'A', 1e-3, nonNegative),
      num('frequency', 'Frequency', 'Hz', 1000, positive),
      num('phase', 'Phase', '°', 0),
      num('dcOffset', 'DC offset', 'A', 0, { optional: true }),
      waveShape,
      waveDuty,
    ],
    release: '0.2',
  },
  ground: {
    type: 'ground',
    label: 'Ground',
    category: 'basic',
    refPrefix: 'GND',
    terminals: ['G'],
    params: [],
    release: '0.1',
  },
  open: {
    type: 'open',
    label: 'Open circuit',
    category: 'basic',
    refPrefix: 'OPEN',
    terminals: ['A', 'B'],
    params: [],
    release: '0.1',
  },
  short: {
    type: 'short',
    label: 'Short circuit',
    category: 'basic',
    refPrefix: 'SC',
    terminals: ['A', 'B'],
    params: [],
    release: '0.1',
  },
  switch: {
    type: 'switch',
    label: 'Switch',
    category: 'advanced',
    refPrefix: 'S',
    terminals: ['A', 'B'],
    params: [bool('closed', 'Closed', false)],
    release: '0.2',
  },
  vcvs: {
    type: 'vcvs',
    label: 'Voltage-controlled voltage source',
    category: 'advanced',
    refPrefix: 'E',
    terminals: ['P', 'N', 'CP', 'CN'],
    params: [num('gain', 'Gain', 'V/V', 2)],
    release: '0.1',
  },
  vccs: {
    type: 'vccs',
    label: 'Voltage-controlled current source',
    category: 'advanced',
    refPrefix: 'G',
    terminals: ['P', 'N', 'CP', 'CN'],
    params: [num('transconductance', 'Transconductance', 'S', 1e-3)],
    release: '0.1',
  },
  ccvs: {
    type: 'ccvs',
    label: 'Current-controlled voltage source',
    category: 'advanced',
    refPrefix: 'H',
    terminals: ['P', 'N'],
    params: [
      controller('Controlling element'),
      num('transresistance', 'Transresistance', 'Ω', 1000),
    ],
    release: '0.1',
  },
  cccs: {
    type: 'cccs',
    label: 'Current-controlled current source',
    category: 'advanced',
    refPrefix: 'F',
    terminals: ['A', 'B'],
    params: [controller('Controlling element'), num('gain', 'Current gain', 'A/A', 2)],
    release: '0.1',
  },
  opamp_ideal: {
    type: 'opamp_ideal',
    label: 'Ideal operational amplifier',
    category: 'semiconductor',
    refPrefix: 'U',
    terminals: ['INP', 'INN', 'OUT'],
    params: [],
    release: '0.1',
  },
  amplifier_ideal: {
    type: 'amplifier_ideal',
    label: 'Ideal amplifier',
    category: 'advanced',
    refPrefix: 'A',
    terminals: ['IN', 'OUT'],
    params: [num('gain', 'Gain', 'V/V', 10)],
    release: '0.2',
  },
  transformer_ideal: {
    type: 'transformer_ideal',
    label: 'Ideal transformer',
    category: 'ac',
    refPrefix: 'T',
    terminals: ['P1', 'P2', 'S1', 'S2'],
    params: [num('turnsRatio', 'Turns ratio N1:N2', '', 2, positive)],
    release: '0.2',
  },
  coupled_inductors: {
    type: 'coupled_inductors',
    label: 'Coupled inductors',
    category: 'ac',
    refPrefix: 'K',
    terminals: ['A1', 'B1', 'A2', 'B2'],
    params: [
      num('inductance1', 'Inductance L1', 'H', 1e-3, positive),
      num('inductance2', 'Inductance L2', 'H', 1e-3, positive),
      num('coupling', 'Coupling coefficient k', '', 0.9, { min: -1, max: 1 }),
      num('initialCurrent1', 'Initial current of winding 1', 'A', 0, { optional: true }),
      num('initialCurrent2', 'Initial current of winding 2', 'A', 0, { optional: true }),
    ],
    release: '0.2',
  },
  diode: {
    type: 'diode',
    label: 'Diode',
    category: 'semiconductor',
    refPrefix: 'D',
    terminals: ['A', 'K'],
    params: [diodeIs, diodeN],
    release: '0.5',
  },
  zener: {
    type: 'zener',
    label: 'Zener diode',
    category: 'semiconductor',
    refPrefix: 'DZ',
    terminals: ['A', 'K'],
    params: [num('breakdownVoltage', 'Breakdown voltage', 'V', 5.1, positive), diodeIs, diodeN],
    release: '0.5',
  },
  led: {
    type: 'led',
    label: 'LED',
    category: 'semiconductor',
    refPrefix: 'LED',
    terminals: ['A', 'K'],
    params: [
      choice('color', 'Colour', ['red', 'yellow', 'green', 'blue', 'white'], 'red'),
      num('saturationCurrent', 'Saturation current', 'A', 1e-18, positive),
      num('emissionCoefficient', 'Emission coefficient', '', 2, positive),
    ],
    release: '0.5',
  },
  bjt_npn: {
    type: 'bjt_npn',
    label: 'NPN transistor',
    category: 'semiconductor',
    refPrefix: 'Q',
    terminals: ['C', 'B', 'E'],
    params: [
      num('saturationCurrent', 'Saturation current', 'A', 1e-14, positive),
      num('betaForward', 'Forward beta', '', 100, positive),
      num('betaReverse', 'Reverse beta', '', 1, positive),
    ],
    release: '0.5',
  },
  bjt_pnp: {
    type: 'bjt_pnp',
    label: 'PNP transistor',
    category: 'semiconductor',
    refPrefix: 'Q',
    terminals: ['C', 'B', 'E'],
    params: [
      num('saturationCurrent', 'Saturation current', 'A', 1e-14, positive),
      num('betaForward', 'Forward beta', '', 100, positive),
      num('betaReverse', 'Reverse beta', '', 1, positive),
    ],
    release: '0.5',
  },
  mosfet_n: {
    type: 'mosfet_n',
    label: 'NMOS transistor',
    category: 'semiconductor',
    refPrefix: 'M',
    terminals: ['D', 'G', 'S'],
    params: [
      num('thresholdVoltage', 'Threshold voltage', 'V', 1, positive),
      num('transconductanceParameter', 'Kp', 'A/V²', 2e-3, positive),
      num('channelLengthModulation', 'Lambda', '1/V', 0, nonNegative),
    ],
    release: '0.5',
  },
  mosfet_p: {
    type: 'mosfet_p',
    label: 'PMOS transistor',
    category: 'semiconductor',
    refPrefix: 'M',
    terminals: ['D', 'G', 'S'],
    params: [
      num('thresholdVoltage', 'Threshold voltage magnitude', 'V', 1, positive),
      num('transconductanceParameter', 'Kp', 'A/V²', 1e-3, positive),
      num('channelLengthModulation', 'Lambda', '1/V', 0, nonNegative),
    ],
    release: '0.5',
  },
  relay: {
    type: 'relay',
    label: 'Relay',
    category: 'advanced',
    refPrefix: 'RLY',
    terminals: ['COILP', 'COILN', 'COM', 'NO', 'NC'],
    params: [
      num('coilResistance', 'Coil resistance', 'Ω', 400, positive),
      num('coilInductance', 'Coil inductance', 'H', 0.1, nonNegative),
      num('pickupCurrent', 'Pick-up current', 'A', 0.02, positive),
      num('dropoutCurrent', 'Drop-out current', 'A', 0.01, positive),
    ],
    release: '0.6',
  },
};

export function isComponentType(value: string): value is ComponentType {
  return Object.prototype.hasOwnProperty.call(COMPONENT_DEFS, value);
}

export function isElementType(type: ComponentType): type is ElementType {
  return type !== 'ground' && type !== 'open';
}

/** Parts whose two terminals must not share a node: an ideal voltage constraint across one node is meaningless. */
export const VOLTAGE_SOURCE_TYPES: ReadonlySet<ComponentType> = new Set<ComponentType>([
  'dc_voltage',
  'ac_voltage',
  'vcvs',
  'ccvs',
]);

/** Two-terminal parts for which both terminals on one node means the part does nothing. */
export const TWO_TERMINAL_TYPES: ReadonlySet<ComponentType> = new Set<ComponentType>([
  'resistor',
  'capacitor',
  'inductor',
  'dc_current',
  'ac_current',
  'switch',
  'short',
  'diode',
  'zener',
  'led',
  'cccs',
]);

/**
 * Parts whose current can be used as the controlling quantity of a CCVS or CCCS,
 * because the current is a linear function of the solver's unknowns (docs/03 section 7).
 */
export const CONTROLLER_TYPES: ReadonlySet<ComponentType> = new Set<ComponentType>([
  'resistor',
  'capacitor',
  'inductor',
  'dc_voltage',
  'ac_voltage',
  'dc_current',
  'ac_current',
  'short',
  'switch',
  'vcvs',
  'ccvs',
]);

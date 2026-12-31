import { PITCH } from './geometry.ts';
import { LOGIC_DEVICE_NAMES_14 } from './logic.ts';
import { EXTRA_DEFS } from './components/defs.ts';
import type { Point, Size } from './geometry.ts';

/**
 * What can be put on the bench. In Phase 2 every part and instrument is a **mock**: it has a size, terminals and
 * editable properties, and it can be placed, moved and saved, but it has no electrical behaviour yet. The
 * instruments show no readings. Each later phase gives a type its model (docs/virtual-lab/02 and 03).
 *
 * Sizes are millimetres and follow real packages: the DIP rows are 0.3 inch apart so they straddle a breadboard's
 * centre gap, leads sit on the 0.1 inch pitch, and an instrument is as large as a bench instrument.
 */

export const PART_TYPES = [
  'resistor',
  'potentiometer',
  'capacitor',
  'capacitor-electrolytic',
  'inductor',
  'diode',
  'zener',
  'led',
  'transistor-npn',
  'transistor-pnp',
  'mosfet-n',
  'regulator',
  'ic-dip8',
  'ic-dip14',
  'switch',
  'push-button',
  'battery-9v',
  // Phase 4: the component library.
  'rheostat',
  'transformer',
  'fuse',
  'relay',
  'photodiode',
  'bridge-rectifier',
  'mosfet-p',
  'scr',
  'triac',
  'optocoupler',
  'regulator-neg',
  'regulator-adj',
  'ic-dip16',
  'switch-spdt',
  'seven-segment',
  'logic-probe',
  'logic-indicator',
  'clock-source',
  // Phase 6: the AC laboratory.
  'transformer-ct',
] as const;
export type PartType = (typeof PART_TYPES)[number];

export const INSTRUMENT_TYPES = [
  'psu',
  'dmm',
  'scope',
  'fgen',
  'avm',
  'aam',
  'lcr',
  'la',
  'mains',
] as const;
export type InstrumentType = (typeof INSTRUMENT_TYPES)[number];

export type ObjectType = PartType | InstrumentType;

export type Category =
  'passive' | 'semiconductor' | 'ic' | 'electromechanical' | 'source' | 'instrument';

export interface TerminalDef {
  /** `A`, `K`, `B`, `1`, `POS` ... */
  name: string;
  /** Where the lead enters a hole, or the jack sits, in the object's own frame (origin at its centre). */
  at: Point;
  /** A jack tied to the earth of the bench: every such jack on the bench is one conductor (docs/virtual-lab/04 section 5). */
  earth?: boolean;
}

export type ParamDef =
  | { key: string; kind: 'number'; unit: string; default: number; min: number; max: number }
  | { key: string; kind: 'boolean'; default: boolean }
  | { key: string; kind: 'choice'; default: string; choices: readonly string[] };

export interface ObjectDef {
  type: ObjectType;
  kind: 'part' | 'instrument';
  category: Category;
  /** The reference designator's letters: `R` gives R1, R2, ... */
  refPrefix: string;
  size: Size;
  terminals: readonly TerminalDef[];
  params: readonly ParamDef[];
  /** The phase of the plan that gives this type an electrical model. Until then it is a mock. */
  modelPhase: number;
  /** Whether its leads can be put into the holes of a breadboard. An instrument or a battery snap cannot. */
  seatable: boolean;
}

/** The limits of the bench supply (docs/virtual-lab/03 section 1.2). */
export const PSU_SPEC = { maxVoltage: 30, maxCurrent: 3 } as const;

/** What the multimeter selector offers. */
export const DMM_MODES = [
  'off',
  'vdc',
  'vac',
  'madc',
  'maac',
  'adc',
  'aac',
  'ohm',
  'cont',
  'diode',
] as const;
export type DmmMode = (typeof DMM_MODES)[number];
/** `auto`, or the position of the range in the list of the mode (see `instruments.ts`). */
export const DMM_RANGE_CHOICES = ['auto', '0', '1', '2', '3', '4', '5'] as const;
export const FUSE_STATES = ['ok', 'blown'] as const;

/** The waveforms of the function generator. They are the shapes of the engine's AC source. */
export const FGEN_SHAPES = ['sine', 'square', 'triangle', 'sawtooth', 'pulse'] as const;
export type FgenShape = (typeof FGEN_SHAPES)[number];
/** What the generator's amplitude is calibrated for: an open output, or a 50 ohm load (docs/virtual-lab/03 section 3). */
export const FGEN_LOADS = ['highz', '50ohm'] as const;
/** The output impedance of the generator, in ohms: a bench generator is 50, a video one 75 and an audio one 600. */
export const FGEN_IMPEDANCES = ['50', '75', '600'] as const;
export const SCOPE_COUPLINGS = ['dc', 'ac', 'gnd'] as const;
export const SCOPE_PROBES = ['1x', '10x'] as const;
export const SCOPE_CHANNELS = ['ch1', 'ch2'] as const;
export const SCOPE_SLOPES = ['rising', 'falling'] as const;
export const SCOPE_TRIGGER_MODES = ['auto', 'normal', 'single'] as const;
/** How many of the screens before the present one stay drawn, faint: none, a few, many. */
export const SCOPE_PERSISTENCE = ['off', 'short', 'long'] as const;
/** What the screen begins from: the circuit as it is after it has been running (steady), or as the sources are switched on. */
export const SCOPE_STARTUPS = ['steady', 'switch-on'] as const;

const t = (name: string, x: number, y: number): TerminalDef => ({ name, at: { x, y } });
const earthJack = (name: string, x: number, y: number): TerminalDef => ({
  name,
  at: { x, y },
  earth: true,
});

const dip = (pins: number): TerminalDef[] => {
  const perRow = pins / 2;
  const out: TerminalDef[] = [];
  // Notch to the left. Pin 1 is bottom left, and the numbers run along the bottom, then back along the top.
  for (let i = 0; i < perRow; i += 1)
    out.push(t(String(i + 1), (i - (perRow - 1) / 2) * PITCH, 1.5 * PITCH));
  for (let i = 0; i < perRow; i += 1)
    out.push(t(String(perRow + i + 1), ((perRow - 1) / 2 - i) * PITCH, -1.5 * PITCH));
  return out;
};

const number = (key: string, unit: string, def: number, min: number, max: number): ParamDef => ({
  key,
  kind: 'number',
  unit,
  default: def,
  min,
  max,
});

const DEFS: readonly ObjectDef[] = [
  {
    type: 'resistor',
    kind: 'part',
    category: 'passive',
    refPrefix: 'R',
    size: { w: 14, h: 3.4 },
    terminals: [t('A', -2 * PITCH, 0), t('B', 2 * PITCH, 0)],
    params: [
      number('resistance', 'Ω', 1000, 1e-3, 1e9),
      number('tolerance', '%', 5, 0, 20),
      { key: 'damaged', kind: 'boolean', default: false },
    ],
    modelPhase: 3,
    seatable: true,
  },
  {
    type: 'potentiometer',
    kind: 'part',
    category: 'passive',
    refPrefix: 'RV',
    size: { w: 9.5, h: 10 },
    terminals: [t('A', -PITCH, 5), t('W', 0, 5), t('B', PITCH, 5)],
    params: [number('resistance', 'Ω', 10000, 1, 1e8), number('position', '%', 50, 0, 100)],
    modelPhase: 3,
    seatable: true,
  },
  {
    type: 'capacitor',
    kind: 'part',
    category: 'passive',
    refPrefix: 'C',
    size: { w: 5.5, h: 7 },
    terminals: [t('A', -PITCH / 2, 3.5), t('B', PITCH / 2, 3.5)],
    params: [number('capacitance', 'F', 1e-7, 1e-12, 1e-2)],
    modelPhase: 7,
    seatable: true,
  },
  {
    type: 'capacitor-electrolytic',
    kind: 'part',
    category: 'passive',
    refPrefix: 'C',
    size: { w: 6.6, h: 12.5 },
    terminals: [t('+', -PITCH / 2, 5.5), t('-', PITCH / 2, 5.5)],
    params: [number('capacitance', 'F', 1e-5, 1e-7, 1), number('voltageRating', 'V', 25, 1, 450)],
    modelPhase: 7,
    seatable: true,
  },
  {
    type: 'inductor',
    kind: 'part',
    category: 'passive',
    refPrefix: 'L',
    size: { w: 14, h: 5 },
    terminals: [t('A', -2 * PITCH, 0), t('B', 2 * PITCH, 0)],
    params: [number('inductance', 'H', 1e-3, 1e-9, 10)],
    modelPhase: 7,
    seatable: true,
  },
  {
    type: 'diode',
    kind: 'part',
    category: 'semiconductor',
    refPrefix: 'D',
    size: { w: 14, h: 3.4 },
    terminals: [t('A', -2 * PITCH, 0), t('K', 2 * PITCH, 0)],
    params: [
      { key: 'model', kind: 'choice', default: '1N4148', choices: ['1N4148', '1N4007'] },
      { key: 'damaged', kind: 'boolean', default: false },
    ],
    modelPhase: 8,
    seatable: true,
  },
  {
    type: 'zener',
    kind: 'part',
    category: 'semiconductor',
    refPrefix: 'DZ',
    size: { w: 14, h: 3.4 },
    terminals: [t('A', -2 * PITCH, 0), t('K', 2 * PITCH, 0)],
    params: [
      number('breakdownVoltage', 'V', 5.1, 2, 30),
      { key: 'damaged', kind: 'boolean', default: false },
    ],
    modelPhase: 8,
    seatable: true,
  },
  {
    type: 'led',
    kind: 'part',
    category: 'semiconductor',
    refPrefix: 'D',
    size: { w: 6, h: 9 },
    terminals: [t('A', -PITCH / 2, 4), t('K', PITCH / 2, 4)],
    params: [
      {
        key: 'colour',
        kind: 'choice',
        default: 'red',
        choices: ['red', 'green', 'yellow', 'blue', 'white'],
      },
      { key: 'damaged', kind: 'boolean', default: false },
    ],
    modelPhase: 8,
    seatable: true,
  },
  {
    type: 'transistor-npn',
    kind: 'part',
    category: 'semiconductor',
    refPrefix: 'Q',
    size: { w: 5.2, h: 8 },
    terminals: [t('E', -PITCH, 3), t('B', 0, 3), t('C', PITCH, 3)],
    params: [
      { key: 'model', kind: 'choice', default: '2N3904', choices: ['2N3904', 'BC547'] },
      { key: 'damaged', kind: 'boolean', default: false },
    ],
    modelPhase: 8,
    seatable: true,
  },
  {
    type: 'transistor-pnp',
    kind: 'part',
    category: 'semiconductor',
    refPrefix: 'Q',
    size: { w: 5.2, h: 8 },
    terminals: [t('E', -PITCH, 3), t('B', 0, 3), t('C', PITCH, 3)],
    params: [
      { key: 'model', kind: 'choice', default: '2N3906', choices: ['2N3906', 'BC557'] },
      { key: 'damaged', kind: 'boolean', default: false },
    ],
    modelPhase: 8,
    seatable: true,
  },
  {
    type: 'mosfet-n',
    kind: 'part',
    category: 'semiconductor',
    refPrefix: 'M',
    size: { w: 5.2, h: 8 },
    terminals: [t('S', -PITCH, 3), t('G', 0, 3), t('D', PITCH, 3)],
    params: [
      { key: 'model', kind: 'choice', default: '2N7000', choices: ['2N7000', 'BS170'] },
      { key: 'damaged', kind: 'boolean', default: false },
    ],
    modelPhase: 8,
    seatable: true,
  },
  {
    type: 'regulator',
    kind: 'part',
    category: 'ic',
    refPrefix: 'U',
    size: { w: 5.2, h: 8 },
    terminals: [t('IN', -PITCH, 3), t('COM', 0, 3), t('OUT', PITCH, 3)],
    params: [{ key: 'model', kind: 'choice', default: '7805', choices: ['7805', '7812'] }],
    modelPhase: 8,
    seatable: true,
  },
  {
    type: 'ic-dip8',
    kind: 'part',
    category: 'ic',
    refPrefix: 'U',
    size: { w: 10, h: 8.8 },
    terminals: dip(8),
    params: [
      {
        key: 'device',
        kind: 'choice',
        default: 'generic',
        choices: ['generic', 'LM741', 'LM358', 'NE555'],
      },
      // What a 555's flip-flop holds, kept with the bench like what a counter has counted (components/latch.ts).
      number('state', '', 0, 0, 3),
      number('clock', '', 0, 0, 31),
    ],
    modelPhase: 8,
    seatable: true,
  },
  {
    type: 'ic-dip14',
    kind: 'part',
    category: 'ic',
    refPrefix: 'U',
    size: { w: 18, h: 8.8 },
    terminals: dip(14),
    params: [
      {
        key: 'device',
        kind: 'choice',
        default: 'generic',
        choices: ['generic', ...LOGIC_DEVICE_NAMES_14, 'LM324'],
      },
      // What a flip-flop or a counter remembers, kept here so that it is saved with the bench (logic.ts).
      { key: 'state', kind: 'number', unit: '', default: 0, min: 0, max: 1_073_741_823 },
      { key: 'clock', kind: 'number', unit: '', default: 0, min: 0, max: 31 },
    ],
    modelPhase: 8,
    seatable: true,
  },
  {
    type: 'switch',
    kind: 'part',
    category: 'electromechanical',
    refPrefix: 'SW',
    size: { w: 12, h: 10 },
    terminals: [t('1', -PITCH, 4), t('2', PITCH, 4)],
    params: [{ key: 'closed', kind: 'boolean', default: false }],
    modelPhase: 5,
    seatable: true,
  },
  {
    type: 'push-button',
    kind: 'part',
    category: 'electromechanical',
    refPrefix: 'SW',
    size: { w: 6.4, h: 9.4 },
    terminals: [
      t('1', -PITCH, -1.5 * PITCH),
      t('2', PITCH, -1.5 * PITCH),
      t('3', -PITCH, 1.5 * PITCH),
      t('4', PITCH, 1.5 * PITCH),
    ],
    params: [{ key: 'pressed', kind: 'boolean', default: false }],
    modelPhase: 5,
    seatable: true,
  },
  {
    type: 'battery-9v',
    kind: 'part',
    category: 'source',
    refPrefix: 'BT',
    size: { w: 26.5, h: 48.5 },
    terminals: [t('+', -6.35, -26), t('-', 6.35, -26)],
    params: [number('voltage', 'V', 9, 0, 12)],
    modelPhase: 4,
    seatable: false,
  },
  {
    type: 'psu',
    kind: 'instrument',
    category: 'instrument',
    refPrefix: 'PSU',
    size: { w: 230, h: 105 },
    terminals: [t('POS', 70, 35), t('NEG', 90, 35), earthJack('EARTH', 50, 35)],
    params: [
      { key: 'power', kind: 'boolean', default: false },
      { key: 'output', kind: 'boolean', default: false },
      { key: 'protect', kind: 'boolean', default: false },
      { key: 'tripped', kind: 'boolean', default: false },
      number('voltage', 'V', 5, 0, PSU_SPEC.maxVoltage),
      number('currentLimit', 'A', 1, 0, PSU_SPEC.maxCurrent),
    ],
    modelPhase: 4,
    seatable: false,
  },
  {
    type: 'dmm',
    kind: 'instrument',
    category: 'instrument',
    refPrefix: 'DMM',
    size: { w: 90, h: 175 },
    terminals: [t('10A', -17, 52), t('MA', 17, 52), t('COM', -17, 76), t('VOHM', 17, 76)],
    params: [
      { key: 'mode', kind: 'choice', default: 'vdc', choices: DMM_MODES },
      { key: 'range', kind: 'choice', default: 'auto', choices: DMM_RANGE_CHOICES },
      { key: 'fuseMa', kind: 'choice', default: 'ok', choices: FUSE_STATES },
      { key: 'fuseA', kind: 'choice', default: 'ok', choices: FUSE_STATES },
    ],
    modelPhase: 4,
    seatable: false,
  },
  {
    type: 'scope',
    kind: 'instrument',
    category: 'instrument',
    refPrefix: 'OSC',
    size: { w: 310, h: 165 },
    // Each channel has its signal input (the probe tip) and its ground clip. The clips are on the chassis.
    terminals: [
      t('CH1', 82, 36),
      earthJack('CH1G', 82, 62),
      t('CH2', 122, 36),
      earthJack('CH2G', 122, 62),
    ],
    params: [
      { key: 'run', kind: 'boolean', default: true },
      { key: 'ch1On', kind: 'boolean', default: true },
      number('ch1Scale', 'V', 1, 1e-3, 100),
      number('ch1Position', 'div', 0, -4, 4),
      { key: 'ch1Coupling', kind: 'choice', default: 'dc', choices: SCOPE_COUPLINGS },
      { key: 'ch1Probe', kind: 'choice', default: '1x', choices: SCOPE_PROBES },
      { key: 'ch2On', kind: 'boolean', default: false },
      number('ch2Scale', 'V', 1, 1e-3, 100),
      number('ch2Position', 'div', 0, -4, 4),
      { key: 'ch2Coupling', kind: 'choice', default: 'dc', choices: SCOPE_COUPLINGS },
      { key: 'ch2Probe', kind: 'choice', default: '1x', choices: SCOPE_PROBES },
      number('timeDiv', 's', 1e-3, 1e-7, 1),
      number('hPosition', 'div', 0, -5, 5),
      { key: 'trigSource', kind: 'choice', default: 'ch1', choices: SCOPE_CHANNELS },
      { key: 'trigSlope', kind: 'choice', default: 'rising', choices: SCOPE_SLOPES },
      number('trigLevel', 'V', 0, -1000, 1000),
      { key: 'trigMode', kind: 'choice', default: 'auto', choices: SCOPE_TRIGGER_MODES },
      { key: 'persistence', kind: 'choice', default: 'off', choices: SCOPE_PERSISTENCE },
      { key: 'startup', kind: 'choice', default: 'steady', choices: SCOPE_STARTUPS },
      { key: 'cursors', kind: 'boolean', default: false },
      { key: 'cursorSource', kind: 'choice', default: 'ch1', choices: SCOPE_CHANNELS },
      number('cursorA', 'div', 3, 0, 10),
      number('cursorB', 'div', 7, 0, 10),
    ],
    modelPhase: 7,
    seatable: false,
  },
  {
    type: 'fgen',
    kind: 'instrument',
    category: 'instrument',
    refPrefix: 'FG',
    size: { w: 250, h: 110 },
    // The BNC shell is the chassis: the OUT return is always the earth of the bench, and GND is a jack on it.
    terminals: [t('OUT', 90, 38), earthJack('GND', 60, 38)],
    params: [
      { key: 'output', kind: 'boolean', default: false },
      { key: 'shape', kind: 'choice', default: 'sine', choices: FGEN_SHAPES },
      number('frequency', 'Hz', 1000, 1, 5e6),
      number('amplitude', 'V', 1, 0, 5),
      number('offset', 'V', 0, -5, 5),
      number('duty', '%', 50, 5, 95),
      { key: 'load', kind: 'choice', default: 'highz', choices: FGEN_LOADS },
      { key: 'outputImpedance', kind: 'choice', default: '50', choices: FGEN_IMPEDANCES },
    ],
    modelPhase: 7,
    seatable: false,
  },
];

const ALL_DEFS: readonly ObjectDef[] = [...DEFS, ...EXTRA_DEFS];
const BY_TYPE = new Map<string, ObjectDef>(ALL_DEFS.map((d) => [d.type, d]));

export const CATALOGUE: readonly ObjectDef[] = ALL_DEFS;

export function objectDef(type: string): ObjectDef | undefined {
  return BY_TYPE.get(type);
}

export function isPartType(type: string): type is PartType {
  return (PART_TYPES as readonly string[]).includes(type);
}

export function isInstrumentType(type: string): type is InstrumentType {
  return (INSTRUMENT_TYPES as readonly string[]).includes(type);
}

/** The default value of every editable property of a type. */
export function defaultParams(def: ObjectDef): Record<string, number | string | boolean> {
  return Object.fromEntries(def.params.map((p) => [p.key, p.default]));
}

/** Check a property value against its definition. Returns the value to store, or undefined when it is not valid. */
export function checkParam(
  def: ObjectDef,
  key: string,
  value: unknown,
): number | string | boolean | undefined {
  const param = def.params.find((p) => p.key === key);
  if (param === undefined) return undefined;
  switch (param.kind) {
    case 'number':
      return typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= param.min &&
        value <= param.max
        ? value
        : undefined;
    case 'boolean':
      return typeof value === 'boolean' ? value : undefined;
    case 'choice':
      return typeof value === 'string' && param.choices.includes(value) ? value : undefined;
  }
}

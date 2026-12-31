import type { AlignHow, Category, ObjectType, WireColour } from '@eee/lab-core';
import type { Experiment } from '@eee/lab-experiments';
import type { MessageKey } from '../../i18n';

/**
 * The words for what is in the catalogue. `Record<ObjectType, ...>` makes the compiler refuse a part that has no name,
 * so a part cannot be added to the catalogue and reach the screen untranslated.
 */

export const OBJECT_NAME: Record<ObjectType, MessageKey> = {
  resistor: 'vlab.part.resistor',
  potentiometer: 'vlab.part.potentiometer',
  capacitor: 'vlab.part.capacitor',
  'capacitor-electrolytic': 'vlab.part.capacitorElectrolytic',
  inductor: 'vlab.part.inductor',
  diode: 'vlab.part.diode',
  zener: 'vlab.part.zener',
  led: 'vlab.part.led',
  'transistor-npn': 'vlab.part.transistorNpn',
  'transistor-pnp': 'vlab.part.transistorPnp',
  'mosfet-n': 'vlab.part.mosfetN',
  regulator: 'vlab.part.regulator',
  'ic-dip8': 'vlab.part.icDip8',
  'ic-dip14': 'vlab.part.icDip14',
  switch: 'vlab.part.switch',
  'push-button': 'vlab.part.pushButton',
  'battery-9v': 'vlab.part.battery9v',
  rheostat: 'vlab.part.rheostat',
  transformer: 'vlab.part.transformer',
  fuse: 'vlab.part.fuse',
  relay: 'vlab.part.relay',
  photodiode: 'vlab.part.photodiode',
  'bridge-rectifier': 'vlab.part.bridgeRectifier',
  'mosfet-p': 'vlab.part.mosfetP',
  scr: 'vlab.part.scr',
  triac: 'vlab.part.triac',
  optocoupler: 'vlab.part.optocoupler',
  'regulator-neg': 'vlab.part.regulatorNeg',
  'ic-dip16': 'vlab.part.icDip16',
  'switch-spdt': 'vlab.part.switchSpdt',
  'seven-segment': 'vlab.part.sevenSegment',
  'logic-probe': 'vlab.part.logicProbe',
  'logic-indicator': 'vlab.part.logicIndicator',
  'clock-source': 'vlab.part.clockSource',
  psu: 'vlab.part.psu',
  dmm: 'vlab.part.dmm',
  scope: 'vlab.part.scope',
  fgen: 'vlab.part.fgen',
  avm: 'vlab.part.avm',
  aam: 'vlab.part.aam',
  lcr: 'vlab.part.lcr',
  la: 'vlab.part.la',
};

export const CATEGORY_NAME: Record<Category, MessageKey> = {
  passive: 'vlab.category.passive',
  semiconductor: 'vlab.category.semiconductor',
  ic: 'vlab.category.ic',
  electromechanical: 'vlab.category.electromechanical',
  source: 'vlab.category.source',
  instrument: 'vlab.category.instrument',
};

export const CATEGORY_ORDER: readonly Category[] = [
  'instrument',
  'passive',
  'semiconductor',
  'ic',
  'electromechanical',
  'source',
];

/** Property names. A property the catalogue adds without a name here is shown by its key, never hidden. */
export const PARAM_NAME: Record<string, MessageKey> = {
  resistance: 'vlab.param.resistance',
  tolerance: 'vlab.param.tolerance',
  position: 'vlab.param.position',
  capacitance: 'vlab.param.capacitance',
  voltageRating: 'vlab.param.voltageRating',
  inductance: 'vlab.param.inductance',
  colour: 'vlab.param.colour',
  model: 'vlab.param.model',
  device: 'vlab.param.device',
  state: 'vlab.param.state',
  clock: 'vlab.param.clock',
  rating: 'vlab.param.rating',
  turnsRatio: 'vlab.param.turnsRatio',
  primaryInductance: 'vlab.param.primaryInductance',
  coupling: 'vlab.param.coupling',
  primaryResistance: 'vlab.param.primaryResistance',
  secondaryResistance: 'vlab.param.secondaryResistance',
  coil: 'vlab.param.coil',
  irradiance: 'vlab.param.irradiance',
  ctr: 'vlab.param.ctr',
  common: 'vlab.param.common',
  pressed: 'vlab.param.pressed',
  throw: 'vlab.param.throw',
  level: 'vlab.param.level',
  closed: 'vlab.param.closed',
  breakdownVoltage: 'vlab.param.breakdownVoltage',
  damaged: 'vlab.param.damaged',
  voltage: 'vlab.param.voltage',
  power: 'vlab.param.power',
  output: 'vlab.param.output',
  protect: 'vlab.param.protect',
  tripped: 'vlab.param.tripped',
  currentLimit: 'vlab.param.currentLimit',
  mode: 'vlab.param.mode',
  range: 'vlab.param.range',
  fuseMa: 'vlab.param.fuseMa',
  fuseA: 'vlab.param.fuseA',
  shape: 'vlab.param.shape',
  frequency: 'vlab.param.frequency',
  amplitude: 'vlab.param.amplitude',
  offset: 'vlab.param.offset',
  duty: 'vlab.param.duty',
  load: 'vlab.param.load',
  outputImpedance: 'vlab.param.outputImpedance',
  persistence: 'vlab.scope.persistence',
  sensitivity: 'vlab.param.sensitivity',
  function: 'vlab.param.lcrFunction',
  circuit: 'vlab.param.circuit',
  lowThreshold: 'vlab.param.lowThreshold',
  highThreshold: 'vlab.param.highThreshold',
  trigChannel: 'vlab.param.trigChannel',
  run: 'vlab.scope.run',
  ch1On: 'vlab.scope.on',
  ch2On: 'vlab.scope.on',
  ch1Scale: 'vlab.scope.scale',
  ch2Scale: 'vlab.scope.scale',
  ch1Position: 'vlab.scope.position',
  ch2Position: 'vlab.scope.position',
  ch1Coupling: 'vlab.scope.coupling',
  ch2Coupling: 'vlab.scope.coupling',
  ch1Probe: 'vlab.scope.probe',
  ch2Probe: 'vlab.scope.probe',
  timeDiv: 'vlab.scope.timeDiv',
  hPosition: 'vlab.scope.hPosition',
  trigSource: 'vlab.scope.trigSource',
  trigSlope: 'vlab.scope.trigSlope',
  trigLevel: 'vlab.scope.trigLevel',
  trigMode: 'vlab.scope.trigMode',
  cursors: 'vlab.scope.cursors',
  cursorSource: 'vlab.scope.cursorSource',
  cursorA: 'vlab.scope.cursorA',
  cursorB: 'vlab.scope.cursorB',
};

export const CHOICE_NAME: Record<string, MessageKey> = {
  red: 'vlab.choice.red',
  green: 'vlab.choice.green',
  yellow: 'vlab.choice.yellow',
  blue: 'vlab.choice.blue',
  white: 'vlab.choice.white',
  generic: 'vlab.choice.generic',
  cathode: 'vlab.choice.cathode',
  anode: 'vlab.choice.anode',
};

export const BOARD_NAME: Record<string, MessageKey> = {
  'bb-830': 'vlab.board.bb830',
  'bb-830-split': 'vlab.board.bb830Split',
  'bb-400': 'vlab.board.bb400',
  'bb-170': 'vlab.board.bb170',
};

export const ALIGN_LABEL: Record<AlignHow, MessageKey> = {
  left: 'vlab.align.left',
  right: 'vlab.align.right',
  top: 'vlab.align.top',
  bottom: 'vlab.align.bottom',
  'centre-x': 'vlab.align.centreX',
  'centre-y': 'vlab.align.centreY',
  'spread-x': 'vlab.align.spreadX',
  'spread-y': 'vlab.align.spreadY',
};

export const WIRE_COLOUR_LABEL: Record<WireColour, MessageKey> = {
  red: 'vlab.wire.colour.red',
  black: 'vlab.wire.colour.black',
  yellow: 'vlab.wire.colour.yellow',
  green: 'vlab.wire.colour.green',
  blue: 'vlab.wire.colour.blue',
  white: 'vlab.wire.colour.white',
};

/** The colour of a wire as a word, for choosing one in a list. */
export const WIRE_COLOUR_WORD: Record<WireColour, MessageKey> = {
  red: 'vlab.choice.red',
  black: 'vlab.choice.black',
  yellow: 'vlab.choice.yellow',
  green: 'vlab.choice.green',
  blue: 'vlab.choice.blue',
  white: 'vlab.choice.white',
};

/** The names of the groups that experiments are listed in. */
export const EXPERIMENT_GROUP_NAME: Record<Experiment['group'], MessageKey> = {
  basic: 'vlab.exp.group.basic',
  theorems: 'vlab.exp.group.theorems',
  ac: 'vlab.exp.group.ac',
  electronics: 'vlab.exp.group.electronics',
  digital: 'vlab.exp.group.digital',
};

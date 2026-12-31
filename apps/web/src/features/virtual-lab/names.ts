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
  psu: 'vlab.part.psu',
  dmm: 'vlab.part.dmm',
  scope: 'vlab.part.scope',
  fgen: 'vlab.part.fgen',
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

/**
 * What each lead of a part is for, as the data sheet of the part gives it. The leads of a package with many pins are
 * named by their numbers and are not listed here: a pin's job depends on the device in the package.
 */
export const PIN_ROLE: Readonly<Record<string, MessageKey>> = {
  'resistor.A': 'vlab.pin.lead',
  'resistor.B': 'vlab.pin.lead',
  'inductor.A': 'vlab.pin.lead',
  'inductor.B': 'vlab.pin.lead',
  'capacitor.A': 'vlab.pin.lead',
  'capacitor.B': 'vlab.pin.lead',
  'capacitor-electrolytic.+': 'vlab.pin.positive',
  'capacitor-electrolytic.-': 'vlab.pin.negative',
  'potentiometer.A': 'vlab.pin.trackEnd',
  'potentiometer.W': 'vlab.pin.wiper',
  'potentiometer.B': 'vlab.pin.trackEnd',
  'diode.A': 'vlab.pin.anode',
  'diode.K': 'vlab.pin.cathode',
  'zener.A': 'vlab.pin.anode',
  'zener.K': 'vlab.pin.cathode',
  'led.A': 'vlab.pin.anode',
  'led.K': 'vlab.pin.cathode',
  'transistor-npn.E': 'vlab.pin.emitter',
  'transistor-npn.B': 'vlab.pin.base',
  'transistor-npn.C': 'vlab.pin.collector',
  'transistor-pnp.E': 'vlab.pin.emitter',
  'transistor-pnp.B': 'vlab.pin.base',
  'transistor-pnp.C': 'vlab.pin.collector',
  'mosfet-n.S': 'vlab.pin.source',
  'mosfet-n.G': 'vlab.pin.gate',
  'mosfet-n.D': 'vlab.pin.drain',
  'regulator.IN': 'vlab.pin.input',
  'regulator.COM': 'vlab.pin.common',
  'regulator.OUT': 'vlab.pin.output',
  'switch.1': 'vlab.pin.contact',
  'switch.2': 'vlab.pin.contact',
  'battery-9v.+': 'vlab.pin.positive',
  'battery-9v.-': 'vlab.pin.negative',
};

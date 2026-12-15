import type { Category, ObjectType } from '@eee/lab-core';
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
  led: 'vlab.part.led',
  'transistor-npn': 'vlab.part.transistorNpn',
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
  closed: 'vlab.param.closed',
  voltage: 'vlab.param.voltage',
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

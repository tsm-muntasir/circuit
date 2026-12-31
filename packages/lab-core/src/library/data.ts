import { NEW_CELLS } from '../digital/cells.ts';
import type { CellSpec } from '../digital/cells.ts';
import type {
  Completeness,
  Fidelity,
  Figure,
  LibraryEntry,
  LibraryGroup,
  PinSpec,
} from './types.ts';

/*
 * The entries of the component library. The figures are the typical or the limiting ones of the data sheet of the part named
 * in each entry, as the author knows them: they were not re-read from the manufacturers' documents in Phase 4, which is said
 * in docs/COMPONENT_LIBRARY.md. The models are made from them, and the tests check the models against them, or against a
 * hand calculation, and not against the model's own output.
 */

const pin = (terminal: string, name: string, fn: string, no?: string): PinSpec =>
  no === undefined ? { terminal, name, function: fn } : { terminal, pin: no, name, function: fn };

/** Pins of a package whose terminals are its pin numbers: `[number, name, function]`. */
const numbered = (list: readonly (readonly [string, string, string])[]): PinSpec[] =>
  list.map(([n, name, fn]) => ({ terminal: n, pin: n, name, function: fn }));

const fig = (label: string, value: string): Figure => ({ label, value });

/** The Designer's element type for the parts that it has a schematic symbol for. */
const SYMBOLS: Readonly<Record<string, string>> = {
  resistor: 'resistor',
  capacitor: 'capacitor',
  'capacitor-electrolytic': 'capacitor',
  inductor: 'inductor',
  transformer: 'coupled_inductors',
  'transformer-ct': 'coupled_inductors',
  switch: 'switch',
  'switch-spdt': 'switch',
  relay: 'relay',
  diode: 'diode',
  zener: 'zener',
  led: 'led',
  'logic-indicator': 'led',
  'transistor-npn': 'bjt_npn',
  'transistor-pnp': 'bjt_pnp',
  'mosfet-n': 'mosfet_n',
  'mosfet-p': 'mosfet_p',
  'battery-9v': 'dc_voltage',
  psu: 'dc_voltage',
  fgen: 'ac_voltage',
  'clock-source': 'ac_voltage',
};

interface Spec {
  id: string;
  name: string;
  group: LibraryGroup;
  tags?: readonly string[];
  type: LibraryEntry['type'];
  preset?: LibraryEntry['preset'];
  summary: string;
  package: string;
  pins: readonly PinSpec[];
  limits: readonly Figure[];
  failure?: string;
  fidelity: Fidelity;
  model: string;
  simplifications?: readonly string[];
  unsupported?: readonly string[];
  reference: string;
  figures: readonly Figure[];
  gap?: string;
}

function entry(s: Spec): LibraryEntry {
  const completeness: Completeness = s.gap === undefined ? 'complete' : 'partial';
  return {
    id: s.id,
    name: s.name,
    group: s.group,
    tags: s.tags ?? [],
    type: s.type,
    preset: s.preset ?? {},
    summary: s.summary,
    symbol: SYMBOLS[s.type] ?? null,
    package: s.package,
    pins: s.pins,
    limits: s.limits,
    failure:
      s.failure === undefined
        ? { supported: false, text: 'Not modelled: the part does not fail on the bench.' }
        : { supported: true, text: s.failure },
    model: {
      fidelity: s.fidelity,
      summary: s.model,
      simplifications: s.simplifications ?? [],
      unsupported: s.unsupported ?? [],
    },
    datasheet: { reference: s.reference, figures: s.figures },
    completeness,
    ...(s.gap === undefined ? {} : { gap: s.gap }),
  };
}

const OPENS = 'Opens (fails as an open circuit) when stressed to twice its rating, and stays open.';

// ---------------------------------------------------------------------------------------------------------------
// Passive

const passive: LibraryEntry[] = [
  entry({
    id: 'resistor',
    name: 'Resistor',
    group: 'passive',
    tags: ['carbon film', 'fixed resistor', 'ohm'],
    type: 'resistor',
    summary: 'A fixed resistor, 1 ohm to 1 gigaohm, with a tolerance.',
    package: 'axial, 0.4 inch',
    pins: [
      pin('A', 'End A', 'One end. A resistor has no polarity.'),
      pin('B', 'End B', 'The other end.'),
    ],
    limits: [fig('Power', '0.25 W continuous'), fig('Tolerance', '5 % unless set')],
    failure: OPENS,
    fidelity: 'ideal',
    model:
      'The resistance set, multiplied by a fixed factor within the tolerance when the bench samples tolerances.',
    simplifications: [
      'No temperature coefficient, noise, voltage coefficient or parasitic inductance.',
    ],
    reference: 'Generic 1/4 W carbon film resistor',
    figures: [fig('Rating', '0.25 W'), fig('Colour code', 'from the value')],
  }),
  entry({
    id: 'potentiometer',
    name: 'Potentiometer',
    group: 'passive',
    tags: ['pot', 'variable resistor', 'trimmer', 'divider'],
    type: 'potentiometer',
    summary: 'A three-terminal variable resistor: a track and a wiper.',
    package: 'radial, 3 pins in a row',
    pins: [
      pin('A', 'End A', 'One end of the track.', '1'),
      pin('W', 'Wiper', 'The moving contact.', '2'),
      pin('B', 'End B', 'The other end of the track.', '3'),
    ],
    limits: [fig('Resistance', '1 ohm to 100 megaohm'), fig('Power', 'not limited on the bench')],
    fidelity: 'ideal',
    model:
      'Two resistors from the wiper to the ends in the ratio of the wiper position. At an end of its travel the wiper is a wire to that end.',
    simplifications: ['A linear taper only. No contact resistance or wiper current limit.'],
    reference: 'Generic linear 3-pin potentiometer',
    figures: [fig('Taper', 'linear'), fig('Position', '0 to 100 %')],
  }),
  entry({
    id: 'rheostat',
    name: 'Variable resistor (rheostat)',
    group: 'passive',
    tags: ['rheostat', 'variable resistor', 'trimmer', 'preset'],
    type: 'rheostat',
    summary: 'A two-terminal variable resistor: one end of the track and the wiper.',
    package: 'radial, 2 pins',
    pins: [
      pin('A', 'End A', 'One end of the track.'),
      pin('W', 'Wiper', 'The wiper; the other end is not brought out.'),
    ],
    limits: [fig('Resistance', '1 ohm to 100 megaohm'), fig('Power', '0.5 W')],
    failure: 'Opens when the power in it is twice 0.5 W, and stays open.',
    fidelity: 'ideal',
    model: 'A resistor of the set resistance times the wiper position. At zero it is a wire.',
    simplifications: ['Linear taper. No contact resistance.'],
    reference: 'Generic 0.5 W trimmer wired as a rheostat',
    figures: [fig('Rating', '0.5 W'), fig('Taper', 'linear')],
  }),
  entry({
    id: 'capacitor',
    name: 'Ceramic capacitor',
    group: 'passive',
    tags: ['capacitance', 'farad', 'decoupling'],
    type: 'capacitor',
    summary: 'A non-polarised capacitor, 1 pF to 10 mF.',
    package: 'radial, 0.1 inch',
    pins: [pin('A', 'Lead A', 'Either lead. No polarity.'), pin('B', 'Lead B', 'The other lead.')],
    limits: [fig('Voltage', 'not enforced on the bench')],
    fidelity: 'ideal',
    model: 'An ideal capacitor in the time and phasor solves, and an open circuit in the DC solve.',
    simplifications: ['No leakage, ESR, ESL, dielectric absorption or voltage coefficient.'],
    reference: 'Generic class 2 ceramic capacitor',
    figures: [fig('Range', '1 pF to 10 mF')],
  }),
  entry({
    id: 'capacitor-electrolytic',
    name: 'Electrolytic capacitor',
    group: 'passive',
    tags: ['polarised', 'capacitance', 'smoothing', 'reservoir'],
    type: 'capacitor-electrolytic',
    summary: 'A polarised capacitor, 0.1 uF to 1 F, with a voltage rating.',
    package: 'radial, 2 pins, the minus marked',
    pins: [
      pin('+', 'Positive', 'Must be the more positive lead.'),
      pin('-', 'Negative', 'The marked lead.'),
    ],
    limits: [fig('Voltage rating', 'set in the properties: 1 to 450 V')],
    fidelity: 'ideal',
    model: 'The same as the ceramic capacitor.',
    simplifications: ['No ESR or leakage.'],
    unsupported: ['Reverse voltage and over-voltage are not detected, and do not damage it.'],
    reference: 'Generic aluminium electrolytic capacitor',
    figures: [fig('Polarity', 'plus on the longer lead')],
    gap: 'The voltage rating and the polarity are labels: a reverse or excessive voltage is not detected.',
  }),
  entry({
    id: 'inductor',
    name: 'Inductor',
    group: 'passive',
    tags: ['coil', 'choke', 'henry'],
    type: 'inductor',
    summary: 'An inductor, 1 nH to 10 H.',
    package: 'axial',
    pins: [pin('A', 'End A', 'One end.'), pin('B', 'End B', 'The other end.')],
    limits: [fig('Current', 'not enforced on the bench')],
    fidelity: 'ideal',
    model: 'An ideal inductor: a short in the DC solve, jwL in the phasor solve.',
    simplifications: ['No winding resistance, core saturation or self-resonance.'],
    reference: 'Generic axial inductor',
    figures: [fig('Range', '1 nH to 10 H')],
  }),
  ...[
    ['transformer-step-down', 'Transformer 2:1 (step down)', 2, 'a mains-style step-down'],
    ['transformer-isolation', 'Transformer 1:1 (isolation)', 1, 'an isolating transformer'],
    ['transformer-step-up', 'Transformer 1:2 (step up)', 0.5, 'a step-up'],
  ].map(([id, name, ratio, what]) =>
    entry({
      id: String(id),
      name: String(name),
      group: 'passive',
      tags: ['transformer', 'turns ratio', 'winding', 'coupled inductors'],
      type: 'transformer',
      preset: { turnsRatio: Number(ratio) },
      summary: `Two coupled windings: ${String(what)}. Primary on the top row, secondary on the bottom.`,
      package: '4 pins, 2 x 2',
      pins: [
        pin('P1', 'Primary, dot', 'Start of the primary winding (dotted).', '1'),
        pin('P2', 'Primary', 'End of the primary winding.', '2'),
        pin('S1', 'Secondary, dot', 'Start of the secondary winding (dotted).', '3'),
        pin('S2', 'Secondary', 'End of the secondary winding.', '4'),
      ],
      limits: [
        fig('Frequency', 'above about 5 x R / (2 pi L): the winding resistance dominates below'),
      ],
      fidelity: 'ideal',
      model:
        'Two coupled inductors (the secondary inductance is the primary over the ratio squared, coupling 0.98) with the resistance of each winding in series, and 1 gigaohm between the windings.',
      simplifications: [
        'No core saturation, core loss, leakage capacitance or winding capacitance.',
      ],
      unsupported: ['Power rating and overheating are not modelled.'],
      reference: 'Generic small-signal audio / mains transformer',
      figures: [
        fig('Primary', '0.1 H, 5 ohm'),
        fig('Secondary', '1.25 ohm'),
        fig('Coupling', '0.98'),
      ],
    }),
  ),
  entry({
    id: 'transformer-mains-12',
    name: 'Mains transformer 230 V to 12 V',
    group: 'passive',
    tags: ['transformer', 'mains', 'rectifier', 'step down', '230 V'],
    type: 'transformer',
    preset: {
      turnsRatio: 19.2,
      primaryInductance: 20,
      coupling: 0.995,
      primaryResistance: 60,
      secondaryResistance: 3,
    },
    summary:
      'A small mains transformer: 230 V on the primary, 12 V RMS on the secondary when unloaded. For a half-wave or bridge rectifier.',
    package: '4 pins, 2 x 2',
    pins: [
      pin('P1', 'Primary, dot', 'Start of the primary winding (dotted): live.', '1'),
      pin('P2', 'Primary', 'End of the primary winding: neutral.', '2'),
      pin('S1', 'Secondary, dot', 'Start of the secondary winding (dotted).', '3'),
      pin('S2', 'Secondary', 'End of the secondary winding.', '4'),
    ],
    limits: [
      fig('Primary', '230 V, 50 or 60 Hz'),
      fig('Secondary', '12 V RMS unloaded, 3 ohm winding resistance'),
    ],
    fidelity: 'datasheet-typical',
    model:
      'Two coupled inductors (20 H on the primary, 19.2 turns to one, coupling 0.995) with 60 ohm in the primary and 3 ohm in the secondary. The secondary is isolated: 1 gigaohm to the primary in the DC solve, 10 kilohm in a solve in time.',
    simplifications: [
      'No core saturation, core loss, winding capacitance or temperature rise: the part never overheats.',
      'The 12 V of the secondary is 12 V times the coupling, 11.9 V, with nothing on it, and falls by the winding resistance with a load.',
    ],
    unsupported: ['Power rating and overheating are not modelled.'],
    reference: 'Generic 6 VA 230 V / 12 V transformer',
    figures: [fig('Ratio', '19.2 : 1'), fig('Primary', '20 H, 60 ohm'), fig('Secondary', '3 ohm')],
  }),
  entry({
    id: 'transformer-ct',
    name: 'Mains transformer 230 V, 12-0-12 V (centre tap)',
    group: 'passive',
    tags: ['transformer', 'centre tap', 'center tap', 'mains', 'full wave', 'rectifier'],
    type: 'transformer-ct',
    summary:
      'A mains transformer with a centre tap: two secondary halves of 12 V RMS each, 180 degrees apart, for the full-wave rectifier of two diodes.',
    package: '5 pins',
    pins: [
      pin('P1', 'Primary, dot', 'Start of the primary: live.', '1'),
      pin('P2', 'Primary', 'End of the primary: neutral.', '2'),
      pin('S1', 'Secondary, end 1', 'One end of the secondary.', '3'),
      pin('CT', 'Centre tap', 'The middle of the secondary: the common of the rectifier.', '4'),
      pin('S2', 'Secondary, end 2', 'The other end, in antiphase with S1 about the tap.', '5'),
    ],
    limits: [
      fig('Primary', '230 V, 50 or 60 Hz'),
      fig('Secondary', '12 V RMS each side of the tap, 3 ohm each half'),
    ],
    fidelity: 'datasheet-typical',
    model:
      'Each half of the secondary is coupled to its own copy of the primary, the copies in parallel across the primary pins with twice the primary inductance each. Each half has the primary voltage over the ratio, and draws 1 / ratio of its current from the primary.',
    simplifications: [
      'The two halves are coupled to the primary and not to each other: a current in one half does not induce a voltage in the other beyond what the primary carries.',
      'No core saturation, core loss, winding capacitance or temperature rise.',
    ],
    unsupported: ['Power rating and overheating are not modelled.'],
    reference: 'Generic 12-0-12 V mains transformer',
    figures: [
      fig('Ratio', '19.2 : 1 to each half'),
      fig('Primary', '20 H, 60 ohm'),
      fig('Secondary', '3 ohm each half'),
    ],
  }),
  entry({
    id: 'fuse',
    name: 'Fuse',
    group: 'passive',
    tags: ['fuse', 'protection', 'fast blow', 'overcurrent'],
    type: 'fuse',
    summary: 'A fuse of the current set, 10 mA to 20 A.',
    package: 'axial / 5 x 20 mm in clips',
    pins: [pin('A', 'End A', 'One end.'), pin('B', 'End B', 'The other end.')],
    limits: [fig('Rating', 'set in the properties'), fig('Opens', 'at 2 x the rating')],
    failure: 'Opens at twice its rating and stays open (the bench shows it as a failed part).',
    fidelity: 'datasheet-typical',
    model:
      'A resistor of 0.12 ohm per ampere of the rating (a 0.5 A fuse is 0.24 ohm), that opens at twice the rating.',
    simplifications: ['A DC steady state: no I2t, no time-current curve, no breaking capacity.'],
    unsupported: ['A fuse does not blow at 1.5 x its rating after some seconds.'],
    reference: 'Generic 5 x 20 mm fast-acting fuse (UL 248-14 opens within 2 minutes at 200 %)',
    figures: [fig('Cold resistance', '~0.12 ohm per ampere'), fig('Opens', '200 % of rating')],
  }),
  entry({
    id: 'switch',
    name: 'Toggle switch (SPST)',
    group: 'electromechanical',
    tags: ['switch', 'spst', 'on off', 'toggle'],
    type: 'switch',
    summary: 'A single-pole single-throw switch, open or closed.',
    package: '2 pins',
    pins: [
      pin('1', 'Terminal 1', 'One contact.', '1'),
      pin('2', 'Terminal 2', 'The other contact.', '2'),
    ],
    limits: [fig('Contact rating', 'not enforced on the bench')],
    fidelity: 'ideal',
    model: 'A short when closed, an open circuit when open.',
    simplifications: ['No contact resistance, bounce or arcing.'],
    reference: 'Generic SPST toggle switch',
    figures: [fig('Contact', 'ideal')],
  }),
  entry({
    id: 'switch-spdt',
    name: 'Slide switch (SPDT)',
    group: 'electromechanical',
    tags: ['switch', 'spdt', 'changeover', 'slide'],
    type: 'switch-spdt',
    summary: 'A single-pole double-throw switch: the common to throw A or to throw B.',
    package: '3 pins in a row, common in the middle',
    pins: [
      pin('A', 'Throw A', 'Joined to the common when the switch is at A.', '1'),
      pin('COM', 'Common', 'The moving contact.', '2'),
      pin('B', 'Throw B', 'Joined to the common when the switch is at B.', '3'),
    ],
    limits: [fig('Contact rating', 'not enforced on the bench')],
    fidelity: 'ideal',
    model:
      'A short from the common to the throw the position names, and nothing to the other. Break before make.',
    simplifications: ['No contact resistance or bounce.'],
    reference: 'Generic SPDT slide switch (SS-12D00 style)',
    figures: [fig('Contact', 'ideal, break before make')],
  }),
  entry({
    id: 'push-button',
    name: 'Push button',
    group: 'electromechanical',
    tags: ['tact switch', 'momentary', 'button', 'normally open'],
    type: 'push-button',
    summary: 'A normally open tact switch with four pins, two to a side.',
    package: '4 pins, 2 x 2 (6 mm tact)',
    pins: [
      pin('1', 'Pin 1', 'Joined to pin 2 inside.', '1'),
      pin('2', 'Pin 2', 'Joined to pin 1 inside.', '2'),
      pin('3', 'Pin 3', 'Joined to pin 4 inside.', '3'),
      pin('4', 'Pin 4', 'Joined to pin 3 inside.', '4'),
    ],
    limits: [fig('Contact rating', '50 mA at 12 V on a typical tact switch; not enforced')],
    fidelity: 'ideal',
    model: 'The two pins of a side are one conductor; pressing joins the two sides.',
    simplifications: ['No bounce or contact resistance.'],
    unsupported: [
      'The button stays pressed until it is set to released: there is no momentary hold.',
    ],
    reference: 'Generic 6 x 6 mm tact switch',
    figures: [fig('Internal connection', '1-2 and 3-4')],
  }),
  ...[
    ['relay-5v', '5 V relay (SPDT)', '5V', 70],
    ['relay-12v', '12 V relay (SPDT)', '12V', 400],
    ['relay-24v', '24 V relay (SPDT)', '24V', 1600],
  ].map(([id, name, coil, ohms]) =>
    entry({
      id: String(id),
      name: String(name),
      group: 'electromechanical',
      tags: ['relay', 'coil', 'contact', 'songle', 'srd', 'spdt'],
      type: 'relay',
      preset: { coil: String(coil) },
      summary: `A ${String(coil)} electromagnetic relay with one changeover contact.`,
      package: '5 pins, 2 rows',
      pins: [
        pin('COIL1', 'Coil 1', 'One end of the coil. The coil has no polarity.', '1'),
        pin('COIL2', 'Coil 2', 'The other end of the coil.', '2'),
        pin('COM', 'Common', 'The moving contact.', '3'),
        pin('NO', 'Normally open', 'Joined to the common when the coil is energised.', '4'),
        pin('NC', 'Normally closed', 'Joined to the common when the coil is not energised.', '5'),
      ],
      limits: [
        fig('Coil resistance', `${String(ohms)} ohm`),
        fig('Pull-in', '75 % of the coil voltage or less'),
        fig('Release', '10 % of the coil voltage or more'),
        fig('Contact', '10 A at 30 V DC; 0.1 ohm at most'),
      ],
      fidelity: 'datasheet-typical',
      model:
        'The coil is a resistor. The armature pulls in at 75 % of the coil voltage and lets go at 10 %, with hysteresis between, and the contact is 0.1 ohm to the pole it is on.',
      simplifications: [
        'Contact resistance is a fixed 0.1 ohm. The coil is a resistor (no inductance).',
      ],
      unsupported: [
        'Operate and release times, contact bounce, back-EMF of the coil, and the contact current rating are not modelled.',
        'A circuit in which a relay switches its own coil off never settles.',
      ],
      reference: 'Songle SRD-xxVDC-SL-C data sheet',
      figures: [
        fig('Coil', `${String(coil)}, ${String(ohms)} ohm`),
        fig('Pull-in / release', '75 % / 10 %'),
      ],
    }),
  ),
];

// ---------------------------------------------------------------------------------------------------------------
// Semiconductors

const diodePins = [
  pin('A', 'Anode', 'Current flows in here when forward biased.', '2'),
  pin('K', 'Cathode', 'The end with the band.', '1'),
];

const bjtPins = (order: readonly [string, string, string]): PinSpec[] =>
  order.map((t, i) =>
    pin(
      t,
      t === 'E' ? 'Emitter' : t === 'B' ? 'Base' : 'Collector',
      t === 'B'
        ? 'The control input.'
        : t === 'E'
          ? 'The common terminal.'
          : 'The output terminal.',
      String(i + 1),
    ),
  );

const semiconductors: LibraryEntry[] = [
  entry({
    id: 'diode-1n4148',
    name: '1N4148 signal diode',
    group: 'semiconductor',
    tags: ['diode', 'switching', 'rectifier', 'small signal'],
    type: 'diode',
    preset: { model: '1N4148' },
    summary: 'A fast silicon switching diode.',
    package: 'DO-35 axial',
    pins: diodePins,
    limits: [
      fig('Reverse voltage', '100 V'),
      fig('Forward current', '200 mA'),
      fig('Vf', '1 V at 10 mA (max)'),
    ],
    failure: 'Opens when the current is twice 200 mA.',
    fidelity: 'datasheet-typical',
    model:
      'The diode equation with the saturation current, emission coefficient and series resistance fitted to the data sheet forward curve.',
    simplifications: ['No reverse recovery, junction capacitance or reverse leakage.'],
    reference: '1N4148 data sheet (onsemi / Vishay)',
    figures: [fig('Vf', '0.62 V at 5 mA'), fig('Vf max', '1 V at 10 mA'), fig('IF', '200 mA')],
  }),
  entry({
    id: 'diode-1n4007',
    name: '1N4007 rectifier diode',
    group: 'semiconductor',
    tags: ['diode', 'rectifier', 'power', '1 amp'],
    type: 'diode',
    preset: { model: '1N4007' },
    summary: 'A 1 A, 1000 V silicon rectifier.',
    package: 'DO-41 axial',
    pins: diodePins,
    limits: [
      fig('Reverse voltage', '1000 V'),
      fig('Forward current', '1 A'),
      fig('Vf', '1.1 V at 1 A (max)'),
    ],
    failure: 'Opens when the current is twice 1 A.',
    fidelity: 'datasheet-typical',
    model: 'The diode equation fitted to the data sheet: 1.1 V at 1 A at most.',
    simplifications: [
      'The model is lower than a real part at low current: about 0.44 V at 9 mA against 0.65 V.',
      'No reverse recovery or leakage.',
    ],
    reference: '1N4001-1N4007 data sheet (onsemi)',
    figures: [fig('Vf max', '1.1 V at 1 A'), fig('IF(AV)', '1 A'), fig('VRRM', '1000 V')],
  }),
  ...[
    ['zener-3v3', '3.3 V Zener', 3.3],
    ['zener-5v1', '5.1 V Zener', 5.1],
    ['zener-9v1', '9.1 V Zener', 9.1],
  ].map(([id, name, volts]) =>
    entry({
      id: String(id),
      name: String(name),
      group: 'semiconductor',
      tags: ['zener', 'reference', 'regulator', 'breakdown'],
      type: 'zener',
      preset: { breakdownVoltage: Number(volts) },
      summary: `A ${String(volts)} V, 0.5 W Zener diode.`,
      package: 'DO-35 axial',
      pins: [
        pin('A', 'Anode', 'The positive end when used as a regulator is the cathode.'),
        pin('K', 'Cathode', 'The end with the band: goes to the positive supply.'),
      ],
      limits: [fig('Power', '0.5 W'), fig('Breakdown', `${String(volts)} V (the setting)`)],
      failure: 'Opens when the power in it is twice 0.5 W.',
      fidelity: 'datasheet-typical',
      model: 'A silicon diode forward, and a sharp breakdown at the voltage set in reverse.',
      simplifications: [
        'A fixed dynamic resistance; no temperature coefficient, no knee current or noise.',
      ],
      reference: 'BZX55 / 1N5xxx 0.5 W Zener data sheets',
      figures: [fig('Vz', `${String(volts)} V`), fig('Pd', '0.5 W')],
    }),
  ),
  ...[
    ['led', 'LED', 'red', '1.85 V at 20 mA'],
    ['led-green', 'Green LED', 'green', '2.1 V at 20 mA'],
    ['led-yellow', 'Yellow LED', 'yellow', '2.0 V at 20 mA'],
    ['led-blue', 'Blue LED', 'blue', '3.0 V at 20 mA'],
    ['led-white', 'White LED', 'white', '3.1 V at 20 mA'],
  ].map(([id, name, colour, vf]) =>
    entry({
      id: String(id),
      name: String(name),
      group: 'semiconductor',
      tags: ['led', 'light', 'indicator', 'diode', String(colour)],
      type: 'led',
      preset: { colour: String(colour) },
      summary: `A 5 mm ${String(colour)} LED. The drawing lights from the current.`,
      package: '5 mm radial',
      pins: [
        pin('A', 'Anode', 'The longer lead: goes to the positive side.', '1'),
        pin('K', 'Cathode', 'The shorter lead, by the flat of the case.', '2'),
      ],
      limits: [
        fig('Forward current', '25 mA'),
        fig('Vf', String(vf)),
        fig('Reverse voltage', '5 V'),
      ],
      failure: 'Opens when the current is twice 25 mA.',
      fidelity: 'datasheet-typical',
      model:
        'A diode with the forward voltage of the colour at 20 mA, and 5 ohm in series. Brightness is drawn from the current.',
      simplifications: [
        'No luminous intensity in candela, no wavelength, and no reverse breakdown at 5 V.',
      ],
      reference: 'Generic 5 mm LED data sheets',
      figures: [fig('Vf', String(vf)), fig('IF', '20 mA typical')],
    }),
  ),
  entry({
    id: 'photodiode',
    name: 'BPW34 photodiode',
    group: 'semiconductor',
    tags: ['photodiode', 'light sensor', 'optical', 'irradiance', 'bpw34'],
    type: 'photodiode',
    summary: 'A silicon PIN photodiode. The light on it is set as an irradiance.',
    package: 'radial, 2 pins',
    pins: [
      pin('A', 'Anode', 'The positive terminal when it is used as a solar cell.'),
      pin('K', 'Cathode', 'Goes to the positive side when it is reverse biased.'),
    ],
    limits: [
      fig('Reverse voltage', '60 V'),
      fig('Photocurrent', '80 uA at 1 mW/cm2, 950 nm'),
      fig('Dark current', '2 nA typical'),
    ],
    fidelity: 'datasheet-typical',
    model:
      'A diode of 2 nA saturation current and emission coefficient 1.25, with a current source from the cathode to the anode of 80 uA for each mW/cm2.',
    simplifications: [
      'The photocurrent is linear in the light. No spectral response, capacitance (70 pF), response time or dark current growth with voltage.',
    ],
    reference: 'BPW34 data sheet (Vishay)',
    figures: [
      fig('Photocurrent', '80 uA at 1 mW/cm2'),
      fig('Dark current', '2 nA'),
      fig('Open circuit voltage', '0.35 V typical'),
    ],
  }),
  entry({
    id: 'bridge-rectifier',
    name: 'Bridge rectifier (DB107)',
    group: 'semiconductor',
    tags: ['bridge', 'rectifier', 'full wave', 'ac to dc', 'db107'],
    type: 'bridge-rectifier',
    summary: 'Four 1N4007 diodes in one package for full-wave rectification.',
    package: '4-pin in-line',
    pins: [
      pin('AC1', 'AC input 1', 'One AC input.', '1'),
      pin('+', 'DC positive', 'The rectified positive output.', '2'),
      pin('AC2', 'AC input 2', 'The other AC input.', '3'),
      pin('-', 'DC negative', 'The rectified negative output.', '4'),
    ],
    limits: [
      fig('Average current', '1 A'),
      fig('Reverse voltage', '1000 V'),
      fig('Vf', '1.1 V at 1 A per diode'),
    ],
    failure: 'Opens when any diode carries twice 1 A.',
    fidelity: 'datasheet-typical',
    model: 'Four 1N4007 diode models: AC1 and AC2 to the plus, and the minus to each.',
    simplifications: [
      'The order of the pins differs between makers: this order is the one drawn on the part.',
    ],
    reference: 'DB101-DB107 data sheet (Diodes Inc.)',
    figures: [fig('IO', '1 A'), fig('VRRM', '1000 V'), fig('VF', '1.1 V at 1 A')],
    gap: 'The pin order is that of the picture, not checked against one maker: it differs between makers.',
  }),
  ...[
    [
      'bjt-2n3904',
      '2N3904 NPN transistor',
      'transistor-npn',
      '2N3904',
      'NPN',
      ['E', 'B', 'C'],
      'onsemi 2N3904',
      'hFE 100 to 300 at 10 mA',
      undefined,
    ],
    [
      'bjt-bc547',
      'BC547 NPN transistor',
      'transistor-npn',
      'BC547',
      'NPN',
      ['E', 'B', 'C'],
      'BC546-BC548 data sheet',
      'hFE 110 to 800 (400 used)',
      'The real BC547 has its collector on pin 1 and its emitter on pin 3; the bench uses the 2N3904 order, E B C.',
    ],
    [
      'bjt-2n3906',
      '2N3906 PNP transistor',
      'transistor-pnp',
      '2N3906',
      'PNP',
      ['E', 'B', 'C'],
      'onsemi 2N3906',
      'hFE 100 to 300 at 10 mA',
      undefined,
    ],
    [
      'bjt-bc557',
      'BC557 PNP transistor',
      'transistor-pnp',
      'BC557',
      'PNP',
      ['E', 'B', 'C'],
      'BC556-BC558 data sheet',
      'hFE 125 to 800 (250 used)',
      'The real BC557 has its collector on pin 1 and its emitter on pin 3; the bench uses the 2N3906 order, E B C.',
    ],
  ].map(([id, name, type, model, kind, order, ref, gain, gap]) =>
    entry({
      id: String(id),
      name: String(name),
      group: 'semiconductor',
      tags: ['transistor', 'bjt', String(kind).toLowerCase(), 'amplifier', 'switch'],
      type: type as LibraryEntry['type'],
      preset: { model: String(model) },
      summary: `A small-signal ${String(kind)} bipolar transistor.`,
      package: 'TO-92',
      pins: bjtPins(order as [string, string, string]),
      limits: [
        fig('Collector current', '100 to 200 mA'),
        fig('Vce(sat)', '0.2 to 0.3 V'),
        fig('Gain', String(gain)),
      ],
      failure:
        'Opens when the collector current is twice its rating (200 mA, 100 mA for the BC parts).',
      fidelity: 'datasheet-typical',
      model:
        "The engine's Ebers-Moll transistor with the saturation current and the forward gain of the part.",
      simplifications: [
        'No capacitances, no temperature, no noise, and one gain for every current.',
      ],
      reference: `${String(ref)}`,
      figures: [fig('hFE', String(gain)), fig('Package', 'TO-92')],
      ...(gap === undefined ? {} : { gap: String(gap) }),
    }),
  ),
  ...[
    [
      'mosfet-2n7000',
      '2N7000 N-channel MOSFET',
      'mosfet-n',
      '2N7000',
      ['S', 'G', 'D'],
      'Vth 0.8 to 3 V, Rds(on) 5 ohm max',
      undefined,
    ],
    [
      'mosfet-bs170',
      'BS170 N-channel MOSFET',
      'mosfet-n',
      'BS170',
      ['S', 'G', 'D'],
      'Vth 0.8 to 3 V, Rds(on) 5 ohm max',
      'The real BS170 has its drain on pin 1 and its source on pin 3; the bench uses the 2N7000 order, S G D.',
    ],
    [
      'mosfet-bs250',
      'BS250 P-channel MOSFET',
      'mosfet-p',
      'BS250',
      ['S', 'G', 'D'],
      'Vth -1 to -3.5 V, Rds(on) 14 ohm max',
      'The pin order of the BS250 differs between makers and was not checked: the bench uses S, G, D.',
    ],
  ].map(([id, name, type, model, order, figs, gap]) =>
    entry({
      id: String(id),
      name: String(name),
      group: 'semiconductor',
      tags: [
        'mosfet',
        'fet',
        'transistor',
        type === 'mosfet-p' ? 'p-channel' : 'n-channel',
        'switch',
      ],
      type: type as LibraryEntry['type'],
      preset: { model: String(model) },
      summary: `A small-signal enhancement ${type === 'mosfet-p' ? 'P' : 'N'}-channel MOSFET.`,
      package: 'TO-92',
      pins: (order as string[]).map((t, i) =>
        pin(
          t,
          t === 'S' ? 'Source' : t === 'G' ? 'Gate' : 'Drain',
          t === 'G'
            ? 'The control input. No DC current.'
            : t === 'S'
              ? 'The reference terminal.'
              : 'The output terminal.',
          String(i + 1),
        ),
      ),
      limits: [
        fig('Drain current', type === 'mosfet-p' ? '0.23 A continuous' : '0.2 to 0.5 A'),
        fig('Data sheet', String(figs)),
      ],
      failure:
        type === 'mosfet-p'
          ? 'Opens when the drain current is twice 0.23 A.'
          : 'Opens when the drain current is twice its rating.',
      fidelity: 'datasheet-typical',
      model:
        "The engine's square-law MOSFET with the threshold and the transconductance parameter chosen to give the data sheet on-resistance.",
      simplifications: ['No capacitances, body diode, temperature or gate breakdown.'],
      reference: `${String(model)} data sheet`,
      figures: [fig('Typical', String(figs))],
      ...(gap === undefined ? {} : { gap: String(gap) }),
    }),
  ),
  entry({
    id: 'scr-2n5060',
    name: '2N5060 SCR (thyristor)',
    group: 'semiconductor',
    tags: ['scr', 'thyristor', 'latch', 'silicon controlled rectifier'],
    type: 'scr',
    summary: 'A 0.8 A, 30 V sensitive-gate thyristor.',
    package: 'TO-92',
    pins: [
      pin('K', 'Cathode', 'The common terminal.', '1'),
      pin('G', 'Gate', 'A current into the gate fires it.', '2'),
      pin('A', 'Anode', 'Positive for it to conduct.', '3'),
    ],
    limits: [
      fig('On-state current', '0.8 A RMS'),
      fig('IGT', '200 uA max'),
      fig('IH', '5 mA max'),
      fig('VTM', '1.7 V at 1.2 A max'),
    ],
    fidelity: 'datasheet-typical',
    model:
      'Off: 100 megaohm anode to cathode. A gate current of 200 uA fires it; it then conducts, 0.6 V plus a junction plus 0.2 ohm, and stays on until its current is below 5 mA.',
    simplifications: [
      'The data sheet maxima for the gate and holding current are used, so a circuit that fires and holds here does so with every part.',
    ],
    unsupported: [
      'dV/dt and di/dt limits, turn-on and turn-off times, and gate turn-off. It does not fail on overcurrent.',
    ],
    reference: '2N5060 series data sheet (onsemi)',
    figures: [fig('IGT', '200 uA max'), fig('IH', '5 mA max'), fig('VTM', '1.7 V max at 1.2 A')],
  }),
  entry({
    id: 'triac-bt136',
    name: 'BT136 TRIAC',
    group: 'semiconductor',
    tags: ['triac', 'thyristor', 'ac switch', 'latch'],
    type: 'triac',
    summary: 'A 4 A, 600 V TRIAC.',
    package: 'TO-220',
    pins: [
      pin('MT1', 'Main terminal 1', 'The reference of the gate.', '1'),
      pin('MT2', 'Main terminal 2', 'The other main terminal.', '2'),
      pin('G', 'Gate', 'A gate current of either sign fires it.', '3'),
    ],
    limits: [
      fig('On-state current', '4 A RMS'),
      fig('IGT', '11 mA (Q1-Q3), 30 mA (Q4) typical'),
      fig('IH', '6 mA typical'),
      fig('VT', '1.4 V at 5 A'),
    ],
    fidelity: 'datasheet-typical',
    model:
      'Off: 100 megaohm. A gate current of 11 mA fires it (30 mA when MT2 is negative and the gate positive); it conducts both ways, 0.4 V plus a junction plus 0.08 ohm, until its current is below 6 mA.',
    simplifications: [
      'Typical figures of the worst of quadrants I to III. No snubber limits, dV/dt or commutation.',
    ],
    unsupported: [
      'It does not follow an AC cycle: the bench has no time in its latches. It does not fail on overcurrent.',
    ],
    reference: 'BT136 series data sheet (NXP / WeEn)',
    figures: [fig('IGT', '5 to 35 mA'), fig('IH', '6 mA typical'), fig('VT', '1.4 V at 5 A')],
  }),
  entry({
    id: 'optocoupler-pc817',
    name: 'PC817 optocoupler',
    group: 'semiconductor',
    tags: ['optocoupler', 'opto-isolator', 'optoisolator', 'isolation', 'phototransistor'],
    type: 'optocoupler',
    summary:
      'An infrared LED that drives a phototransistor, with no electrical connection between them.',
    package: 'DIP-4',
    pins: [
      pin('A', 'Anode', 'The LED anode.', '1'),
      pin('K', 'Cathode', 'The LED cathode.', '2'),
      pin('E', 'Emitter', 'The phototransistor emitter.', '3'),
      pin('C', 'Collector', 'The phototransistor collector.', '4'),
    ],
    limits: [
      fig('LED current', '50 mA'),
      fig('Vf', '1.2 V at 20 mA (1.4 V max)'),
      fig('CTR', '50 to 600 % at 5 mA, 5 V'),
      fig('Vce(sat)', '0.1 V typical, 0.2 V max'),
      fig('Isolation', '5 kV'),
    ],
    fidelity: 'datasheet-typical',
    model:
      'An infrared LED, and a phototransistor driven by the LED current times the transfer ratio (as a base current of CTR over the transistor gain), so that it saturates. 1 gigaohm joins the two sides in the solver.',
    simplifications: [
      'A constant CTR from the setting. No CTR falling with current, no temperature, no rise and fall times (4 us).',
    ],
    unsupported: ['Isolation voltage, and the damage of exceeding the LED current.'],
    reference: 'PC817 data sheet (Sharp)',
    figures: [fig('CTR', '50 to 600 %'), fig('Vf', '1.2 V at 20 mA'), fig('Vce(sat)', '0.2 V max')],
  }),
];

// ---------------------------------------------------------------------------------------------------------------
// Analog ICs

const opampPins = [
  pin('3', 'IN+', 'The non-inverting input.', '3'),
  pin('2', 'IN-', 'The inverting input.', '2'),
  pin('6', 'OUT', 'The output.', '6'),
  pin('7', 'V+', 'The positive supply.', '7'),
  pin('4', 'V-', 'The negative supply, or ground on a single supply.', '4'),
  pin('1', 'Offset null', 'Not modelled.', '1'),
  pin('5', 'Offset null', 'Not modelled.', '5'),
  pin('8', 'NC', 'Not connected.', '8'),
];

const analog: LibraryEntry[] = [
  entry({
    id: 'lm741',
    name: 'LM741 operational amplifier',
    group: 'analog-ic',
    tags: ['op amp', 'opamp', 'operational amplifier', '741', 'amplifier'],
    type: 'ic-dip8',
    preset: { device: 'LM741' },
    summary: 'The classic general-purpose op-amp, on a split supply.',
    package: 'DIP-8',
    pins: opampPins,
    limits: [
      fig('Supply', '+-5 V to +-18 V'),
      fig('Output swing', 'about 2 V inside the supplies'),
      fig('GBW', '1 MHz'),
      fig('Gain', '200 V/mV typical'),
    ],
    fidelity: 'datasheet-typical',
    model:
      'A macro-model: a controlled source for the gain, a pole at GBW over the gain, a clamp 1.5 V inside each supply, an input and an output resistance, and the quiescent current.',
    simplifications: ['The output swing is 1.5 V inside each supply.'],
    unsupported: [
      'Input offset, bias current, slew rate, output current limit, common-mode range, offset null pins.',
    ],
    reference: 'LM741 data sheet (Texas Instruments)',
    figures: [
      fig('A0', '2e5'),
      fig('GBW', '1 MHz'),
      fig('Rin', '2 Mohm'),
      fig('Rout', '75 ohm'),
      fig('Icc', '1.7 mA'),
    ],
  }),
  entry({
    id: 'lm358',
    name: 'LM358 dual operational amplifier',
    group: 'analog-ic',
    tags: ['op amp', 'opamp', 'dual', 'single supply', 'amplifier'],
    type: 'ic-dip8',
    preset: { device: 'LM358' },
    summary: 'Two op-amps that work from a single supply.',
    package: 'DIP-8',
    pins: [
      pin('1', '1OUT', 'Output of amplifier 1.', '1'),
      pin('2', '1IN-', 'Inverting input of amplifier 1.', '2'),
      pin('3', '1IN+', 'Non-inverting input of amplifier 1.', '3'),
      pin('4', 'GND / V-', 'The negative supply.', '4'),
      pin('5', '2IN+', 'Non-inverting input of amplifier 2.', '5'),
      pin('6', '2IN-', 'Inverting input of amplifier 2.', '6'),
      pin('7', '2OUT', 'Output of amplifier 2.', '7'),
      pin('8', 'V+', 'The positive supply.', '8'),
    ],
    limits: [
      fig('Supply', '3 V to 32 V'),
      fig('Output high', 'V+ less 1.5 V'),
      fig('GBW', '1 MHz'),
    ],
    fidelity: 'datasheet-typical',
    model: 'Two of the LM741 macro-models with the LM358 figures.',
    simplifications: [
      'The output swings 1.5 V inside both supplies; a real LM358 swings to within a few mV of the negative supply.',
    ],
    unsupported: ['Offsets, bias current, slew rate, crossover distortion, output current limit.'],
    reference: 'LM158 / LM258 / LM358 data sheet (Texas Instruments)',
    figures: [fig('A0', '1e5'), fig('GBW', '1 MHz'), fig('Icc', '0.7 mA')],
  }),
  entry({
    id: 'lm324',
    name: 'LM324 quad operational amplifier',
    group: 'analog-ic',
    tags: ['op amp', 'opamp', 'quad', 'single supply', 'amplifier'],
    type: 'ic-dip14',
    preset: { device: 'LM324' },
    summary: 'Four op-amps in one package that work from a single supply.',
    package: 'DIP-14',
    pins: numbered([
      ['1', '1OUT', 'Output of amplifier 1.'],
      ['2', '1IN-', 'Inverting input of amplifier 1.'],
      ['3', '1IN+', 'Non-inverting input of amplifier 1.'],
      ['4', 'V+', 'The positive supply.'],
      ['5', '2IN+', 'Non-inverting input of amplifier 2.'],
      ['6', '2IN-', 'Inverting input of amplifier 2.'],
      ['7', '2OUT', 'Output of amplifier 2.'],
      ['8', '3OUT', 'Output of amplifier 3.'],
      ['9', '3IN-', 'Inverting input of amplifier 3.'],
      ['10', '3IN+', 'Non-inverting input of amplifier 3.'],
      ['11', 'GND / V-', 'The negative supply.'],
      ['12', '4IN+', 'Non-inverting input of amplifier 4.'],
      ['13', '4IN-', 'Inverting input of amplifier 4.'],
      ['14', '4OUT', 'Output of amplifier 4.'],
    ]),
    limits: [
      fig('Supply', '3 V to 32 V'),
      fig('Output high', 'V+ less 1.5 V'),
      fig('GBW', '1.2 MHz'),
      fig('Icc', '0.7 mA for four'),
    ],
    fidelity: 'datasheet-typical',
    model: 'Four of the macro-models of the LM358 with the GBW of the LM324.',
    simplifications: ['As the LM358.'],
    unsupported: [
      'Offsets, bias current, slew rate, crossover distortion, output current limit, channel separation.',
    ],
    reference: 'LM124 / LM224 / LM324 data sheet (Texas Instruments)',
    figures: [fig('A0', '1e5'), fig('GBW', '1.2 MHz'), fig('Icc', '0.7 mA')],
  }),
  entry({
    id: 'ne555',
    name: 'NE555 timer',
    group: 'analog-ic',
    tags: ['555', 'timer', 'oscillator', 'astable', 'monostable', 'schmitt trigger'],
    type: 'ic-dip8',
    preset: { device: 'NE555' },
    summary: 'The 555 timer: two comparators, a flip-flop and a discharge transistor.',
    package: 'DIP-8',
    pins: numbered([
      ['1', 'GND', 'Ground.'],
      ['2', 'TRIG', 'Sets the output high when it falls below 1/3 of the supply.'],
      ['3', 'OUT', 'The output.'],
      ['4', 'RESET', 'Active low: forces the output low.'],
      ['5', 'CTRL', 'Control voltage: the 2/3 reference; decouple it, or drive it.'],
      ['6', 'THR', 'Resets the output when it rises above 2/3 of the supply.'],
      ['7', 'DISCH', 'Open collector to ground while the output is low.'],
      ['8', 'VCC', 'The supply, 4.5 V to 16 V.'],
    ]),
    limits: [
      fig('Supply', '4.5 V to 16 V'),
      fig('Output', 'VCC less 1.7 V at 100 mA; 0.1 V at 10 mA low'),
      fig('Icc', '3 mA at 5 V, 10 mA at 15 V'),
      fig('Thresholds', '2/3 and 1/3 of VCC'),
    ],
    fidelity: 'datasheet-typical',
    model:
      'The block diagram: three 5 kilohm resistors and the two comparators, a flip-flop (reset over trigger over threshold), an output stage of 1 V and 7 ohm high and 10 ohm low, a discharge switch of 7 ohm, and 3.3 mA at 5 V.',
    simplifications: [
      'A DC solve: the comparators act on the solved voltages. The astable and the monostable need time, which is not here.',
    ],
    unsupported: [
      'Timing: the monostable, the astable and any circuit that waits for a capacitor. They are reported as not settling.',
      'Propagation delay, the 200 mA output current limit and the supply current spike when the output switches.',
    ],
    reference: 'NE555 data sheet (Texas Instruments)',
    figures: [
      fig('VCC', '4.5 to 16 V'),
      fig('ICC', '3 mA at 5 V'),
      fig('VOH', 'VCC - 1.7 V at 100 mA'),
      fig('VOL', '0.1 V at 10 mA'),
    ],
    gap: 'It works as a Schmitt trigger and a latch. It cannot run as an astable or a monostable: a DC solve has no time.',
  }),
  ...[
    [
      'reg-7805',
      '7805 5 V regulator',
      'regulator',
      '7805',
      '+5 V',
      ['IN', 'COM', 'OUT'],
      'Input 7 V to 25 V; dropout 2 V',
    ],
    [
      'reg-7812',
      '7812 12 V regulator',
      'regulator',
      '7812',
      '+12 V',
      ['IN', 'COM', 'OUT'],
      'Input 14.5 V to 27 V; dropout 2 V',
    ],
    [
      'reg-7905',
      '7905 -5 V regulator',
      'regulator-neg',
      '7905',
      '-5 V',
      ['COM', 'IN', 'OUT'],
      'Input -7 V to -25 V; dropout 2 V',
    ],
    [
      'reg-7912',
      '7912 -12 V regulator',
      'regulator-neg',
      '7912',
      '-12 V',
      ['COM', 'IN', 'OUT'],
      'Input -14.5 V to -27 V; dropout 2 V',
    ],
  ].map(([id, name, type, model, volts, order, range]) =>
    entry({
      id: String(id),
      name: String(name),
      group: 'analog-ic',
      tags: ['regulator', 'voltage regulator', 'linear', 'fixed', String(model)],
      type: type as LibraryEntry['type'],
      preset: { model: String(model) },
      summary: `A fixed ${String(volts)} three-terminal linear regulator, 1 A.`,
      package: 'TO-220',
      pins: (order as string[]).map((t, i) =>
        pin(
          t,
          t === 'IN' ? 'Input' : t === 'OUT' ? 'Output' : 'Ground / common',
          t === 'COM'
            ? 'The common of the input and the output.'
            : t === 'IN'
              ? 'The unregulated input.'
              : 'The regulated output.',
          String(i + 1),
        ),
      ),
      limits: [
        fig('Output', String(volts)),
        fig('Input range', String(range)),
        fig('Current', '1 A with a heat sink; limit 2.2 A'),
        fig('Thermal', '65 °C/W in free air, shutdown at 150 °C'),
      ],
      fidelity: 'datasheet-typical',
      model:
        'A reference that moves with the input (the line regulation and so the ripple rejection), a clamp that holds the output to the input less the dropout, an output resistance for the load regulation, a limit on the output current, and the quiescent current. The junction temperature is worked out from the power and the thermal resistance of the package, and the output is switched off above 150 °C.',
      simplifications: ['Output voltage is the nominal value, with no tolerance.'],
      unsupported: [
        'The temperature coefficient, the foldback of the current limit with the input voltage, and a heat sink: the junction temperature is that of the package in free air.',
      ],
      reference: `${String(model)} data sheet (onsemi / Texas Instruments)`,
      figures: [
        fig('Output', String(volts)),
        fig('Dropout', '2 V'),
        fig('Quiescent', model === '7905' || model === '7912' ? '2 mA' : '5 mA'),
      ],
    }),
  ),
];

const adjustable = entry({
  id: 'reg-lm317',
  name: 'LM317 adjustable regulator',
  group: 'analog-ic',
  tags: ['regulator', 'voltage regulator', 'linear', 'adjustable', 'LM317'],
  type: 'regulator-adj',
  preset: { model: 'LM317' },
  summary:
    'An adjustable three-terminal linear regulator: the output is 1.25 V above ADJ, so two resistors set it between 1.25 V and 37 V.',
  package: 'TO-220',
  pins: [
    pin(
      'ADJ',
      'Adjust',
      'The reference: the output is 1.25 V above this pin. Take 50 µA from it.',
      '1',
    ),
    pin(
      'OUT',
      'Output',
      'The regulated output. A resistor R1 from here to ADJ, and R2 from ADJ to ground.',
      '2',
    ),
    pin('IN', 'Input', 'The unregulated input, at least 2 V above the output.', '3'),
  ],
  limits: [
    fig('Output', '1.25 V to 37 V'),
    fig('Reference', '1.25 V between OUT and ADJ'),
    fig('Current', '1.5 A with a heat sink; limit 2.2 A'),
    fig('Thermal', '65 °C/W in free air, shutdown at 150 °C'),
  ],
  fidelity: 'datasheet-typical',
  model:
    'The 78xx macro-model with the reference between OUT and ADJ: a clamp that holds the output to the input less the dropout, a small output resistance, a limit on the output current, a line sensitivity of 0.01 percent a volt, and 50 µA taken from the input out of ADJ.',
  simplifications: ['The reference is 1.25 V exactly: no tolerance.'],
  unsupported: [
    'The minimum load current of 3.5 mA to 10 mA that a real one needs to regulate, the temperature coefficient, the foldback of the current limit and a heat sink.',
  ],
  reference: 'LM317 data sheet (Texas Instruments / onsemi)',
  figures: [fig('Reference', '1.25 V'), fig('Adjust current', '50 µA'), fig('Dropout', '2 V')],
});

// ---------------------------------------------------------------------------------------------------------------
// Logic ICs

const supply14 = (): readonly [string, string, string][] => [
  ['7', 'GND', 'Ground.'],
  ['14', 'VCC', 'The supply, 5 V.'],
];

const gate4 = (
  id: string,
  title: string,
  what: string,
  pins: readonly (readonly [string, string, string])[],
  current: string,
): LibraryEntry =>
  entry({
    id,
    name: `${id} ${title}`,
    group: 'logic-ic',
    tags: ['logic', 'gate', what, 'ttl', '74ls', title.toLowerCase()],
    type: 'ic-dip14',
    preset: { device: id },
    summary: `${title}: the 74LS${id.slice(2)} of the 74LS family.`,
    package: 'DIP-14',
    pins: numbered(pins),
    limits: [
      fig('Supply', '4.75 V to 5.25 V (works 4.5 to 5.5 V)'),
      fig('Absolute maximum', '7 V'),
      fig('VIL / VIH', '0.8 V / 2.0 V'),
      fig('VOL / VOH', '0.25 V / 3.4 V typical'),
      fig('Icc', current),
    ],
    fidelity: 'behavioural',
    model:
      'The truth table on the levels read from the pins, driving each output as a source of 3.4 V or 0.25 V with a resistance, and an input resistance to the supply. A floating input reads high.',
    simplifications: ['One set of output levels and resistances for the whole family.'],
    unsupported: [
      'Fan-out limits, input clamp diodes, and supply spikes. The propagation delay is in the timing view only.',
    ],
    reference: `SN74LS${id.slice(2)} data sheet (Texas Instruments)`,
    figures: [
      fig('VIL', '0.8 V'),
      fig('VIH', '2.0 V'),
      fig('VOL', '0.25 V typical'),
      fig('VOH', '3.4 V typical'),
    ],
  });

const quad = (a: string, b: string, y: string): [string, string, string][] => [
  ['1', '1A', a],
  ['2', '1B', b],
  ['3', '1Y', y],
  ['4', '2A', a],
  ['5', '2B', b],
  ['6', '2Y', y],
  ...supply14().slice(0, 1),
  ['8', '3Y', y],
  ['9', '3A', a],
  ['10', '3B', b],
  ['11', '4Y', y],
  ['12', '4A', a],
  ['13', '4B', b],
  ...supply14().slice(1),
];

const logic: LibraryEntry[] = [
  gate4(
    '7400',
    'quad 2-input NAND',
    'nand',
    quad(
      'Input A of the gate.',
      'Input B of the gate.',
      'Output: low only when both inputs are high.',
    ),
    '4.4 mA typical',
  ),
  gate4(
    '7402',
    'quad 2-input NOR',
    'nor',
    [
      ['1', '1Y', 'Output: high only when both inputs are low.'],
      ['2', '1A', 'Input A of the gate.'],
      ['3', '1B', 'Input B of the gate.'],
      ['4', '2Y', 'Output.'],
      ['5', '2A', 'Input A.'],
      ['6', '2B', 'Input B.'],
      ...supply14().slice(0, 1),
      ['8', '3A', 'Input A.'],
      ['9', '3B', 'Input B.'],
      ['10', '3Y', 'Output.'],
      ['11', '4A', 'Input A.'],
      ['12', '4B', 'Input B.'],
      ['13', '4Y', 'Output.'],
      ...supply14().slice(1),
    ],
    '5.4 mA typical',
  ),
  gate4(
    '7404',
    'hex inverter',
    'not',
    [
      ['1', '1A', 'Input.'],
      ['2', '1Y', 'Output: the inverse of the input.'],
      ['3', '2A', 'Input.'],
      ['4', '2Y', 'Output.'],
      ['5', '3A', 'Input.'],
      ['6', '3Y', 'Output.'],
      ...supply14().slice(0, 1),
      ['8', '4Y', 'Output.'],
      ['9', '4A', 'Input.'],
      ['10', '5Y', 'Output.'],
      ['11', '5A', 'Input.'],
      ['12', '6Y', 'Output.'],
      ['13', '6A', 'Input.'],
      ...supply14().slice(1),
    ],
    '6.6 mA typical',
  ),
  gate4(
    '7408',
    'quad 2-input AND',
    'and',
    quad(
      'Input A of the gate.',
      'Input B of the gate.',
      'Output: high only when both inputs are high.',
    ),
    '8.8 mA typical',
  ),
  gate4(
    '7432',
    'quad 2-input OR',
    'or',
    quad('Input A of the gate.', 'Input B of the gate.', 'Output: high when either input is high.'),
    '10 mA typical',
  ),
  gate4(
    '7486',
    'quad 2-input exclusive-OR',
    'xor',
    quad('Input A of the gate.', 'Input B of the gate.', 'Output: high when the inputs differ.'),
    '10 mA typical',
  ),
  entry({
    id: '7474',
    name: '7474 dual D-type flip-flop',
    group: 'logic-ic',
    tags: ['logic', 'flip-flop', 'd type', 'ttl', 'register', 'latch'],
    type: 'ic-dip14',
    preset: { device: '7474' },
    summary: 'Two D flip-flops with preset and clear, clocked on the rising edge.',
    package: 'DIP-14',
    pins: numbered([
      ['1', '1CLR', 'Clear, active low: forces Q low.'],
      ['2', '1D', 'Data.'],
      ['3', '1CLK', 'Clock: the data is taken on the rising edge.'],
      ['4', '1PRE', 'Preset, active low: forces Q high.'],
      ['5', '1Q', 'Output.'],
      ['6', '1Q\u0305', 'Output, inverted.'],
      ['7', 'GND', 'Ground.'],
      ['8', '2Q\u0305', 'Output, inverted.'],
      ['9', '2Q', 'Output.'],
      ['10', '2PRE', 'Preset, active low.'],
      ['11', '2CLK', 'Clock.'],
      ['12', '2D', 'Data.'],
      ['13', '2CLR', 'Clear, active low.'],
      ['14', 'VCC', 'The supply, 5 V.'],
    ]),
    limits: [
      fig('Supply', '4.5 V to 5.5 V'),
      fig('VIL / VIH', '0.8 V / 2.0 V'),
      fig('Icc', '4 mA typical'),
    ],
    fidelity: 'behavioural',
    model:
      'Each flip-flop remembers one bit, saved with the bench. Clear and preset act at once; the data is taken when the clock input is seen to rise.',
    simplifications: [
      'On the bench the clock is seen once the circuit has settled, with no set-up or hold time. In the timing view of the digital laboratory the part has the delays and the set-up (20 ns) and hold (5 ns) times of the data sheet, and data that changes inside them leaves the output unknown.',
    ],
    unsupported: ['Metastability beyond an unknown output.'],
    reference: 'SN74LS74A data sheet (Texas Instruments)',
    figures: [fig('fmax', '25 MHz (not modelled)'), fig('Icc', '4 mA')],
  }),
  entry({
    id: '7493',
    name: '7493 4-bit binary counter',
    group: 'logic-ic',
    tags: ['logic', 'counter', 'binary', 'ripple', 'ttl'],
    type: 'ic-dip14',
    preset: { device: '7493' },
    summary: 'A divide-by-2 and a divide-by-8 ripple counter, counting on the falling edge.',
    package: 'DIP-14',
    pins: numbered([
      ['1', 'CKB', 'Clock for the divide-by-8 section.'],
      ['2', 'R0(1)', 'Reset, with R0(2): both high resets the count.'],
      ['3', 'R0(2)', 'Reset.'],
      ['4', 'NC', 'Not connected.'],
      ['5', 'VCC', 'The supply, 5 V.'],
      ['6', 'NC', 'Not connected.'],
      ['7', 'NC', 'Not connected.'],
      ['8', 'QC', 'Output, bit 2.'],
      ['9', 'QB', 'Output, bit 1.'],
      ['10', 'GND', 'Ground.'],
      ['11', 'QD', 'Output, bit 3.'],
      ['12', 'QA', 'Output, bit 0.'],
      ['13', 'NC', 'Not connected.'],
      ['14', 'CKA', 'Clock for the divide-by-2 section.'],
    ]),
    limits: [fig('Supply', '4.5 V to 5.5 V'), fig('Icc', '9 mA typical')],
    fidelity: 'behavioural',
    model:
      'A count of four bits kept with the bench; the first clock toggles QA and the second counts QB to QD, each on a falling edge; two high resets clear it.',
    simplifications: [
      'The bench settles each count at once. In the timing view of the digital laboratory the stages ripple, each after the one before, with the delays of the data sheet.',
    ],
    unsupported: ['The maximum clock frequency.'],
    reference: 'SN74LS93 data sheet (Texas Instruments)',
    figures: [fig('fmax', '32 MHz (not modelled)'), fig('Icc', '9 mA')],
  }),
  entry({
    id: '74164',
    name: '74164 8-bit serial-in parallel-out shift register',
    group: 'logic-ic',
    tags: ['logic', 'shift register', 'serial', 'parallel', 'sipo', 'ttl'],
    type: 'ic-dip14',
    preset: { device: '74164' },
    summary:
      'An 8-bit shift register: the data comes in at QA and moves along on each rising clock.',
    package: 'DIP-14',
    pins: numbered([
      ['1', 'A', 'Serial data input; ANDed with B.'],
      ['2', 'B', 'Serial data input; ANDed with A.'],
      ['3', 'QA', 'Output, the first stage.'],
      ['4', 'QB', 'Output.'],
      ['5', 'QC', 'Output.'],
      ['6', 'QD', 'Output.'],
      ['7', 'GND', 'Ground.'],
      ['8', 'CLK', 'Clock: shifts on the rising edge.'],
      ['9', 'CLR', 'Clear, active low: all outputs low.'],
      ['10', 'QE', 'Output.'],
      ['11', 'QF', 'Output.'],
      ['12', 'QG', 'Output.'],
      ['13', 'QH', 'Output, the last stage.'],
      ['14', 'VCC', 'The supply, 5 V.'],
    ]),
    limits: [fig('Supply', '4.5 V to 5.5 V'), fig('Icc', '16 mA typical')],
    fidelity: 'behavioural',
    model:
      'Eight bits kept with the bench. On a rising clock with clear high, each bit takes the one before it and QA takes A AND B. Clear is asynchronous and active low.',
    simplifications: [
      'The register starts at zero as if cleared; a real part powers up in an unknown state. A data input that is not a level shifts in a 0.',
    ],
    unsupported: [
      'The maximum clock frequency. The delays and the set-up and hold times are in the timing view only.',
    ],
    reference: 'SN74LS164 data sheet (Texas Instruments)',
    figures: [fig('fmax', '36 MHz (not modelled)'), fig('Icc', '16 mA')],
  }),
  ...[
    [
      '74138',
      '3-to-8 line decoder / demultiplexer',
      ['decoder', 'demultiplexer', 'demux', '3 to 8'],
      'Selects one of eight outputs, active low. With data on an enable it is a demultiplexer.',
      numbered([
        ['1', 'A', 'Address bit 0.'],
        ['2', 'B', 'Address bit 1.'],
        ['3', 'C', 'Address bit 2.'],
        ['4', 'G2A', 'Enable, active low.'],
        ['5', 'G2B', 'Enable, active low.'],
        ['6', 'G1', 'Enable, active high.'],
        ['7', 'Y7', 'Output 7, active low.'],
        ['8', 'GND', 'Ground.'],
        ['9', 'Y6', 'Output 6.'],
        ['10', 'Y5', 'Output 5.'],
        ['11', 'Y4', 'Output 4.'],
        ['12', 'Y3', 'Output 3.'],
        ['13', 'Y2', 'Output 2.'],
        ['14', 'Y1', 'Output 1.'],
        ['15', 'Y0', 'Output 0.'],
        ['16', 'VCC', 'The supply, 5 V.'],
      ]),
      'SN74LS138 data sheet (Texas Instruments)',
    ],
    [
      '74139',
      'dual 2-to-4 line decoder / demultiplexer',
      ['decoder', 'demultiplexer', 'demux', '2 to 4', 'dual'],
      'Two decoders of four outputs each, active low, each with its own enable.',
      numbered([
        ['1', '1G', 'Enable of decoder 1, active low.'],
        ['2', '1A', 'Address bit 0 of decoder 1.'],
        ['3', '1B', 'Address bit 1 of decoder 1.'],
        ['4', '1Y0', 'Output 0 of decoder 1.'],
        ['5', '1Y1', 'Output 1.'],
        ['6', '1Y2', 'Output 2.'],
        ['7', '1Y3', 'Output 3.'],
        ['8', 'GND', 'Ground.'],
        ['9', '2Y3', 'Output 3 of decoder 2.'],
        ['10', '2Y2', 'Output 2.'],
        ['11', '2Y1', 'Output 1.'],
        ['12', '2Y0', 'Output 0.'],
        ['13', '2B', 'Address bit 1 of decoder 2.'],
        ['14', '2A', 'Address bit 0 of decoder 2.'],
        ['15', '2G', 'Enable of decoder 2, active low.'],
        ['16', 'VCC', 'The supply, 5 V.'],
      ]),
      'SN74LS139 data sheet (Texas Instruments)',
    ],
    [
      '74148',
      '8-to-3 line priority encoder',
      ['encoder', 'priority', '8 to 3'],
      'Encodes the highest of eight active-low inputs as a 3-bit active-low code.',
      numbered([
        ['1', '4', 'Input 4, active low.'],
        ['2', '5', 'Input 5.'],
        ['3', '6', 'Input 6.'],
        ['4', '7', 'Input 7, the highest priority.'],
        ['5', 'EI', 'Enable input, active low.'],
        ['6', 'A2', 'Output bit 2, active low.'],
        ['7', 'A1', 'Output bit 1, active low.'],
        ['8', 'GND', 'Ground.'],
        ['9', 'A0', 'Output bit 0, active low.'],
        ['10', '0', 'Input 0, the lowest priority.'],
        ['11', '1', 'Input 1.'],
        ['12', '2', 'Input 2.'],
        ['13', '3', 'Input 3.'],
        ['14', 'GS', 'Output (group select): low when any input is active.'],
        ['15', 'EO', 'Output (enable out): low when enabled and no input is active.'],
        ['16', 'VCC', 'The supply, 5 V.'],
      ]),
      'SN74LS148 data sheet (Texas Instruments)',
    ],
    [
      '74151',
      '8-to-1 line data selector (multiplexer)',
      ['multiplexer', 'mux', 'data selector', '8 to 1'],
      'Passes one of eight data inputs to the output, by a 3-bit address.',
      numbered([
        ['1', 'D3', 'Data input 3.'],
        ['2', 'D2', 'Data input 2.'],
        ['3', 'D1', 'Data input 1.'],
        ['4', 'D0', 'Data input 0.'],
        ['5', 'Y', 'Output.'],
        ['6', 'W', 'Output, inverted.'],
        ['7', 'G', 'Strobe, active low.'],
        ['8', 'GND', 'Ground.'],
        ['9', 'C', 'Address bit 2.'],
        ['10', 'B', 'Address bit 1.'],
        ['11', 'A', 'Address bit 0.'],
        ['12', 'D7', 'Data input 7.'],
        ['13', 'D6', 'Data input 6.'],
        ['14', 'D5', 'Data input 5.'],
        ['15', 'D4', 'Data input 4.'],
        ['16', 'VCC', 'The supply, 5 V.'],
      ]),
      'SN74LS151 data sheet (Texas Instruments)',
    ],
    [
      '74153',
      'dual 4-to-1 line data selector (multiplexer)',
      ['multiplexer', 'mux', 'data selector', '4 to 1', 'dual'],
      'Two multiplexers of four inputs, sharing the address, each with its own strobe.',
      numbered([
        ['1', '1G', 'Strobe of selector 1, active low.'],
        ['2', 'B', 'Address bit 1, common.'],
        ['3', '1C3', 'Data input 3 of selector 1.'],
        ['4', '1C2', 'Data input 2.'],
        ['5', '1C1', 'Data input 1.'],
        ['6', '1C0', 'Data input 0.'],
        ['7', '1Y', 'Output of selector 1.'],
        ['8', 'GND', 'Ground.'],
        ['9', '2Y', 'Output of selector 2.'],
        ['10', '2C0', 'Data input 0 of selector 2.'],
        ['11', '2C1', 'Data input 1.'],
        ['12', '2C2', 'Data input 2.'],
        ['13', '2C3', 'Data input 3.'],
        ['14', 'A', 'Address bit 0, common.'],
        ['15', '2G', 'Strobe of selector 2, active low.'],
        ['16', 'VCC', 'The supply, 5 V.'],
      ]),
      'SN74LS153 data sheet (Texas Instruments)',
    ],
  ].map(([id, title, tags, summary, pins, ref]) =>
    entry({
      id: String(id),
      name: `${String(id)} ${String(title)}`,
      group: 'logic-ic',
      tags: ['logic', 'ttl', ...(tags as string[])],
      type: 'ic-dip16',
      preset: { device: String(id) },
      summary: String(summary),
      package: 'DIP-16',
      pins: pins as PinSpec[],
      limits: [
        fig('Supply', '4.5 V to 5.5 V'),
        fig('VIL / VIH', '0.8 V / 2.0 V'),
        fig('VOL / VOH', '0.25 V / 3.4 V typical'),
      ],
      fidelity: 'behavioural',
      model:
        'The function table of the data sheet on the levels read from the pins; each output is a source of 3.4 V or 0.25 V with a resistance. An input between the thresholds makes the outputs it decides undefined.',
      simplifications: ['One set of output levels for the family.'],
      unsupported: ['The delays are in the timing view only.'],
      reference: String(ref),
      figures: [fig('Package', 'DIP-16'), fig('VIL / VIH', '0.8 V / 2.0 V')],
    }),
  ),
];

// ---------------------------------------------------------------------------------------------------------------
// Digital input and output, sources, instruments

const digitalIo: LibraryEntry[] = [
  ...[
    ['seven-segment-cc', 'Seven-segment display, common cathode', 'cathode'],
    ['seven-segment-ca', 'Seven-segment display, common anode', 'anode'],
  ].map(([id, name, common]) =>
    entry({
      id: String(id),
      name: String(name),
      group: 'digital-io',
      tags: ['display', '7 segment', 'seven segment', 'led display', 'digit', String(common)],
      type: 'seven-segment',
      preset: { common: String(common) },
      summary: `A 0.56 inch ${String(common)}-common digit: eight LEDs that light the segments a to g and the point.`,
      package: '10-pin, 2 rows of 5, 0.6 inch apart',
      pins: [
        pin('E', 'Segment e', 'Lower left segment.', '1'),
        pin('D', 'Segment d', 'Bottom segment.', '2'),
        pin('COM1', 'Common', 'The common pin. Joined to pin 8.', '3'),
        pin('C', 'Segment c', 'Lower right segment.', '4'),
        pin('DP', 'Decimal point', 'The point.', '5'),
        pin('B', 'Segment b', 'Upper right segment.', '6'),
        pin('A', 'Segment a', 'Top segment.', '7'),
        pin('COM2', 'Common', 'The common pin. Joined to pin 3.', '8'),
        pin('F', 'Segment f', 'Upper left segment.', '9'),
        pin('G', 'Segment g', 'Middle segment.', '10'),
      ],
      limits: [
        fig('Segment current', '20 mA continuous; 10 mA is plenty'),
        fig('Vf', '1.85 V at 20 mA, red'),
      ],
      fidelity: 'datasheet-typical',
      model:
        'Eight red LEDs of the LED model, from each segment pin to the common, in the direction the common type sets. The two common pins are one conductor.',
      simplifications: [
        'The segments do not fail on the bench, and the drawing lights each from its current.',
      ],
      unsupported: ['A decoder driver is a separate part (a 7447 is not in the library).'],
      reference: '5161AS / 5161BS 0.56 inch display data sheets (generic)',
      figures: [fig('Vf', '1.85 V at 20 mA'), fig('IF', '20 mA')],
    }),
  ),
  entry({
    id: 'logic-probe',
    name: 'Logic probe',
    group: 'digital-io',
    tags: ['probe', 'logic level', 'high low', 'tester', 'indicator'],
    type: 'logic-probe',
    summary: 'Shows whether a point is high, low, undefined or open. It has its own supply.',
    package: '3 clips',
    pins: [
      pin('IN', 'Tip', 'The probe tip. 1 megohm to ground.'),
      pin('VCC', 'Supply +', 'To the supply of the circuit, 3 V to 15 V.'),
      pin('GND', 'Supply -', 'To the ground of the circuit.'),
    ],
    limits: [
      fig('Supply', '3 V to 15 V'),
      fig('Low', '0.8 V or less (30 % of the supply above 5.5 V)'),
      fig('High', '2.0 V or more (70 % of the supply above 5.5 V)'),
      fig('Input', '1 megohm'),
    ],
    fidelity: 'behavioural',
    model:
      'A 1 megohm input to ground, a 250 ohm load across the supply (20 mA at 5 V), and a reading of the solved tip voltage against the thresholds. A tip on nothing is open.',
    simplifications: ['No pulse stretching or pulse indication: a DC solve shows the level.'],
    unsupported: ['A pulse memory and the frequency of a train.'],
    reference: 'Generic TTL / CMOS logic probe',
    figures: [fig('VIL', '0.8 V'), fig('VIH', '2.0 V'), fig('Rin', '1 Mohm')],
  }),
  ...[
    ['logic-indicator-red', 'Logic indicator (red)', 'red'],
    ['logic-indicator-green', 'Logic indicator (green)', 'green'],
  ].map(([id, name, colour]) =>
    entry({
      id: String(id),
      name: String(name),
      group: 'digital-io',
      tags: ['indicator', 'led', 'logic level', 'lamp', String(colour)],
      type: 'logic-indicator',
      preset: { colour: String(colour) },
      summary: 'An LED with a 330 ohm resistor, to ground: lit when the input is high.',
      package: '2 pins',
      pins: [pin('IN', 'Input', 'The logic signal.'), pin('GND', 'Ground', 'The return.')],
      limits: [fig('LED current', '25 mA'), fig('Series resistor', '330 ohm')],
      failure: 'Opens when the LED current is twice 25 mA.',
      fidelity: 'datasheet-typical',
      model: 'A 330 ohm resistor and an LED of the colour from the input to ground.',
      simplifications: ['A fixed resistor.'],
      reference: 'Generic LED with a series resistor',
      figures: [fig('R', '330 ohm'), fig('IF', '9 mA at 5 V')],
    }),
  ),
  entry({
    id: 'logic-switch',
    name: 'Logic (data) switch',
    group: 'digital-io',
    tags: ['digital switch', 'data switch', 'logic level', 'toggle', 'input', 'spdt'],
    type: 'switch-spdt',
    preset: { throw: 'A' },
    summary:
      'An SPDT switch used to choose a logic level: wire throw A to +5 V, throw B to ground, and take the common to the input.',
    package: '3 pins in a row, common in the middle',
    pins: [
      pin('A', 'Throw A', 'Wire to +5 V: the common is high at position A.', '1'),
      pin('COM', 'Output', 'The logic signal.', '2'),
      pin('B', 'Throw B', 'Wire to ground: the common is low at position B.', '3'),
    ],
    limits: [fig('Contact rating', 'not enforced on the bench')],
    fidelity: 'ideal',
    model: 'The SPDT switch: a short from the common to the throw the position names.',
    simplifications: ['No bounce.'],
    reference: 'Generic SPDT slide switch',
    figures: [fig('Contact', 'ideal, break before make')],
  }),
  entry({
    id: 'clock-source',
    name: 'Clock source',
    group: 'source',
    tags: ['clock', 'pulse', 'oscillator', 'square wave', 'logic', 'manual clock'],
    type: 'clock-source',
    summary: 'A logic-level pulse source with a manual level for the DC solve.',
    package: '2 pins',
    pins: [
      pin('OUT', 'Output', 'The clock, through 100 ohm.'),
      pin('GND', 'Ground', 'The return.'),
    ],
    limits: [
      fig('Level', '0.5 V to 15 V'),
      fig('Frequency', '0.01 Hz to 1 MHz'),
      fig('Output resistance', '100 ohm'),
    ],
    fidelity: 'ideal',
    model:
      'A source of the voltage set, 100 ohm in series. The DC solve of the bench uses the manual level (low or high); the scope and the AC meter see a pulse train of the frequency and duty set.',
    simplifications: ['The output edges are ideal.'],
    unsupported: [
      'A running clock does not clock the flip-flops and counters: the bench has no time. Change the level by hand to clock them.',
    ],
    reference: 'Generic logic pulse generator',
    figures: [fig('Rout', '100 ohm')],
    gap: 'A free-running clock cannot clock the logic parts. It drives the scope and the AC meter, and the level is changed by hand for the counters.',
  }),
  entry({
    id: 'battery-9v',
    name: '9 V battery',
    group: 'source',
    tags: ['battery', 'cell', 'pp3', 'dc source'],
    type: 'battery-9v',
    summary: 'A 9 V battery with a 1 ohm internal resistance.',
    package: 'PP3 snap',
    pins: [
      pin('+', 'Positive', 'The positive terminal.'),
      pin('-', 'Negative', 'The negative terminal.'),
    ],
    limits: [
      fig('Voltage', 'set: 0 to 12 V'),
      fig('Internal resistance', '1 ohm (a teaching value)'),
    ],
    fidelity: 'ideal',
    model: 'A voltage source and a 1 ohm resistor.',
    simplifications: ['The voltage does not fall as the battery is used.'],
    reference: 'Generic 9 V alkaline battery',
    figures: [fig('Voltage', '9 V'), fig('Rint', '1 ohm')],
  }),
];

const instruments: LibraryEntry[] = [
  entry({
    id: 'psu',
    name: 'DC power supply',
    group: 'instrument',
    tags: ['power supply', 'bench supply', 'source', 'psu'],
    type: 'psu',
    summary: 'A 0 to 30 V, 3 A bench supply with a current limit.',
    package: 'bench instrument',
    pins: [
      pin('POS', 'Positive', 'The red post.'),
      pin('NEG', 'Negative', 'The black post.'),
      pin('EARTH', 'Earth', 'The chassis.'),
    ],
    limits: [fig('Voltage', '0 to 30 V'), fig('Current', '0 to 3 A')],
    fidelity: 'datasheet-typical',
    model:
      'A constant voltage source that limits its current, with an output resistance and an optional overcurrent trip.',
    reference: 'Generic 30 V 3 A bench supply',
    figures: [fig('Range', '30 V, 3 A')],
  }),
  entry({
    id: 'dmm',
    name: 'Digital multimeter',
    group: 'instrument',
    tags: ['meter', 'multimeter', 'voltmeter', 'ammeter', 'ohmmeter'],
    type: 'dmm',
    summary: 'A multimeter with voltage, current, resistance, continuity and diode ranges.',
    package: 'bench instrument',
    pins: [
      pin('10A', '10 A', 'The 10 A input.'),
      pin('MA', 'mA', 'The milliamp input.'),
      pin('COM', 'COM', 'The common.'),
      pin('VOHM', 'V/ohm', 'The voltage and resistance input.'),
    ],
    limits: [fig('Input', '10 megohm on voltage'), fig('Fuses', '10 A and a milliamp fuse')],
    fidelity: 'datasheet-typical',
    model:
      'The meter is in the circuit: its input resistance and its shunts load it, and it reads the solved circuit.',
    reference: 'Generic 4000-count handheld multimeter',
    figures: [fig('Input resistance', '10 Mohm')],
  }),
  entry({
    id: 'scope',
    name: 'Oscilloscope',
    group: 'instrument',
    tags: ['scope', 'waveform', 'trace', 'trigger'],
    type: 'scope',
    summary: 'A two-channel oscilloscope that shows the solved waveform.',
    package: 'bench instrument',
    pins: [
      pin('CH1', 'CH1', 'Channel 1 tip.'),
      pin('CH1G', 'CH1 ground', 'Channel 1 clip.'),
      pin('CH2', 'CH2', 'Channel 2 tip.'),
      pin('CH2G', 'CH2 ground', 'Channel 2 clip.'),
    ],
    limits: [fig('Input', '1 megohm, 15 pF (1x probe)')],
    fidelity: 'datasheet-typical',
    model: 'The probe loads the circuit; the screen shows the waveform of the time solve.',
    reference: 'Generic 100 MHz two-channel oscilloscope',
    figures: [fig('Input', '1 Mohm, 15 pF')],
  }),
  entry({
    id: 'fgen',
    name: 'Function generator',
    group: 'instrument',
    tags: ['signal generator', 'sine', 'square', 'waveform', 'source'],
    type: 'fgen',
    summary:
      'A function generator: sine, square, triangle, sawtooth and pulse, with a 50, 75 or 600 ohm output.',
    package: 'bench instrument',
    pins: [pin('OUT', 'Output', 'The signal.'), pin('GND', 'Ground', 'The chassis.')],
    limits: [fig('Frequency', '1 Hz to 5 MHz'), fig('Amplitude', '0 to 5 V peak')],
    fidelity: 'datasheet-typical',
    model: 'A source of the waveform behind the output impedance the panel says.',
    reference: 'Generic 5 MHz function generator',
    figures: [fig('Rout', '50, 75 or 600 ohm')],
  }),
  entry({
    id: 'avm',
    name: 'Analog voltmeter',
    group: 'instrument',
    tags: ['moving coil', 'pointer', 'voltage', 'ohms per volt', 'panel meter'],
    type: 'avm',
    summary: 'A moving-coil voltmeter: seven ranges, 1 or 20 kilohm per volt, a pointer.',
    package: 'bench instrument',
    pins: [
      pin('+', 'Positive', 'Goes to the more positive point. A pointer cannot read below zero.'),
      pin('-', 'Negative', 'Goes to the other point.'),
    ],
    limits: [
      fig('Ranges', '0.3, 1, 3, 10, 30, 100, 300 V'),
      fig('Sensitivity', '1 kohm/V or 20 kohm/V'),
      fig('Accuracy', 'Class 2.5: 2.5 % of full scale'),
    ],
    fidelity: 'datasheet-typical',
    model:
      'A resistor of range times sensitivity across the leads, so the meter loads the circuit as the real one does. The pointer reads the solved voltage, to a fifth of a division, and stops at -4 % and 120 % of the scale.',
    simplifications: [
      'The movement has no damping or settling time: the pointer is at the reading at once.',
      'No parallax and no friction: the reading is exact before the class error is applied.',
    ],
    unsupported: [
      'AC ranges: the meter reads direct voltage only.',
      'Damage to the movement from a large overload.',
    ],
    reference: 'Generic class 2.5 moving-coil panel meter',
    figures: [fig('Input resistance', 'range x sensitivity'), fig('Class', '2.5')],
  }),
  entry({
    id: 'aam',
    name: 'Analog ammeter',
    group: 'instrument',
    tags: ['moving coil', 'pointer', 'current', 'shunt', 'panel meter'],
    type: 'aam',
    summary: 'A moving-coil ammeter: five ranges from 100 microamperes to 1 ampere, a pointer.',
    package: 'bench instrument',
    pins: [
      pin('+', 'Positive', 'The current goes in here.'),
      pin('-', 'Negative', 'The current comes out here.'),
    ],
    limits: [
      fig('Ranges', '100 uA, 1 mA, 10 mA, 100 mA, 1 A'),
      fig('Drop at full scale', '50 mV'),
      fig('Accuracy', 'Class 2.5: 2.5 % of full scale'),
    ],
    fidelity: 'datasheet-typical',
    model:
      'A shunt of 50 mV over the range is between the leads, so the meter drops voltage in the circuit and the display says how much. The pointer reads the current through it, and stops at -4 % and 120 % of the scale.',
    simplifications: [
      'The shunt does not heat or change with the current.',
      'No parallax and no friction: the reading is exact before the class error is applied.',
    ],
    unsupported: [
      'AC ranges: the meter reads direct current only.',
      'A fuse, and damage to the movement from an overload: the bench warns, and the pointer stops.',
    ],
    reference: 'Generic class 2.5 moving-coil panel meter',
    figures: [fig('Drop at full scale', '50 mV'), fig('Class', '2.5')],
  }),
  entry({
    id: 'lcr',
    name: 'LCR meter',
    group: 'instrument',
    tags: ['inductance', 'capacitance', 'impedance', 'bridge', 'esr', 'component tester'],
    type: 'lcr',
    summary: 'Measures inductance, capacitance and resistance at 100 Hz to 100 kHz.',
    package: 'bench instrument',
    pins: [
      pin('HI', 'HI', 'The high terminal of the test signal.'),
      pin('LO', 'LO', 'The low terminal, the return of the test signal.'),
    ],
    limits: [
      fig('Test signal', '1 V RMS at 100 Hz, 1 kHz, 10 kHz or 100 kHz'),
      fig('Accuracy', '0.5 % from 1 ohm to 1 megohm of impedance, 2 % outside'),
      fig('Display', '4 digits'),
    ],
    fidelity: 'datasheet-typical',
    model:
      'A 1 V RMS sine behind a range resistor is put on the part and the voltage and current are read from the AC solution of the circuit. The part must have no source of its own.',
    simplifications: [
      'The test signal is applied only in the solve that measures with it, so it does not disturb any other instrument.',
      'The meter has no bias source, and no lead or fixture error to null.',
      'A part with a nonlinear junction is measured at zero bias, in its small-signal model.',
    ],
    unsupported: [
      'DC bias for a capacitor or an inductor.',
      'The test frequency shows the value of the part at that frequency only if the part has one: no self-resonance beyond what the model has.',
    ],
    reference: 'Generic handheld LCR meter',
    figures: [fig('Test level', '1 V RMS'), fig('Basic accuracy', '0.5 %')],
  }),
  entry({
    id: 'la',
    name: 'Logic analyzer',
    group: 'instrument',
    tags: ['digital', 'timing', 'logic', 'bus', 'states', 'channels'],
    type: 'la',
    summary:
      'Eight inputs: a timing diagram of the solved waveforms, or the states of the circuit.',
    package: 'bench instrument',
    pins: [
      pin('CH0', 'CH0', 'Input 0, the least significant.'),
      pin('CH1', 'CH1', 'Input 1.'),
      pin('CH2', 'CH2', 'Input 2.'),
      pin('CH3', 'CH3', 'Input 3.'),
      pin('CH4', 'CH4', 'Input 4.'),
      pin('CH5', 'CH5', 'Input 5.'),
      pin('CH6', 'CH6', 'Input 6.'),
      pin('CH7', 'CH7', 'Input 7, the most significant.'),
      pin('GND', 'Ground', 'The ground clip: the chassis the inputs are read against.'),
    ],
    limits: [
      fig('Inputs', '8, 1 megohm to the chassis'),
      fig('Thresholds', 'Low 0.8 V, high 2.0 V, both settable'),
      fig('Screen', '1000 samples, 10 divisions'),
    ],
    fidelity: 'behavioural',
    model:
      'The islands the inputs are on are solved in time, as for the oscilloscope. Each input is read against the chassis and given a level by two thresholds, with hysteresis between them.',
    simplifications: [
      'A logic part of the bench has an output that is a level and does not change in time: a counter or a flip-flop does not count in the timing diagram, only in the state mode, from one solve to the next.',
      'The edges of the timing diagram are those of the sources and of the passive parts between.',
    ],
    unsupported: [
      'Protocol decoding.',
      "Sampling clock and memory depth limits: the record is the solver's.",
    ],
    reference: 'Generic 8-channel logic analyzer',
    figures: [fig('Channels', '8'), fig('Input', '1 Mohm')],
  }),
  entry({
    id: 'mains',
    name: 'Mains supply',
    group: 'instrument',
    tags: ['ac', 'mains', '230 V', 'wall', 'supply', 'live', 'neutral'],
    type: 'mains',
    summary:
      'An isolated AC supply of 230 V or 120 V RMS at 50 or 60 Hz, as a sine, behind 0.5 ohm.',
    package: 'bench instrument',
    pins: [pin('L', 'Live', 'The live socket.'), pin('N', 'Neutral', 'The neutral socket.')],
    limits: [fig('Voltage', '230 V or 120 V RMS'), fig('Frequency', '50 or 60 Hz')],
    fidelity: 'datasheet-typical',
    model:
      'A sine source behind 0.5 ohm (the lead and the wiring). Neither socket is joined to the chassis: connect it to a transformer.',
    simplifications: [
      'No fuse or breaker, no harmonic distortion, no change of voltage with load beyond the 0.5 ohm.',
      'It closes at the peak of the wave, where a transformer takes no inrush.',
    ],
    unsupported: [
      'Overload protection: a short circuit across the sockets is only limited by 0.5 ohm.',
    ],
    reference: 'Generic isolated mains supply',
    figures: [fig('Source resistance', '0.5 ohm')],
  }),
];

// ---------------------------------------------------------------------------------------------------------------
// The logic ICs of the digital laboratory (Phase 8): each defined once as a cell, its pins read from the cell.

interface CellEntryInfo {
  title: string;
  tags: string[];
  summary: string;
  model: string;
  reference: string;
  simplifications?: string[];
  /** What a pin does, by name, where the name alone does not say. */
  notes?: Record<string, string>;
}

const CELL_ENTRIES: Record<string, CellEntryInfo> = {
  '74266': {
    title: 'quad 2-input XNOR gate',
    tags: ['gate', 'xnor', 'equivalence'],
    summary: 'Four XNOR gates: the output is 1 when the two inputs are the same.',
    model:
      'The truth table of the data sheet on the levels read from the pins. The pins are arranged like the 7486; the real 74LS266 has open-collector outputs, which are not modelled.',
    reference: 'SN74LS266 data sheet (Texas Instruments)',
  },
  '7476': {
    title: 'dual JK flip-flop with preset and clear',
    tags: ['flip-flop', 'jk', 'toggle', 'sr', 'preset', 'clear'],
    summary:
      'Two JK flip-flops that act on the falling edge of the clock, with asynchronous preset and clear.',
    model:
      'Two stored bits. On a falling edge of the clock, with preset and clear high, Q takes J K Q-bar + K-bar Q; preset and clear (active low) act at once. In time the output follows the clock by 16 ns going high and 24 ns going low, the inputs need 20 ns before the edge, and data that changes inside that window leaves the output unknown.',
    reference: 'SN74LS76A data sheet (Texas Instruments)',
    simplifications: [
      'The package is 16-pin with the supply on pins 5 and 13. The master-slave pulse-catching of the original 7476 is not modelled: it is edge-triggered.',
    ],
  },
  '7490': {
    title: 'decade counter',
    tags: ['counter', 'decade', 'bcd', 'ripple', 'divide by ten'],
    summary:
      'A divide-by-2 and a divide-by-5 ripple counter that make a decade counter when QA is joined to CKB.',
    model:
      'A count of QA with a count of 0 to 4, each on a falling edge; two high R0 reset it to 0 and two high R9 set it to 9. The outputs ripple in time, each after the one before.',
    reference: 'SN74LS90 data sheet (Texas Instruments)',
  },
  '74161': {
    title: '4-bit synchronous binary counter, asynchronous clear',
    tags: ['counter', 'binary', 'synchronous', 'up counter', 'load', 'divide by 16'],
    summary:
      'Counts up on the rising clock when both enables are high, with a parallel load and a carry out.',
    model:
      'A count of four bits kept with the bench. On a rising edge with the clear high: the load, if low, takes A to D; otherwise the count rises by one when ENP and ENT are high. RCO is high at fifteen with ENT high. The clear acts at once.',
    reference: 'SN74LS161A data sheet (Texas Instruments)',
  },
  '74163': {
    title: '4-bit synchronous binary counter, synchronous clear',
    tags: ['counter', 'binary', 'synchronous', 'up counter', 'load', 'divide by 16'],
    summary: 'The 74161 with a clear that waits for the clock edge.',
    model:
      'As the 74161, but a low clear takes effect at the next rising edge and has priority over the load.',
    reference: 'SN74LS163A data sheet (Texas Instruments)',
  },
  '74175': {
    title: 'quad D flip-flop (register) with clear',
    tags: ['register', 'flip-flop', 'd', 'storage', 'quad'],
    summary: 'Four D flip-flops on one clock and one clear, with Q and Q-bar outputs.',
    model:
      'Four stored bits. On a rising clock with the clear high each takes its D; the clear (active low) acts at once. In time the outputs follow the clock by 20 ns going high and 25 ns going low.',
    reference: 'SN74LS175 data sheet (Texas Instruments)',
  },
  '74193': {
    title: '4-bit synchronous up/down binary counter with clear and load',
    tags: ['counter', 'up counter', 'down counter', 'binary', 'up down', 'load'],
    summary:
      'Counts up on a rise of UP (with DOWN high) and down on a rise of DOWN (with UP high), with carry and borrow outputs.',
    model:
      'A count of four bits. The clear (active high) and the load (active low) act at once, the clear first; the carry output is low at fifteen while UP is low and the borrow output is low at zero while DOWN is low.',
    reference: 'SN74LS193 data sheet (Texas Instruments)',
  },
  '74194': {
    title: '4-bit bidirectional universal shift register',
    tags: [
      'shift register',
      'universal',
      'bidirectional',
      'ring counter',
      'johnson counter',
      'parallel load',
    ],
    summary:
      'Holds, shifts right, shifts left or loads in parallel, by S1 and S0, on the rising clock.',
    model:
      'Four stored bits. S1 S0 = 00 holds, 01 shifts right (SR into QA), 10 shifts left (SL into QD), 11 loads A to D; the clear (active low) acts at once. Joined QD to SR it is a ring counter, with the inverse of QD it is a Johnson counter.',
    reference: 'SN74LS194A data sheet (Texas Instruments)',
  },
  '7483': {
    title: '4-bit binary full adder with fast carry',
    tags: ['adder', 'full adder', 'binary', 'arithmetic', 'carry'],
    summary: 'Adds two four-bit numbers and a carry in, giving four sum bits and a carry out.',
    model:
      'Four full adders in a ripple, in three-valued logic: a sum bit is unknown only where an unknown input decides it. The carry is not the fast carry of the real part: it is delayed as a whole, 24 ns.',
    reference: 'SN74LS83A data sheet (Texas Instruments)',
  },
  '7485': {
    title: '4-bit magnitude comparator',
    tags: ['comparator', 'magnitude', 'cascade', 'arithmetic'],
    summary:
      'Compares two four-bit numbers: A greater than B, equal, or less than B, with cascade inputs.',
    model:
      'The function table of the data sheet: the magnitude decides the outputs unless the numbers are equal, when the cascade inputs do.',
    reference: 'SN74LS85 data sheet (Texas Instruments)',
  },
  '7447': {
    title: 'BCD to seven-segment decoder / driver',
    tags: ['seven segment', 'decoder', 'display', 'bcd', 'driver'],
    summary:
      'Decodes a four-bit BCD digit to the seven segments of a common-anode display, active low.',
    model:
      'The segments of the 7447A for the digits 0 to 9 on active-low outputs (a lit segment is low), with the lamp test, the blanking input and the ripple blanking. The inputs 10 to 15 show nothing: the real part shows six odd shapes. The ripple-blanking output is not modelled, so pin 4 is an input only. The outputs are driven by the family, not open collector: the segment current goes through the display’s resistor.',
    reference: 'SN74LS47 data sheet (Texas Instruments)',
  },
  BIN2BCD: {
    title: '6-bit binary to BCD converter (teaching part)',
    tags: ['converter', 'binary', 'bcd', 'double dabble', 'shift and add 3', 'arithmetic'],
    summary: 'Converts a six-bit binary number, 0 to 63, to two BCD digits: tens and units.',
    model:
      'The shift-and-add-3 algorithm worked as a function of the six inputs. It is a teaching part with no counterpart in the 74 series: its package is a 16-pin DIP of its own.',
    reference: 'Shift-and-add-3 (double dabble) algorithm',
    simplifications: [
      'A part for the laboratory only: the 74184 and 74185 of the real family have other pins.',
    ],
  },
};

const pinFunction = (spec: CellSpec, p: string): [string, string] => {
  if (p === spec.vcc) return ['VCC', 'The supply, 5 V.'];
  if (p === spec.gnd) return ['GND', 'Ground.'];
  const name = spec.labels[p];
  if (name === undefined) return ['NC', 'Not connected.'];
  return [name, spec.outputs.includes(p) ? 'Output.' : 'Input.'];
};

const cellLogic: LibraryEntry[] = Object.entries(CELL_ENTRIES).map(([id, info]) => {
  const spec = NEW_CELLS[id]!;
  const pins = Array.from({ length: spec.pins }, (_, i) => String(i + 1)).map(
    (n): [string, string, string] => {
      const [name, fn] = pinFunction(spec, n);
      return [n, name, info.notes?.[n] ?? fn];
    },
  );
  return entry({
    id,
    name: `${id} ${info.title}`,
    group: 'logic-ic',
    tags: ['logic', 'ttl', ...info.tags],
    type: spec.pins === 14 ? 'ic-dip14' : 'ic-dip16',
    preset: { device: id },
    summary: info.summary,
    package: `DIP-${spec.pins}`,
    pins: numbered(pins),
    limits: [
      fig('Supply', '4.5 V to 5.5 V'),
      fig('VIL / VIH', '0.8 V / 2.0 V'),
      fig('Icc', `${(spec.supplyCurrent * 1000).toFixed(0)} mA typical`),
    ],
    fidelity: 'behavioural',
    model: info.model,
    simplifications: info.simplifications ?? [
      'One set of output levels for the family. The delays are the typical figures of the data sheet, entered from memory and not re-read from it.',
    ],
    unsupported: ['The maximum clock frequency, and the load that a part can drive.'],
    reference: info.reference,
    figures: [fig('Package', `DIP-${spec.pins}`), fig('VIL / VIH', '0.8 V / 2.0 V')],
  });
});

export const ENTRIES: readonly LibraryEntry[] = [
  ...passive,
  ...semiconductors,
  ...analog,
  adjustable,
  ...logic,
  ...cellLogic,
  ...digitalIo,
  ...instruments,
];

/**
 * The digital kernel (docs/virtual-lab/04 section 10): the logic of the 74-series parts of the bench, apart from the
 * circuit they are in. It knows nothing of nets or solutions. It is given the voltage of each input pin as a level, and
 * answers with what each output pin drives and what the part remembers.
 *
 * Levels have three values, `0`, `1` and `X` (a voltage in the band between the two thresholds, or a result that
 * depends on one). An output drives `H`, `L`, `X` (an undefined voltage, about 1.5 V) or `Z` (nothing: the part has no
 * supply). The coupling to the analog circuit is at the pins and is made by the netlist: an input pin reads its voltage
 * against the ground pin of the part, and an output pin is a source with a resistance.
 *
 * What is modelled: the thresholds and output levels of the 74LS family, the supply range, the truth tables, the
 * edge-triggered memory of flip-flops and counters and their asynchronous inputs. What is not: propagation delay
 * (a change of an input is a change of the output at once), set-up and hold times, and the state that a real part
 * powers up in (here, zero).
 */

import { NEW_CELLS, packFields, unpackFields } from './digital/cells.ts';
import type { CellSpec } from './digital/cells.ts';

export type Level = 0 | 1 | 'X';
export type Drive = 'H' | 'L' | 'X' | 'Z';

/** An input is low below this voltage and high above the next one, measured from the ground pin of the part. */
export const V_IL = 0.8;
export const V_IH = 2.0;
/** The supply between which the part works as the table says, and the one below which it is not powered at all. */
export const VCC_MIN = 4.5;
export const VCC_MAX = 5.5;
export const VCC_OFF = 2.5;
/** The supply above which a part of this family is beyond what it can take. */
export const VCC_ABSOLUTE = 7;

/** The output when high is this far below the supply, through this resistance; when low it is this far above ground. */
export const HIGH_DROP = 1.6;
export const HIGH_RESISTANCE = 100;
export const LOW_VOLTS = 0.25;
export const LOW_RESISTANCE = 12;
/** An undefined output sits here, through this resistance, so that what reads it finds an undefined level too. */
export const UNDEFINED_VOLTS = 1.5;
export const UNDEFINED_RESISTANCE = 500;
/**
 * Each input is tied to the supply through this resistance, so that an input left alone reads high, as a 74LS input does.
 * 12.5 kΩ gives 0.37 mA out of an input held at 0.4 V on 5 V, inside the data sheet's limit of 0.4 mA (IIL, SN74LS00).
 */
export const INPUT_PULL_UP = 12_500;

export function readLevel(volts: number): Level {
  if (volts <= V_IL) return 0;
  if (volts >= V_IH) return 1;
  return 'X';
}

export type PowerMode = 'off' | 'range' | 'ok';

export function powerMode(volts: number): PowerMode {
  if (!(volts >= VCC_OFF)) return 'off';
  return volts >= VCC_MIN && volts <= VCC_MAX ? 'ok' : 'range';
}

// ---------------------------------------------------------------------------------------------------------------
// The functions of three-valued logic

const not = (a: Level): Level => (a === 'X' ? 'X' : a === 0 ? 1 : 0);
const and = (a: Level, b: Level): Level => (a === 0 || b === 0 ? 0 : a === 1 && b === 1 ? 1 : 'X');
const or = (a: Level, b: Level): Level => (a === 1 || b === 1 ? 1 : a === 0 && b === 0 ? 0 : 'X');
const xor = (a: Level, b: Level): Level => (a === 'X' || b === 'X' ? 'X' : a === b ? 0 : 1);

export type GateOp = 'NAND' | 'NOR' | 'NOT' | 'AND' | 'OR' | 'XOR';

export function gate(op: GateOp, a: Level, b: Level = a): Level {
  switch (op) {
    case 'NAND':
      return not(and(a, b));
    case 'NOR':
      return not(or(a, b));
    case 'NOT':
      return not(a);
    case 'AND':
      return and(a, b);
    case 'OR':
      return or(a, b);
    case 'XOR':
      return xor(a, b);
  }
}

const driveOf = (l: Level): Drive => (l === 'X' ? 'X' : l === 1 ? 'H' : 'L');

// ---------------------------------------------------------------------------------------------------------------
// The devices

export interface GateUnit {
  inputs: readonly string[];
  output: string;
}

interface Common {
  name: string;
  /** The package: 14 pins, or 16. */
  pins: 14 | 16;
  /** The supply pins. */
  vcc: string;
  gnd: string;
  /** The supply current at 5 V, in amperes. */
  supplyCurrent: number;
  /** The pins that read a level, and the pins that drive one. */
  inputs: readonly string[];
  outputs: readonly string[];
}

/** What a combinational part drives: a level for each of its output pins, from the level of each pin. */
export type CombinationalFunction = (level: (pin: string) => Level) => Record<string, Level>;

export type LogicDevice =
  | (Common & { kind: 'gates'; op: GateOp; units: readonly GateUnit[] })
  | (Common & { kind: 'dff' })
  | (Common & { kind: 'counter' })
  | (Common & { kind: 'shift' })
  | (Common & { kind: 'comb'; fn: CombinationalFunction })
  /** A part described as a cell of the digital laboratory (`digital/cells.ts`): the same definition runs here and in the event-driven simulator. */
  | (Common & { kind: 'cell'; cell: CellSpec });

const QUAD: readonly GateUnit[] = [
  { inputs: ['1', '2'], output: '3' },
  { inputs: ['4', '5'], output: '6' },
  { inputs: ['9', '10'], output: '8' },
  { inputs: ['12', '13'], output: '11' },
];
const QUAD_NOR: readonly GateUnit[] = [
  { inputs: ['2', '3'], output: '1' },
  { inputs: ['5', '6'], output: '4' },
  { inputs: ['8', '9'], output: '10' },
  { inputs: ['11', '12'], output: '13' },
];
const HEX: readonly GateUnit[] = [
  { inputs: ['1'], output: '2' },
  { inputs: ['3'], output: '4' },
  { inputs: ['5'], output: '6' },
  { inputs: ['9'], output: '8' },
  { inputs: ['11'], output: '10' },
  { inputs: ['13'], output: '12' },
];

function gates(
  name: string,
  op: GateOp,
  units: readonly GateUnit[],
  supplyCurrent: number,
): LogicDevice {
  return {
    kind: 'gates',
    pins: 14,
    name,
    op,
    units,
    vcc: '14',
    gnd: '7',
    supplyCurrent,
    inputs: units.flatMap((u) => u.inputs),
    outputs: units.map((u) => u.output),
  };
}

/** The two flip-flops of the 7474, by the pins of each. */
export const DFF_UNITS = [
  { clr: '1', d: '2', clk: '3', pre: '4', q: '5', qn: '6' },
  { clr: '13', d: '12', clk: '11', pre: '10', q: '9', qn: '8' },
] as const;

/** The pins of the 7493: two clocks, two resets, and the four outputs, the first of which is a stage of its own. */
export const COUNTER_PINS = {
  ckA: '14',
  ckB: '1',
  reset: ['2', '3'],
  q: ['12', '9', '8', '11'],
} as const;

/** The pins of the 74164: two data inputs, the clock, the clear (active low), and the eight outputs QA to QH. */
export const SHIFT_PINS = {
  data: ['1', '2'],
  clock: '8',
  clear: '9',
  q: ['3', '4', '5', '6', '10', '11', '12', '13'],
} as const;

const bitOf = (level: Level): number | undefined => (level === 'X' ? undefined : level);
const lowOf = (level: Level): Level => not(level);

/**
 * The combinational parts, by their data sheets. Each is a function of the levels of its pins. An input that is not a
 * level (between the thresholds) makes the outputs it decides undefined, and the ones it does not decide stay defined.
 */
function number3(
  level: (pin: string) => Level,
  pins: readonly [string, string, string],
): number | undefined {
  const bits = pins.map((p) => bitOf(level(p)));
  if (bits.some((b) => b === undefined)) return undefined;
  return (bits[0] as number) + 2 * (bits[1] as number) + 4 * (bits[2] as number);
}

/** The 74138: outputs low for the selected one when G1 is high and G2A and G2B are low. A, B, C are pins 1, 2, 3. */
const decoder38: CombinationalFunction = (level) => {
  const pins = ['15', '14', '13', '12', '11', '10', '9', '7'];
  const enable = and(level('6'), and(not(level('4')), not(level('5'))));
  const out: Record<string, Level> = {};
  if (enable === 0) {
    for (const p of pins) out[p] = 1;
    return out;
  }
  const n = number3(level, ['1', '2', '3']);
  pins.forEach((p, i) => {
    out[p] = n === undefined || enable === 'X' ? 'X' : i === n ? 0 : 1;
  });
  return out;
};

/** The 74139: two decoders of two lines to four, each with an enable that is low. */
const decoder24: CombinationalFunction = (level) => {
  const out: Record<string, Level> = {};
  for (const [g, a, b, ys] of [
    ['1', '2', '3', ['4', '5', '6', '7']],
    ['15', '14', '13', ['12', '11', '10', '9']],
  ] as const) {
    const enable = not(level(g));
    const abits = [bitOf(level(a)), bitOf(level(b))];
    ys.forEach((p, i) => {
      if (enable === 0) out[p] = 1;
      else if (enable === 'X' || abits.some((x) => x === undefined)) out[p] = 'X';
      else out[p] = i === (abits[0] as number) + 2 * (abits[1] as number) ? 0 : 1;
    });
  }
  return out;
};

/**
 * The 74148: eight lines to three, with priority to the highest, all active low. Inputs 0 to 7 are pins 10, 11, 12, 13,
 * 1, 2, 3, 4; EI is pin 5; the outputs A0, A1, A2, GS and EO are pins 9, 7, 6, 14, 15.
 */
const encoder83: CombinationalFunction = (level) => {
  const inputs = ['10', '11', '12', '13', '1', '2', '3', '4'];
  const ei = level('5');
  if (ei === 1) return { '9': 1, '7': 1, '6': 1, '14': 1, '15': 1 };
  if (ei === 'X') return { '9': 'X', '7': 'X', '6': 'X', '14': 'X', '15': 'X' };
  const levels = inputs.map((p) => level(p));
  // The highest input that is low wins. A level that is not one, above it, leaves the answer unknown.
  for (let n = 7; n >= 0; n -= 1) {
    const l = levels[n]!;
    if (l === 'X') return { '9': 'X', '7': 'X', '6': 'X', '14': 'X', '15': 'X' };
    if (l === 0) {
      const code = 7 - n;
      return {
        '9': (code & 1 ? 1 : 0) as Level,
        '7': (code & 2 ? 1 : 0) as Level,
        '6': (code & 4 ? 1 : 0) as Level,
        '14': 0,
        '15': 1,
      };
    }
  }
  // No input is low: nothing to encode, and the enable output says so.
  return { '9': 1, '7': 1, '6': 1, '14': 1, '15': 0 };
};

/** The 74151: eight to one. D0 to D7 are pins 4, 3, 2, 1, 15, 14, 13, 12; A, B, C are 11, 10, 9; the strobe is pin 7 (low enables). */
const mux81: CombinationalFunction = (level) => {
  const data = ['4', '3', '2', '1', '15', '14', '13', '12'];
  const strobe = level('7');
  let y: Level;
  if (strobe === 1) y = 0;
  else if (strobe === 'X') y = 'X';
  else {
    const n = number3(level, ['11', '10', '9']);
    y = n === undefined ? 'X' : level(data[n]!);
  }
  return { '5': y, '6': lowOf(y) };
};

/** The 74153: two multiplexers of four to one with the select lines A (pin 14) and B (pin 2) in common. */
const mux41: CombinationalFunction = (level) => {
  const out: Record<string, Level> = {};
  const select = [bitOf(level('14')), bitOf(level('2'))];
  for (const [g, inputs, y] of [
    ['1', ['6', '5', '4', '3'], '7'],
    ['15', ['10', '11', '12', '13'], '9'],
  ] as const) {
    const strobe = level(g);
    if (strobe === 1) out[y] = 0;
    else if (strobe === 'X' || select.some((s) => s === undefined)) out[y] = 'X';
    else out[y] = level(inputs[(select[0] as number) + 2 * (select[1] as number)]!);
  }
  return out;
};

function combinational(
  name: string,
  spec: {
    inputs: readonly string[];
    outputs: readonly string[];
    supplyCurrent: number;
    fn: CombinationalFunction;
  },
): LogicDevice {
  return {
    kind: 'comb',
    pins: 16,
    name,
    vcc: '16',
    gnd: '8',
    supplyCurrent: spec.supplyCurrent,
    inputs: spec.inputs,
    outputs: spec.outputs,
    fn: spec.fn,
  };
}

/** A device that is a cell: its pins and supply from the cell, which says what it does. */
export function cellDevice(cell: CellSpec): LogicDevice {
  return {
    kind: 'cell',
    cell,
    name: cell.name,
    pins: cell.pins,
    vcc: cell.vcc,
    gnd: cell.gnd,
    supplyCurrent: cell.supplyCurrent,
    inputs: cell.inputs,
    outputs: cell.outputs,
  };
}

export const LOGIC_DEVICES: Readonly<Record<string, LogicDevice>> = {
  '7400': gates('7400', 'NAND', QUAD, 4e-3),
  '7402': gates('7402', 'NOR', QUAD_NOR, 5.4e-3),
  '7404': gates('7404', 'NOT', HEX, 6e-3),
  '7408': gates('7408', 'AND', QUAD, 8e-3),
  '7432': gates('7432', 'OR', QUAD, 10e-3),
  '7486': gates('7486', 'XOR', QUAD, 10e-3),
  '7474': {
    kind: 'dff',
    pins: 14,
    name: '7474',
    vcc: '14',
    gnd: '7',
    supplyCurrent: 4e-3,
    inputs: DFF_UNITS.flatMap((u) => [u.clr, u.d, u.clk, u.pre]),
    outputs: DFF_UNITS.flatMap((u) => [u.q, u.qn]),
  },
  '7493': {
    kind: 'counter',
    pins: 14,
    name: '7493',
    vcc: '5',
    gnd: '10',
    supplyCurrent: 9e-3,
    inputs: [COUNTER_PINS.ckA, COUNTER_PINS.ckB, ...COUNTER_PINS.reset],
    outputs: [...COUNTER_PINS.q],
  },
  '74164': {
    kind: 'shift',
    pins: 14,
    name: '74164',
    vcc: '14',
    gnd: '7',
    supplyCurrent: 17e-3,
    inputs: [...SHIFT_PINS.data, SHIFT_PINS.clock, SHIFT_PINS.clear],
    outputs: [...SHIFT_PINS.q],
  },
  '74138': combinational('74138', {
    inputs: ['1', '2', '3', '4', '5', '6'],
    outputs: ['15', '14', '13', '12', '11', '10', '9', '7'],
    supplyCurrent: 6e-3,
    fn: decoder38,
  }),
  '74139': combinational('74139', {
    inputs: ['1', '2', '3', '13', '14', '15'],
    outputs: ['4', '5', '6', '7', '12', '11', '10', '9'],
    supplyCurrent: 7e-3,
    fn: decoder24,
  }),
  '74148': combinational('74148', {
    inputs: ['10', '11', '12', '13', '1', '2', '3', '4', '5'],
    outputs: ['9', '7', '6', '14', '15'],
    supplyCurrent: 6e-3,
    fn: encoder83,
  }),
  '74151': combinational('74151', {
    inputs: ['4', '3', '2', '1', '15', '14', '13', '12', '11', '10', '9', '7'],
    outputs: ['5', '6'],
    supplyCurrent: 6e-3,
    fn: mux81,
  }),
  '74153': combinational('74153', {
    inputs: ['1', '6', '5', '4', '3', '14', '2', '15', '10', '11', '12', '13'],
    outputs: ['7', '9'],
    supplyCurrent: 6e-3,
    fn: mux41,
  }),
  // The parts of the digital laboratory (Phase 8), each defined once as a cell.
  ...Object.fromEntries(Object.entries(NEW_CELLS).map(([name, cell]) => [name, cellDevice(cell)])),
};

export const LOGIC_DEVICE_NAMES: readonly string[] = Object.keys(LOGIC_DEVICES);
/** The devices of the 14-pin package, and of the 16-pin one. */
export const LOGIC_DEVICE_NAMES_14: readonly string[] = LOGIC_DEVICE_NAMES.filter(
  (n) => LOGIC_DEVICES[n]!.pins === 14,
);
export const LOGIC_DEVICE_NAMES_16: readonly string[] = LOGIC_DEVICE_NAMES.filter(
  (n) => LOGIC_DEVICES[n]!.pins === 16,
);

export const logicDeviceOf = (device: unknown): LogicDevice | undefined =>
  typeof device === 'string' ? LOGIC_DEVICES[device] : undefined;

// ---------------------------------------------------------------------------------------------------------------
// What a part remembers

/**
 * The memory of a flip-flop or a counter, as two whole numbers that are kept in the part's settings so that they are saved
 * with the bench. `state`: for the 7474 the output of the first flip-flop plus three times that of the second, each 0, 1
 * or 2 (undefined); for the 7493 the count, 0 to 15. `clock`: the level each clock input had when last looked at, one bit
 * each, and the bit worth 16 which says the part has been powered and looked at, so that the supply coming on is not
 * taken for a clock edge.
 */
export interface Memory {
  state: number;
  clock: number;
}

export const ARMED = 16;
export const MEMORY_START: Memory = { state: 0, clock: 0 };

export const memoryEqual = (a: Memory, b: Memory): boolean =>
  a.state === b.state && a.clock === b.clock;

export type Levels = Readonly<Record<string, Level>>;

const q = (state: number, unit: number): number => (unit === 0 ? state % 3 : Math.floor(state / 3));
const withQ = (state: number, unit: number, value: number): number =>
  unit === 0 ? state - (state % 3) + value : (state % 3) + 3 * value;
const levelOfQ = (v: number): Level => (v === 2 ? 'X' : v === 1 ? 1 : 0);
const bit = (clock: number, n: number): Level => ((clock >> n) & 1) as Level;
const setBit = (clock: number, n: number, value: 0 | 1): number =>
  value === 1 ? clock | (1 << n) : clock & ~(1 << n);

/** What an output pin drives for a memory, with the asynchronous inputs already applied to it. */
export interface Evaluation {
  memory: Memory;
  drives: Readonly<Record<string, Drive>>;
}

/** The drives of the outputs that follow from the memory alone: what a flip-flop or a counter shows before anything is read. */
export function drivesOfMemory(device: LogicDevice, memory: Memory): Record<string, Drive> {
  const out: Record<string, Drive> = {};
  if (device.kind === 'dff') {
    DFF_UNITS.forEach((u, k) => {
      const v = levelOfQ(q(memory.state, k));
      out[u.q] = driveOf(v);
      out[u.qn] = driveOf(not(v));
    });
  } else if (device.kind === 'counter') {
    COUNTER_PINS.q.forEach((pin, n) => {
      out[pin] = (memory.state >> n) & 1 ? 'H' : 'L';
    });
  } else if (device.kind === 'shift') {
    SHIFT_PINS.q.forEach((pin, n) => {
      out[pin] = (memory.state >> n) & 1 ? 'H' : 'L';
    });
  } else if (device.kind === 'cell' && device.cell.radix.length > 0) {
    // What the memory shows with every input high: the state a part has before its inputs have been read.
    const r = device.cell.settle(unpackFields(memory.state, device.cell.radix), () => 1);
    for (const pin of device.outputs) out[pin] = driveOf(r.out[pin] ?? 'X');
  } else {
    for (const pin of device.outputs) out[pin] = 'Z';
  }
  return out;
}

const resetting = (levels: Levels): boolean =>
  levels[COUNTER_PINS.reset[0]] === 1 && levels[COUNTER_PINS.reset[1]] === 1;

/**
 * What the part drives, and what it remembers after the inputs that act at once (the clear and preset of a flip-flop, the
 * reset of a counter, and a supply that is off). A part that is below its supply range drives undefined levels; one that is
 * off drives nothing and forgets.
 */
export function evaluate(
  device: LogicDevice,
  memory: Memory,
  levels: Levels,
  mode: PowerMode,
): Evaluation {
  if (mode === 'off') {
    const drives: Record<string, Drive> = {};
    for (const pin of device.outputs) drives[pin] = 'Z';
    return { memory: MEMORY_START, drives };
  }
  if (mode === 'range') {
    const drives: Record<string, Drive> = {};
    for (const pin of device.outputs) drives[pin] = 'X';
    return { memory, drives };
  }
  const level = (pin: string): Level => levels[pin] ?? 'X';
  if (device.kind === 'gates') {
    const drives: Record<string, Drive> = {};
    for (const unit of device.units) {
      drives[unit.output] = driveOf(
        gate(device.op, level(unit.inputs[0]!), level(unit.inputs[1] ?? unit.inputs[0]!)),
      );
    }
    return { memory, drives };
  }
  if (device.kind === 'cell') {
    const r = device.cell.settle(unpackFields(memory.state, device.cell.radix), level);
    const drives: Record<string, Drive> = {};
    for (const pin of device.outputs) drives[pin] = driveOf(r.out[pin] ?? 'X');
    return {
      memory: { state: packFields(r.fields, device.cell.radix), clock: memory.clock },
      drives,
    };
  }
  if (device.kind === 'comb') {
    const result = device.fn(level);
    const drives: Record<string, Drive> = {};
    for (const pin of device.outputs) drives[pin] = driveOf(result[pin] ?? 'X');
    return { memory, drives };
  }
  if (device.kind === 'shift') {
    // The clear is asynchronous and active low. What the register holds at power on is unknown on a real part; here it is
    // zero, as if it had been cleared.
    const next = level(SHIFT_PINS.clear) === 0 ? { state: 0, clock: memory.clock } : memory;
    return { memory: next, drives: drivesOfMemory(device, next) };
  }
  if (device.kind === 'dff') {
    let state = memory.state;
    const both: boolean[] = [];
    DFF_UNITS.forEach((u, k) => {
      const clear = level(u.clr);
      const preset = level(u.pre);
      both[k] = clear === 0 && preset === 0;
      if (both[k]) state = withQ(state, k, 1);
      else if (clear === 0 && preset === 1) state = withQ(state, k, 0);
      else if (preset === 0 && clear === 1) state = withQ(state, k, 1);
      else if (clear !== 1 || preset !== 1) state = withQ(state, k, 2);
    });
    const next = { state, clock: memory.clock };
    const drives = drivesOfMemory(device, next) as Record<string, Drive>;
    DFF_UNITS.forEach((u, k) => {
      // Clear and preset together put a one on both outputs. What the flip-flop holds after that is taken as one.
      if (both[k]) drives[u.qn] = 'H';
    });
    return { memory: next, drives };
  }
  const next = resetting(levels) ? { state: 0, clock: memory.clock } : memory;
  return { memory: next, drives: drivesOfMemory(device, next) };
}

/**
 * What a flip-flop or a counter remembers after its clock inputs have been looked at, on a bench that has settled
 * otherwise. A clock input is read against the level it had last time: the 7474 takes its data on a rise, the 7493 counts
 * on a fall. A part that has not been looked at since it was powered takes the levels as they are and arms itself, so that
 * the supply coming on is not an edge. Pure logic parts have no clock.
 */
export function clocked(
  device: LogicDevice,
  memory: Memory,
  levels: Levels,
  mode: PowerMode,
): Memory {
  if (mode !== 'ok' || device.kind === 'gates' || device.kind === 'comb') return memory;
  if (device.kind === 'cell') return clockedCell(device.cell, memory, levels);
  const level = (pin: string): Level => levels[pin] ?? 'X';
  const pins =
    device.kind === 'dff'
      ? DFF_UNITS.map((u) => u.clk)
      : device.kind === 'shift'
        ? [SHIFT_PINS.clock]
        : [COUNTER_PINS.ckA, COUNTER_PINS.ckB];
  let clock = memory.clock;
  let state = memory.state;
  if ((memory.clock & ARMED) === 0) {
    pins.forEach((pin, n) => {
      clock = setBit(clock, n, level(pin) === 1 ? 1 : 0);
    });
    return { state, clock: clock | ARMED };
  }
  pins.forEach((pin, n) => {
    const now = level(pin);
    if (now === 'X') return;
    const last = bit(memory.clock, n);
    clock = setBit(clock, n, now);
    if (device.kind === 'shift') {
      // On a rise of the clock, with the clear not asserted, every bit moves one place and the data comes in at QA.
      if (last === 0 && now === 1 && level(SHIFT_PINS.clear) === 1) {
        const data = and(level(SHIFT_PINS.data[0]), level(SHIFT_PINS.data[1])) === 1 ? 1 : 0;
        state = ((state << 1) & 0xff) | data;
      }
    } else if (device.kind === 'dff') {
      const u = DFF_UNITS[n]!;
      if (last === 0 && now === 1 && level(u.clr) === 1 && level(u.pre) === 1) {
        const d = level(u.d);
        state = withQ(state, n, d === 'X' ? 2 : d);
      }
    } else if (last === 1 && now === 0 && !resetting(levels)) {
      // The first clock is the first stage; the second counts the other three stages, which are bits 1 to 3.
      state = n === 0 ? state ^ 1 : (state & 1) | (((((state >> 1) + 1) & 7) << 1) & 14);
    }
  });
  return { state, clock };
}

/** The clock edges of a part defined as a cell, looked at against the level each clock had last time, as for the older parts. */
function clockedCell(cell: CellSpec, memory: Memory, levels: Levels): Memory {
  if (cell.clocks.length === 0 || cell.edge === undefined) return memory;
  const level = (pin: string): Level => levels[pin] ?? 'X';
  let clock = memory.clock;
  if ((memory.clock & ARMED) === 0) {
    cell.clocks.forEach((c, n) => {
      clock = setBit(clock, n, level(c.pin) === 1 ? 1 : 0);
    });
    return { state: memory.state, clock: clock | ARMED };
  }
  let fields = unpackFields(memory.state, cell.radix);
  cell.clocks.forEach((c, n) => {
    const now = level(c.pin);
    if (now === 'X') return;
    const last = bit(memory.clock, n);
    clock = setBit(clock, n, now);
    const acts = c.edge === 'rise' ? last === 0 && now === 1 : last === 1 && now === 0;
    if (acts) fields = cell.edge!(fields, level, n);
  });
  return { state: packFields(fields, cell.radix), clock };
}

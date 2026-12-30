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
  /** The supply pins. */
  vcc: string;
  gnd: string;
  /** The supply current at 5 V, in amperes. */
  supplyCurrent: number;
  /** The pins that read a level, and the pins that drive one. */
  inputs: readonly string[];
  outputs: readonly string[];
}

export type LogicDevice =
  | (Common & { kind: 'gates'; op: GateOp; units: readonly GateUnit[] })
  | (Common & { kind: 'dff' })
  | (Common & { kind: 'counter' });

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

export const LOGIC_DEVICES: Readonly<Record<string, LogicDevice>> = {
  '7400': gates('7400', 'NAND', QUAD, 4e-3),
  '7402': gates('7402', 'NOR', QUAD_NOR, 5.4e-3),
  '7404': gates('7404', 'NOT', HEX, 6e-3),
  '7408': gates('7408', 'AND', QUAD, 8e-3),
  '7432': gates('7432', 'OR', QUAD, 10e-3),
  '7486': gates('7486', 'XOR', QUAD, 10e-3),
  '7474': {
    kind: 'dff',
    name: '7474',
    vcc: '14',
    gnd: '7',
    supplyCurrent: 4e-3,
    inputs: DFF_UNITS.flatMap((u) => [u.clr, u.d, u.clk, u.pre]),
    outputs: DFF_UNITS.flatMap((u) => [u.q, u.qn]),
  },
  '7493': {
    kind: 'counter',
    name: '7493',
    vcc: '5',
    gnd: '10',
    supplyCurrent: 9e-3,
    inputs: [COUNTER_PINS.ckA, COUNTER_PINS.ckB, ...COUNTER_PINS.reset],
    outputs: [...COUNTER_PINS.q],
  },
};

export const LOGIC_DEVICE_NAMES: readonly string[] = Object.keys(LOGIC_DEVICES);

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
  if (mode !== 'ok' || device.kind === 'gates') return memory;
  const level = (pin: string): Level => levels[pin] ?? 'X';
  const pins =
    device.kind === 'dff' ? DFF_UNITS.map((u) => u.clk) : [COUNTER_PINS.ckA, COUNTER_PINS.ckB];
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
    if (device.kind === 'dff') {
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

import {
  and,
  andAll,
  bitOf,
  bitsOf,
  fieldOf,
  levelOfField,
  not,
  numberOf,
  or,
  orAll,
  xor,
} from './levels.ts';
import type { Level, LevelFn } from './levels.ts';

/**
 * The parts of the digital laboratory as cells (docs/DIGITAL_LAB.md section 3). A cell is what one package of 74-series logic
 * is: its pins, what it remembers, what its outputs are for what it remembers and what it reads, what a clock edge does to
 * what it remembers, and how long each of these takes. It is a pure description. The event-driven simulator runs it with the
 * delays, and the bench runs it without them (`logic.ts`, kind `cell`) to find the state a circuit settles to, so a part has
 * one definition and the two cannot disagree about what it does.
 *
 * What a part remembers is a list of small whole numbers (`fields`), each less than its radix, so that it can be kept in
 * the part's settings as one number and saved with the bench. A stored bit is 0, 1, or 2 for unknown.
 */

export interface ClockSpec {
  pin: string;
  /** The edge that acts: a flip-flop of the 7474 takes its data on a rise, a 7493 counts on a fall. */
  edge: 'rise' | 'fall';
}

/** A delay in nanoseconds for the output going high and going low. */
export interface Delay {
  lh: number;
  hl: number;
}

export type Cause = 'input' | 'clock' | 'async';

export interface SetupCheck {
  /** The index of the clock, the pins whose levels have to be steady around its active edge, and the times in nanoseconds. */
  clock: number;
  pins: readonly string[];
  setup: number;
  hold: number;
}

export interface Settled {
  fields: number[];
  out: Record<string, Level>;
}

export interface CellSpec {
  name: string;
  /** 14 or 16 pins, and the supply pins. */
  pins: 14 | 16;
  vcc: string;
  gnd: string;
  supplyCurrent: number;
  inputs: readonly string[];
  outputs: readonly string[];
  /** The name of a pin as the data sheet gives it, for a person reading a timing diagram. */
  labels: Readonly<Record<string, string>>;
  clocks: readonly ClockSpec[];
  /** The inputs that act at once, without a clock: preset, clear, load of an asynchronous counter. */
  async: readonly string[];
  radix: readonly number[];
  /** The value of each field that means unknown, or undefined for a field that cannot be unknown. */
  unknown: readonly (number | undefined)[];
  /** The outputs, and the state after the inputs that act at once. */
  settle(fields: readonly number[], level: LevelFn): Settled;
  /** The state after an active edge of the clock `n`, from the levels before it. */
  edge?(fields: readonly number[], level: LevelFn, clock: number): number[];
  /** The time from a change to the output pin changing, by what caused it. */
  delay(pin: string, cause: Cause): Delay;
  checks?: readonly SetupCheck[];
  /** The narrowest pulse a clock pin takes, in nanoseconds, high and low. */
  minPulse?: { high: number; low: number };
}

// ---------------------------------------------------------------------------------------------------------------
// Memory

const radixMultipliers = (radix: readonly number[]): number[] => {
  const m: number[] = [];
  let acc = 1;
  for (const r of radix) {
    m.push(acc);
    acc *= r;
  }
  return m;
};

/** The fields as the one number kept with the part: the first field is the least significant. */
export function packFields(fields: readonly number[], radix: readonly number[]): number {
  const m = radixMultipliers(radix);
  return fields.reduce(
    (sum, f, i) => sum + Math.min(Math.max(0, Math.trunc(f)), radix[i]! - 1) * m[i]!,
    0,
  );
}

export function unpackFields(state: number, radix: readonly number[]): number[] {
  const out: number[] = [];
  let rest = Math.max(0, Math.trunc(state));
  for (const r of radix) {
    out.push(rest % r);
    rest = Math.floor(rest / r);
  }
  return out;
}

/** The number of states a cell can be in: the most that its memory can hold. */
export const stateCount = (spec: CellSpec): number => spec.radix.reduce((a, r) => a * r, 1);

/** The fields of a part that has just been powered: all zero. */
export const startFields = (spec: CellSpec): number[] => spec.radix.map(() => 0);

/** The state after a timing violation: every stored bit unknown. A counter that is not a row of bits goes to its unknown value. */
export function violated(spec: CellSpec, fields: readonly number[]): number[] {
  return fields.map((f, i) => spec.unknown[i] ?? f);
}

// ---------------------------------------------------------------------------------------------------------------
// Pieces

const d = (lh: number, hl: number = lh): Delay => ({ lh, hl });

const make = (
  spec: Omit<CellSpec, 'labels' | 'async' | 'clocks' | 'radix' | 'delay' | 'unknown'> &
    Partial<Pick<CellSpec, 'labels' | 'async' | 'clocks' | 'radix' | 'delay' | 'unknown'>>,
): CellSpec => ({
  labels: {},
  async: [],
  clocks: [],
  radix: [],
  delay: () => d(15, 15),
  // A field of three values is a stored bit, whose third value is unknown.
  unknown: (spec.radix ?? []).map((r) => (r === 3 ? 2 : undefined)),
  ...spec,
});

export type GateKind = 'AND' | 'OR' | 'NAND' | 'NOR' | 'XOR' | 'XNOR' | 'NOT' | 'BUF';

/** A gate on any number of inputs: XOR is odd parity, XNOR even. */
export function gateOf(op: GateKind, inputs: readonly Level[]): Level {
  const a = inputs[0]!;
  switch (op) {
    case 'BUF':
      return a;
    case 'NOT':
      return not(a);
    case 'AND':
      return andAll(inputs);
    case 'NAND':
      return not(andAll(inputs));
    case 'OR':
      return orAll(inputs);
    case 'NOR':
      return not(orAll(inputs));
    case 'XOR':
      return inputs.reduce<Level>((x, y) => xor(x, y), 0);
    case 'XNOR':
      return not(inputs.reduce<Level>((x, y) => xor(x, y), 0));
  }
}

/** The typical delays of a 74LS gate, in nanoseconds (rising, falling), from the data sheets. */
export const GATE_DELAY: Record<GateKind, Delay> = {
  NOT: d(9, 10),
  BUF: d(14, 14),
  NAND: d(9, 10),
  NOR: d(10, 10),
  AND: d(8, 10),
  OR: d(14, 14),
  XOR: d(12, 10),
  XNOR: d(12, 10),
};

export interface GateUnitSpec {
  inputs: readonly string[];
  output: string;
}

export function gateCell(
  name: string,
  op: GateKind,
  units: readonly GateUnitSpec[],
  supplyCurrent: number,
): CellSpec {
  return make({
    name,
    pins: 14,
    vcc: '14',
    gnd: '7',
    supplyCurrent,
    inputs: units.flatMap((u) => u.inputs),
    outputs: units.map((u) => u.output),
    // 1A, 1B, 1Y for the first gate, and so on.
    labels: Object.fromEntries(
      units.flatMap((u, k) => [
        ...u.inputs.map((p, i) => [p, `${k + 1}${'ABC'[i] ?? 'D'}`] as const),
        [u.output, `${k + 1}Y`] as const,
      ]),
    ),
    settle: (fields, level) => ({
      fields: [...fields],
      out: Object.fromEntries(
        units.map((u) => [
          u.output,
          gateOf(
            op,
            u.inputs.map((p) => level(p)),
          ),
        ]),
      ),
    }),
    delay: () => GATE_DELAY[op],
  });
}

/** A part that is only a function of its inputs. */
export function combCell(
  name: string,
  spec: {
    pins: 14 | 16;
    vcc: string;
    gnd: string;
    inputs: readonly string[];
    outputs: readonly string[];
    supplyCurrent: number;
    fn: (level: LevelFn) => Record<string, Level>;
    delay?: Delay;
    labels?: Record<string, string>;
  },
): CellSpec {
  return make({
    name,
    pins: spec.pins,
    vcc: spec.vcc,
    gnd: spec.gnd,
    supplyCurrent: spec.supplyCurrent,
    inputs: spec.inputs,
    outputs: spec.outputs,
    labels: spec.labels ?? {},
    settle: (fields, level) => {
      const r = spec.fn(level);
      return {
        fields: [...fields],
        out: Object.fromEntries(spec.outputs.map((p) => [p, r[p] ?? 'X'])),
      };
    },
    delay: () => spec.delay ?? d(18, 18),
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Flip-flops

/** The result of a JK flip-flop on its inputs, with an unknown input giving a known answer where it can. */
export function jk(j: Level, k: Level, q: Level): Level {
  const options = (x: Level): (0 | 1)[] => (x === 'X' ? [0, 1] : [x]);
  const results = new Set<Level>();
  for (const jj of options(j))
    for (const kk of options(k))
      for (const qq of options(q)) {
        results.add(jj === 0 && kk === 0 ? qq : jj === 0 ? 0 : kk === 0 ? 1 : not(qq));
      }
  return results.size === 1 ? [...results][0]! : 'X';
}

/** What preset and clear (both active low) do to a stored bit, and whether both are asserted. */
function asyncBit(clear: Level, preset: Level, stored: number): { q: number; both: boolean } {
  if (clear === 0 && preset === 0) return { q: 1, both: true };
  if (clear === 0 && preset === 1) return { q: 0, both: false };
  if (preset === 0 && clear === 1) return { q: 1, both: false };
  if (clear !== 1 || preset !== 1) return { q: 2, both: false };
  return { q: stored, both: false };
}

interface FlipFlopUnit {
  clk: string;
  pre: string;
  clr: string;
  q: string;
  qn: string;
}

function flipFlops(
  name: string,
  units: readonly (FlipFlopUnit & { data: readonly string[] })[],
  options: {
    pins: 14 | 16;
    vcc: string;
    gnd: string;
    supplyCurrent: number;
    edge: 'rise' | 'fall';
    next: (unit: number, level: LevelFn, q: Level) => Level;
    clockToQ: Delay;
    asyncToQ: Delay;
    setup: number;
    hold: number;
    labels: Record<string, string>;
    minPulse: { high: number; low: number };
  },
): CellSpec {
  return make({
    name,
    pins: options.pins,
    vcc: options.vcc,
    gnd: options.gnd,
    supplyCurrent: options.supplyCurrent,
    inputs: units.flatMap((u) => [u.clr, ...u.data, u.clk, u.pre]),
    outputs: units.flatMap((u) => [u.q, u.qn]),
    labels: options.labels,
    clocks: units.map((u) => ({ pin: u.clk, edge: options.edge })),
    async: units.flatMap((u) => [u.clr, u.pre]),
    radix: units.map(() => 3),
    settle: (fields, level) => {
      const next = [...fields];
      const out: Record<string, Level> = {};
      units.forEach((u, k) => {
        const { q, both } = asyncBit(level(u.clr), level(u.pre), fields[k]!);
        next[k] = q;
        const v = levelOfField(q);
        out[u.q] = v;
        // Clear and preset together put a one on both outputs. What the flip-flop holds after that is taken as one.
        out[u.qn] = both ? 1 : not(v);
      });
      return { fields: next, out };
    },
    edge: (fields, level, n) => {
      const u = units[n]!;
      if (level(u.clr) !== 1 || level(u.pre) !== 1) return [...fields];
      const next = [...fields];
      next[n] = fieldOf(options.next(n, level, levelOfField(fields[n]!)));
      return next;
    },
    delay: (_pin, cause) => (cause === 'async' ? options.asyncToQ : options.clockToQ),
    checks: units.map((u, n) => ({
      clock: n,
      pins: u.data,
      setup: options.setup,
      hold: options.hold,
    })),
    minPulse: options.minPulse,
  });
}

/** The 7474, two D flip-flops on the rising edge, preset and clear active low. */
export const DFF_UNITS = [
  { clr: '1', d: '2', clk: '3', pre: '4', q: '5', qn: '6' },
  { clr: '13', d: '12', clk: '11', pre: '10', q: '9', qn: '8' },
] as const;

export const CELL_7474 = flipFlops(
  '7474',
  DFF_UNITS.map((u) => ({ ...u, data: [u.d] })),
  {
    pins: 14,
    vcc: '14',
    gnd: '7',
    supplyCurrent: 4e-3,
    edge: 'rise',
    next: (n, level) => level(DFF_UNITS[n]!.d),
    clockToQ: d(13, 25),
    asyncToQ: d(15, 25),
    setup: 20,
    hold: 5,
    labels: {
      '1': '1CLR',
      '2': '1D',
      '3': '1CLK',
      '4': '1PRE',
      '5': '1Q',
      '6': '1Q̅',
      '13': '2CLR',
      '12': '2D',
      '11': '2CLK',
      '10': '2PRE',
      '9': '2Q',
      '8': '2Q̅',
    },
    minPulse: { high: 25, low: 25 },
  },
);

/** The 7476, two JK flip-flops on the falling edge, preset and clear active low. */
export const JK_UNITS = [
  { clk: '1', pre: '2', clr: '3', j: '4', k: '16', q: '15', qn: '14' },
  { clk: '6', pre: '7', clr: '8', j: '9', k: '12', q: '11', qn: '10' },
] as const;

export const CELL_7476 = flipFlops(
  '7476',
  JK_UNITS.map((u) => ({ ...u, data: [u.j, u.k] })),
  {
    pins: 16,
    vcc: '5',
    gnd: '13',
    supplyCurrent: 4e-3,
    edge: 'fall',
    next: (n, level, q) => jk(level(JK_UNITS[n]!.j), level(JK_UNITS[n]!.k), q),
    clockToQ: d(16, 24),
    asyncToQ: d(16, 25),
    setup: 20,
    hold: 0,
    labels: {
      '1': '1CLK',
      '2': '1PRE',
      '3': '1CLR',
      '4': '1J',
      '16': '1K',
      '15': '1Q',
      '14': '1Q̅',
      '6': '2CLK',
      '7': '2PRE',
      '8': '2CLR',
      '9': '2J',
      '12': '2K',
      '11': '2Q',
      '10': '2Q̅',
    },
    minPulse: { high: 20, low: 20 },
  },
);

// ---------------------------------------------------------------------------------------------------------------
// Counters and registers

const COUNT_X = 16;
const nibble = (level: LevelFn, pins: readonly string[]): number => {
  const n = numberOf(pins.map((p) => level(p)));
  return n === undefined ? COUNT_X : n;
};
const countOut = (count: number, pins: readonly string[]): Record<string, Level> =>
  Object.fromEntries(
    pins.map((p, i) => [p, count === COUNT_X ? 'X' : (((count >> i) & 1) as Level)]),
  );

/** The 7493, a ripple counter: a divider by two on CKA, and one by eight on CKB. A fall of the clock counts. */
export const COUNTER_PINS = {
  ckA: '14',
  ckB: '1',
  reset: ['2', '3'],
  q: ['12', '9', '8', '11'],
} as const;

export const CELL_7493 = make({
  name: '7493',
  pins: 14,
  vcc: '5',
  gnd: '10',
  supplyCurrent: 9e-3,
  inputs: [COUNTER_PINS.ckA, COUNTER_PINS.ckB, ...COUNTER_PINS.reset],
  outputs: [...COUNTER_PINS.q],
  labels: {
    '14': 'CKA',
    '1': 'CKB',
    '2': 'R0(1)',
    '3': 'R0(2)',
    '12': 'QA',
    '9': 'QB',
    '8': 'QC',
    '11': 'QD',
  },
  clocks: [
    { pin: COUNTER_PINS.ckA, edge: 'fall' },
    { pin: COUNTER_PINS.ckB, edge: 'fall' },
  ],
  async: [...COUNTER_PINS.reset],
  radix: [16],
  settle: (fields, level) => {
    const reset = level('2') === 1 && level('3') === 1;
    const count = reset ? 0 : fields[0]!;
    return { fields: [count], out: countOut(count, COUNTER_PINS.q) };
  },
  edge: (fields, level, n) => {
    if (level('2') === 1 && level('3') === 1) return [...fields];
    const s = fields[0]!;
    // The first clock is the first stage; the second counts the other three stages, which are bits 1 to 3.
    return [n === 0 ? s ^ 1 : (s & 1) | (((((s >> 1) + 1) & 7) << 1) & 14)];
  },
  // The stages ripple: each output changes after the one before it, so a count that changes many bits goes through the
  // counts in between (0111 to 1000 passes 0110, 0100 and 0000).
  delay: (pin, cause) => {
    if (cause === 'async') return d(20, 20);
    return { '12': d(12, 14), '9': d(14, 18), '8': d(28, 32), '11': d(40, 45) }[pin] ?? d(20, 20);
  },
  minPulse: { high: 15, low: 15 },
});

/** The 7490, a decade counter: a divider by two on CKA and one by five on CKB, with a reset to zero and a set to nine. */
export const CELL_7490 = make({
  name: '7490',
  pins: 14,
  vcc: '5',
  gnd: '10',
  supplyCurrent: 9e-3,
  inputs: ['14', '1', '2', '3', '6', '7'],
  outputs: ['12', '9', '8', '11'],
  labels: {
    '14': 'CKA',
    '1': 'CKB',
    '2': 'R0(1)',
    '3': 'R0(2)',
    '6': 'R9(1)',
    '7': 'R9(2)',
    '12': 'QA',
    '9': 'QB',
    '8': 'QC',
    '11': 'QD',
  },
  clocks: [
    { pin: '14', edge: 'fall' },
    { pin: '1', edge: 'fall' },
  ],
  async: ['2', '3', '6', '7'],
  unknown: [10],
  // The state is QA plus twice the count of the divider by five, 0 to 4; ten is unknown.
  radix: [11],
  settle: (fields, level) => {
    let v = fields[0]!;
    const nine = level('6') === 1 && level('7') === 1;
    const zero = level('2') === 1 && level('3') === 1;
    if (nine) v = 9;
    else if (zero) v = 0;
    else if (andAll([level('6'), level('7')]) === 'X' || andAll([level('2'), level('3')]) === 'X') {
      // A reset that may or may not be asserted: unknown unless the count is already what both would give.
      v = 10;
    }
    const out: Record<string, Level> = {};
    if (v === 10) for (const p of ['12', '9', '8', '11']) out[p] = 'X';
    else {
      const b = v >> 1;
      out['12'] = (v & 1) as Level;
      out['9'] = (b & 1) as Level;
      out['8'] = ((b >> 1) & 1) as Level;
      out['11'] = ((b >> 2) & 1) as Level;
    }
    return { fields: [v], out };
  },
  edge: (fields, level, n) => {
    const v = fields[0]!;
    if (v === 10) return [v];
    if (level('6') === 1 && level('7') === 1) return [v];
    if (level('2') === 1 && level('3') === 1) return [v];
    if (n === 0) return [v ^ 1];
    return [(v & 1) | ((((v >> 1) + 1) % 5) << 1)];
  },
  delay: (pin, cause) =>
    cause === 'async'
      ? d(20, 20)
      : ({ '12': d(12, 14), '9': d(14, 18), '8': d(28, 32), '11': d(40, 45) }[pin] ?? d(20, 20)),
  minPulse: { high: 15, low: 15 },
});

/** The 74161 (clear asynchronous) and the 74163 (clear on the clock), four-bit synchronous binary counters with a parallel load. */
const SYNC = {
  clr: '1',
  clk: '2',
  load: '9',
  enp: '7',
  ent: '10',
  a: ['3', '4', '5', '6'] as const,
  q: ['14', '13', '12', '11'] as const,
  rco: '15',
};

function syncCounter(name: string, asyncClear: boolean): CellSpec {
  const labels = {
    '1': 'CLR',
    '2': 'CLK',
    '3': 'A',
    '4': 'B',
    '5': 'C',
    '6': 'D',
    '7': 'ENP',
    '9': 'LOAD',
    '10': 'ENT',
    '14': 'QA',
    '13': 'QB',
    '12': 'QC',
    '11': 'QD',
    '15': 'RCO',
  };
  return make({
    name,
    pins: 16,
    vcc: '16',
    gnd: '8',
    supplyCurrent: 19e-3,
    inputs: ['1', '2', '3', '4', '5', '6', '7', '9', '10'],
    outputs: ['14', '13', '12', '11', '15'],
    labels,
    clocks: [{ pin: '2', edge: 'rise' }],
    async: asyncClear ? ['1'] : [],
    radix: [17],
    unknown: [COUNT_X],
    settle: (fields, level) => {
      let count = fields[0]!;
      if (asyncClear) {
        if (level('1') === 0) count = 0;
        else if (level('1') === 'X') count = COUNT_X;
      }
      const out = countOut(count, SYNC.q);
      // Ripple carry out: high at fifteen with the count-enable T high.
      out['15'] = count === COUNT_X ? 'X' : count === 15 ? level('10') : 0;
      return { fields: [count], out };
    },
    edge: (fields, level) => {
      const count = fields[0]!;
      if (!asyncClear) {
        // The clear is synchronous and takes priority over the load.
        if (level('1') === 0) return [0];
        if (level('1') === 'X') return [COUNT_X];
      } else if (level('1') !== 1) return [count];
      const load = level('9');
      if (load === 0) return [nibble(level, SYNC.a)];
      if (load === 'X') return [COUNT_X];
      const enable = and(level('7'), level('10'));
      if (enable === 0) return [count];
      if (enable === 'X' || count === COUNT_X) return [COUNT_X];
      return [(count + 1) & 15];
    },
    delay: (pin) => (pin === '15' ? d(20, 20) : d(14, 18)),
    checks: [
      { clock: 0, pins: ['3', '4', '5', '6', '9', '7', '10'], setup: 20, hold: 0 },
      ...(asyncClear ? [] : [{ clock: 0, pins: ['1'], setup: 20, hold: 0 }]),
    ],
    minPulse: { high: 25, low: 25 },
  });
}

export const CELL_74161 = syncCounter('74161', true);
export const CELL_74163 = syncCounter('74163', false);

/** The 74193, a four-bit up and down counter: a rise of UP counts up while DOWN is high, a rise of DOWN counts down. */
export const CELL_74193 = make({
  name: '74193',
  pins: 16,
  vcc: '16',
  gnd: '8',
  supplyCurrent: 19e-3,
  inputs: ['15', '1', '10', '9', '14', '11', '5', '4'],
  outputs: ['3', '2', '6', '7', '12', '13'],
  labels: {
    '15': 'A',
    '1': 'B',
    '10': 'C',
    '9': 'D',
    '14': 'CLR',
    '11': 'LOAD',
    '5': 'UP',
    '4': 'DOWN',
    '3': 'QA',
    '2': 'QB',
    '6': 'QC',
    '7': 'QD',
    '12': 'CO̅',
    '13': 'BO̅',
  },
  clocks: [
    { pin: '5', edge: 'rise' },
    { pin: '4', edge: 'rise' },
  ],
  async: ['14', '11', '15', '1', '10', '9'],
  radix: [17],
  unknown: [COUNT_X],
  settle: (fields, level) => {
    let count = fields[0]!;
    const clear = level('14');
    const load = level('11');
    if (clear === 1) count = 0;
    else if (clear === 'X') count = COUNT_X;
    else if (load === 0) count = nibble(level, ['15', '1', '10', '9']);
    else if (load === 'X') count = COUNT_X;
    const out = countOut(count, ['3', '2', '6', '7']);
    // Carry and borrow go low for the low half of the clock pulse that takes the count past the end.
    out['12'] = count === COUNT_X ? 'X' : not(and(count === 15 ? 1 : 0, not(level('5'))));
    out['13'] = count === COUNT_X ? 'X' : not(and(count === 0 ? 1 : 0, not(level('4'))));
    return { fields: [count], out };
  },
  edge: (fields, level, n) => {
    const count = fields[0]!;
    if (level('14') !== 0 || level('11') !== 1) return [count];
    const other = level(n === 0 ? '4' : '5');
    if (other === 0) return [count];
    if (other === 'X' || count === COUNT_X) return [COUNT_X];
    return [n === 0 ? (count + 1) & 15 : (count + 15) & 15];
  },
  delay: (pin, cause) =>
    pin === '12' || pin === '13' ? d(17, 24) : cause === 'async' ? d(20, 25) : d(26, 24),
  checks: [],
  minPulse: { high: 20, low: 20 },
});

/** The 74175, four D flip-flops with a common clock and clear. */
export const CELL_74175 = make({
  name: '74175',
  pins: 16,
  vcc: '16',
  gnd: '8',
  supplyCurrent: 15e-3,
  inputs: ['1', '4', '5', '12', '13', '9'],
  outputs: ['2', '3', '7', '6', '10', '11', '15', '14'],
  labels: {
    '1': 'CLR',
    '9': 'CLK',
    '4': '1D',
    '5': '2D',
    '12': '3D',
    '13': '4D',
    '2': '1Q',
    '3': '1Q̅',
    '7': '2Q',
    '6': '2Q̅',
    '10': '3Q',
    '11': '3Q̅',
    '15': '4Q',
    '14': '4Q̅',
  },
  clocks: [{ pin: '9', edge: 'rise' }],
  async: ['1'],
  radix: [3, 3, 3, 3],
  settle: (fields, level) => {
    const clear = level('1');
    const next = fields.map((f) => (clear === 0 ? 0 : clear === 'X' ? 2 : f));
    const out: Record<string, Level> = {};
    const q = ['2', '7', '10', '15'];
    const qn = ['3', '6', '11', '14'];
    next.forEach((f, i) => {
      out[q[i]!] = levelOfField(f);
      out[qn[i]!] = not(levelOfField(f));
    });
    return { fields: next, out };
  },
  edge: (fields, level) => {
    if (level('1') !== 1) return [...fields];
    return ['4', '5', '12', '13'].map((p) => fieldOf(level(p)));
  },
  delay: (_pin, cause) => (cause === 'async' ? d(18, 25) : d(20, 25)),
  checks: [{ clock: 0, pins: ['4', '5', '12', '13'], setup: 20, hold: 5 }],
  minPulse: { high: 20, low: 20 },
});

/**
 * The 74194, a four-bit bidirectional universal shift register. S1 S0: 00 hold, 01 shift right (SR into QA, QA into QB, ...),
 * 10 shift left (SL into QD, QD into QC, ...), 11 load A to D. The clear is asynchronous and active low.
 */
export const CELL_74194 = make({
  name: '74194',
  pins: 16,
  vcc: '16',
  gnd: '8',
  supplyCurrent: 23e-3,
  inputs: ['1', '2', '3', '4', '5', '6', '7', '9', '10', '11'],
  outputs: ['15', '14', '13', '12'],
  labels: {
    '1': 'CLR',
    '2': 'SR',
    '3': 'A',
    '4': 'B',
    '5': 'C',
    '6': 'D',
    '7': 'SL',
    '9': 'S0',
    '10': 'S1',
    '11': 'CLK',
    '15': 'QA',
    '14': 'QB',
    '13': 'QC',
    '12': 'QD',
  },
  clocks: [{ pin: '11', edge: 'rise' }],
  async: ['1'],
  radix: [3, 3, 3, 3],
  settle: (fields, level) => {
    const clear = level('1');
    const next = fields.map((f) => (clear === 0 ? 0 : clear === 'X' ? 2 : f));
    const out: Record<string, Level> = {};
    ['15', '14', '13', '12'].forEach((p, i) => (out[p] = levelOfField(next[i]!)));
    return { fields: next, out };
  },
  edge: (fields, level) => {
    if (level('1') !== 1) return [...fields];
    const s0 = level('9');
    const s1 = level('10');
    const q = [...fields];
    const right = [fieldOf(level('2')), q[0]!, q[1]!, q[2]!];
    const left = [q[1]!, q[2]!, q[3]!, fieldOf(level('7'))];
    const load = ['3', '4', '5', '6'].map((p) => fieldOf(level(p)));
    if (s0 === 'X' || s1 === 'X') return [2, 2, 2, 2];
    if (s0 === 0 && s1 === 0) return q;
    if (s0 === 1 && s1 === 0) return right;
    if (s0 === 0 && s1 === 1) return left;
    return load;
  },
  delay: (_pin, cause) => (cause === 'async' ? d(19, 26) : d(14, 19)),
  checks: [{ clock: 0, pins: ['2', '3', '4', '5', '6', '7', '9', '10'], setup: 20, hold: 0 }],
  minPulse: { high: 20, low: 20 },
});

/** The 74164, an eight-bit serial in, parallel out shift register on the rising edge. */
export const SHIFT_PINS = {
  data: ['1', '2'],
  clock: '8',
  clear: '9',
  q: ['3', '4', '5', '6', '10', '11', '12', '13'],
} as const;

export const CELL_74164 = make({
  name: '74164',
  pins: 14,
  vcc: '14',
  gnd: '7',
  supplyCurrent: 17e-3,
  inputs: [...SHIFT_PINS.data, SHIFT_PINS.clock, SHIFT_PINS.clear],
  outputs: [...SHIFT_PINS.q],
  labels: {
    '1': 'A',
    '2': 'B',
    '8': 'CLK',
    '9': 'CLR',
    '3': 'QA',
    '4': 'QB',
    '5': 'QC',
    '6': 'QD',
    '10': 'QE',
    '11': 'QF',
    '12': 'QG',
    '13': 'QH',
  },
  clocks: [{ pin: SHIFT_PINS.clock, edge: 'rise' }],
  async: [SHIFT_PINS.clear],
  radix: [256],
  settle: (fields, level) => {
    const s = level(SHIFT_PINS.clear) === 0 ? 0 : fields[0]!;
    return {
      fields: [s],
      out: Object.fromEntries(SHIFT_PINS.q.map((p, n) => [p, ((s >> n) & 1) as Level])),
    };
  },
  edge: (fields, level) => {
    if (level(SHIFT_PINS.clear) !== 1) return [...fields];
    // Data that is not a level is taken as a zero here: the saved state is a number of eight bits.
    const data = and(level(SHIFT_PINS.data[0]), level(SHIFT_PINS.data[1])) === 1 ? 1 : 0;
    return [((fields[0]! << 1) & 0xff) | data];
  },
  delay: (_pin, cause) => (cause === 'async' ? d(24, 24) : d(21, 27)),
  checks: [{ clock: 0, pins: ['1', '2'], setup: 20, hold: 5 }],
  minPulse: { high: 20, low: 20 },
});

// ---------------------------------------------------------------------------------------------------------------
// Arithmetic and decoding

/** A full adder on three levels: the sum and the carry, each unknown only where the unknown matters. */
export function fullAdd(a: Level, b: Level, c: Level): { sum: Level; carry: Level } {
  const p = xor(a, b);
  return { sum: xor(p, c), carry: or(and(a, b), and(c, p)) };
}

/** The 7483, a four-bit binary full adder with a carry in and a carry out. */
export const CELL_7483 = combCell('7483', {
  pins: 16,
  vcc: '5',
  gnd: '12',
  supplyCurrent: 19e-3,
  inputs: ['10', '8', '3', '1', '11', '7', '4', '16', '13'],
  outputs: ['9', '6', '2', '15', '14'],
  labels: {
    '10': 'A1',
    '8': 'A2',
    '3': 'A3',
    '1': 'A4',
    '11': 'B1',
    '7': 'B2',
    '4': 'B3',
    '16': 'B4',
    '13': 'C0',
    '9': 'Σ1',
    '6': 'Σ2',
    '2': 'Σ3',
    '15': 'Σ4',
    '14': 'C4',
  },
  delay: d(24, 24),
  fn: (level) => {
    const as = ['10', '8', '3', '1'];
    const bs = ['11', '7', '4', '16'];
    const sums = ['9', '6', '2', '15'];
    let carry = level('13');
    const out: Record<string, Level> = {};
    as.forEach((a, i) => {
      const r = fullAdd(level(a), level(bs[i]!), carry);
      out[sums[i]!] = r.sum;
      carry = r.carry;
    });
    out['14'] = carry;
    return out;
  },
});

/** The comparison of two four-bit numbers, most significant bit first: 1 if a > b, -1 if a < b, 0 if equal, undefined if unknown. */
function compare(a: readonly Level[], b: readonly Level[]): -1 | 0 | 1 | undefined {
  for (let i = a.length - 1; i >= 0; i -= 1) {
    const x = bitOf(a[i]!);
    const y = bitOf(b[i]!);
    if (x === undefined || y === undefined) return undefined;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

/** The 7485, a four-bit magnitude comparator with cascade inputs. */
export const CELL_7485 = combCell('7485', {
  pins: 16,
  vcc: '16',
  gnd: '8',
  supplyCurrent: 20e-3,
  inputs: ['10', '12', '13', '15', '9', '11', '14', '1', '4', '3', '2'],
  outputs: ['5', '6', '7'],
  labels: {
    '10': 'A0',
    '12': 'A1',
    '13': 'A2',
    '15': 'A3',
    '9': 'B0',
    '11': 'B1',
    '14': 'B2',
    '1': 'B3',
    '4': 'A>B in',
    '3': 'A=B in',
    '2': 'A<B in',
    '5': 'A>B',
    '6': 'A=B',
    '7': 'A<B',
  },
  delay: d(23, 23),
  fn: (level) => {
    const a = ['10', '12', '13', '15'].map((p) => level(p));
    const b = ['9', '11', '14', '1'].map((p) => level(p));
    const c = compare(a, b);
    if (c === undefined) return { '5': 'X', '6': 'X', '7': 'X' };
    if (c === 1) return { '5': 1, '6': 0, '7': 0 };
    if (c === -1) return { '5': 0, '6': 0, '7': 1 };
    // Equal: the cascade inputs decide, as the function table of the data sheet gives.
    const gt = level('4');
    const eq = level('3');
    const lt = level('2');
    if (eq === 1) return { '5': 0, '6': 1, '7': 0 };
    if (eq === 'X' || gt === 'X' || lt === 'X') return { '5': 'X', '6': 'X', '7': 'X' };
    // With the cascade inputs both high or both low the outputs are the two that the function table gives.
    const same = gt === lt;
    return {
      '5': same ? (gt === 0 ? 1 : 0) : gt,
      '6': 0,
      '7': same ? (lt === 0 ? 1 : 0) : lt,
    };
  },
});

/**
 * The 7447 as the 7447A, a BCD to seven-segment decoder with active-low segment outputs. Segment order a b c d e f g. A to D are
 * pins 7, 1, 2, 6; LT is pin 3, RBI pin 5 and BI pin 4 (low blanks the display: the part's RBO output is not modelled).
 * The six codes above nine are shown blank; the real part shows six odd shapes.
 */
export const SEGMENTS_ON: readonly string[] = [
  'abcdef',
  'bc',
  'abdeg',
  'abcdg',
  'bcfg',
  'acdfg',
  'acdefg',
  'abc',
  'abcdefg',
  'abcdfg',
];
export const SEGMENT_PINS = {
  a: '13',
  b: '12',
  c: '11',
  d: '10',
  e: '9',
  f: '15',
  g: '14',
} as const;

export const CELL_7447 = combCell('7447', {
  pins: 16,
  vcc: '16',
  gnd: '8',
  supplyCurrent: 13e-3,
  inputs: ['7', '1', '2', '6', '3', '5', '4'],
  outputs: Object.values(SEGMENT_PINS),
  labels: {
    '7': 'A',
    '1': 'B',
    '2': 'C',
    '6': 'D',
    '3': 'LT',
    '5': 'RBI',
    '4': 'BI',
    '13': 'a',
    '12': 'b',
    '11': 'c',
    '10': 'd',
    '9': 'e',
    '15': 'f',
    '14': 'g',
  },
  delay: d(25, 25),
  fn: (level) => {
    const out: Record<string, Level> = {};
    const set = (on: (seg: string) => Level): void => {
      for (const [seg, pin] of Object.entries(SEGMENT_PINS)) out[pin] = not(on(seg));
    };
    const bi = level('4');
    if (bi === 0) {
      set(() => 0);
      return out;
    }
    const lt = level('3');
    if (lt === 0) {
      set(() => 1);
      return out;
    }
    const n = numberOf(['7', '1', '2', '6'].map((p) => level(p)));
    if (n === undefined || bi === 'X' || lt === 'X') {
      set(() => 'X');
      return out;
    }
    // Ripple blanking: a zero is blank when RBI is low.
    if (n === 0 && level('5') === 0) {
      set(() => 0);
      return out;
    }
    const lit = n < 10 ? SEGMENTS_ON[n]! : '';
    set((seg) => (lit.includes(seg) ? 1 : 0));
    return out;
  },
});

/**
 * A six-bit binary to BCD converter (shift and add three): a teaching part with no counterpart in the 74 series. Inputs B0 to B5
 * are pins 1 to 6, the units digit is pins 7, 9, 10, 11 (bit 0 first) and the tens digit pins 12 to 15.
 */
export const BCD_IN = ['1', '2', '3', '4', '5', '6'] as const;
export const BCD_UNITS = ['7', '9', '10', '11'] as const;
export const BCD_TENS = ['12', '13', '14', '15'] as const;

/** The shift-and-add-3 (double dabble) algorithm on a number, for the cell: tens and units digits. */
export function doubleDabble(n: number, bits: number): { tens: number; units: number } {
  let tens = 0;
  let units = 0;
  for (let i = bits - 1; i >= 0; i -= 1) {
    if (units >= 5) units += 3;
    if (tens >= 5) tens += 3;
    tens = ((tens << 1) | (units >> 3)) & 15;
    units = ((units << 1) | ((n >> i) & 1)) & 15;
  }
  return { tens, units };
}

export const CELL_BIN2BCD = combCell('BIN2BCD', {
  pins: 16,
  vcc: '16',
  gnd: '8',
  supplyCurrent: 20e-3,
  inputs: [...BCD_IN],
  outputs: [...BCD_UNITS, ...BCD_TENS],
  labels: {
    '1': 'B0',
    '2': 'B1',
    '3': 'B2',
    '4': 'B3',
    '5': 'B4',
    '6': 'B5',
    '7': 'U0',
    '9': 'U1',
    '10': 'U2',
    '11': 'U3',
    '12': 'T0',
    '13': 'T1',
    '14': 'T2',
    '15': 'T3',
  },
  delay: d(30, 30),
  fn: (level) => {
    const n = numberOf(BCD_IN.map((p) => level(p)));
    const out: Record<string, Level> = {};
    if (n === undefined) {
      for (const p of [...BCD_UNITS, ...BCD_TENS]) out[p] = 'X';
      return out;
    }
    const { tens, units } = doubleDabble(n, 6);
    bitsOf(units, 4).forEach((b, i) => (out[BCD_UNITS[i]!] = b));
    bitsOf(tens, 4).forEach((b, i) => (out[BCD_TENS[i]!] = b));
    return out;
  },
});

/** The XNOR gates: four in a 14-pin package arranged like the 7486 (the 74LS266 of the real family has open-collector outputs). */
export const QUAD_XOR_UNITS: readonly GateUnitSpec[] = [
  { inputs: ['1', '2'], output: '3' },
  { inputs: ['4', '5'], output: '6' },
  { inputs: ['9', '10'], output: '8' },
  { inputs: ['12', '13'], output: '11' },
];
export const CELL_74266 = gateCell('74266', 'XNOR', QUAD_XOR_UNITS, 10e-3);

/** Every cell that is new in this release, by device name. */
export const NEW_CELLS: Readonly<Record<string, CellSpec>> = {
  '7476': CELL_7476,
  '7490': CELL_7490,
  '74161': CELL_74161,
  '74163': CELL_74163,
  '74175': CELL_74175,
  '74193': CELL_74193,
  '74194': CELL_74194,
  '7483': CELL_7483,
  '7485': CELL_7485,
  '7447': CELL_7447,
  BIN2BCD: CELL_BIN2BCD,
  '74266': CELL_74266,
};

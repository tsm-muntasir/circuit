import { Sketch } from '../sketch.ts';
import type { Check, SolutionStep, Step, Task } from '../types.ts';
import type { LogicQuantity } from '../types.ts';

/**
 * What the digital experiments have in common (docs/DIGITAL_LAB.md section 6). An experiment is written as its parts, where they
 * are seated, and its nets: lists of the places that are joined, which give both the leads of the scripted solution and the checks
 * of each step (`joined`). The readings are those of a logic analyzer, as one word of levels or as the timing of an input, and
 * every expected value is arithmetic or a truth table written in `digitalFns.ts`, not read from the simulator.
 */

export const LA = 'LA1';
export const PSU = 'PSU1';

export interface PartSeat {
  ref: string;
  type: 'ic' | 'switch' | 'clock' | 'sevenSegment' | 'resistor';
  /** The hole it is seated at: the IC at f and a column, the others at a and a column. */
  at: string;
  pins?: 14 | 16;
}

const ROWS_LOWER = 'abcde';
const ROWS_UPPER = 'fghij';

interface Place {
  col: number;
  row: string;
}

/** The hole of each terminal of a seated part, as the bench seats it. */
function terminalPlace(seat: PartSeat, terminal: string): Place {
  const col = Number(seat.at.slice(1));
  switch (seat.type) {
    case 'ic': {
      const n = seat.pins ?? 14;
      const p = Number(terminal);
      return p <= n / 2 ? { col: col + p - 1, row: 'f' } : { col: col + n - p, row: 'e' };
    }
    case 'switch':
      return { col: col + (terminal === '1' ? 0 : 2), row: 'a' };
    case 'clock':
      return { col: col + (terminal === 'OUT' ? 0 : 1), row: 'a' };
    case 'resistor':
      return { col: col + (terminal === 'A' ? 0 : 4), row: 'a' };
    case 'sevenSegment': {
      const at: Record<string, Place> = {
        E: { col, row: 'f' },
        D: { col: col + 1, row: 'f' },
        COM1: { col: col + 2, row: 'f' },
        C: { col: col + 3, row: 'f' },
        DP: { col: col + 4, row: 'f' },
        B: { col: col + 4, row: 'b' },
        A: { col: col + 3, row: 'b' },
        COM2: { col: col + 2, row: 'b' },
        F: { col: col + 1, row: 'b' },
        G: { col, row: 'b' },
      };
      return at[terminal]!;
    }
  }
}

/** The result of wiring: the leads of the solution, and for each net the checks that its places are joined. */
export interface Wired {
  leads: SolutionStep[][];
  checks: Check[][];
}

const INSTRUMENT = /^(PSU|LA|DMM|FG|OSC)\d+\./;

/**
 * The leads that join each net. A net with a rail in it (`'+'` the supply rail, `'-'` the ground rail) takes one lead from each
 * of its places to a hole of the rail. Any other net is a chain of leads from place to place, a hole of a pin of an IC for each lead,
 * with instrument sockets at the two ends: a socket takes one lead.
 */
export function wire(seats: readonly PartSeat[], nets: readonly (readonly string[])[]): Wired {
  const used = new Set<string>();
  const byRef = new Map(seats.map((s) => [s.ref, s]));
  let plus = 1;
  let minus = 1;
  const free = (place: Place): string => {
    const rows = ROWS_LOWER.includes(place.row) ? ROWS_LOWER : ROWS_UPPER;
    for (const row of rows) {
      const hole = `${row}${place.col}`;
      if (row === place.row || used.has(hole)) continue;
      used.add(hole);
      return hole;
    }
    throw new Error(`no free hole in column ${place.col}`);
  };
  /** A place that a lead can go to: a socket of an instrument, or a free hole in the strip of a terminal of a seated part. */
  const lead = (end: string): string => {
    if (INSTRUMENT.test(end) && !byRef.has(end.split('.')[0]!)) return end;
    const [ref, terminal] = end.split('.') as [string, string];
    const seat = byRef.get(ref);
    if (seat === undefined) throw new Error(`${end} is not a place of the bench`);
    return free(terminalPlace(seat, terminal));
  };
  const isSocket = (end: string): boolean => INSTRUMENT.test(end) && !byRef.has(end.split('.')[0]!);
  const out: Wired = { leads: [], checks: [] };
  for (const net of nets) {
    const rail = net.includes('+') ? '+' : net.includes('-') ? '-' : undefined;
    const ends = net.filter((e) => e !== '+' && e !== '-');
    const steps: SolutionStep[] = [];
    if (rail !== undefined) {
      for (const e of ends) {
        const to = rail === '+' ? `T+${plus++}` : `T-${minus++}`;
        steps.push({ do: 'lead', from: lead(e), to });
      }
    } else {
      const sockets = ends.filter(isSocket);
      if (sockets.length > 2) throw new Error(`a net with ${sockets.length} sockets and no rail`);
      const ordered = [sockets[0], ...ends.filter((e) => !isSocket(e)), sockets[1]].filter(
        (e): e is string => e !== undefined,
      );
      for (let i = 0; i + 1 < ordered.length; i += 1)
        steps.push({ do: 'lead', from: lead(ordered[i]!), to: lead(ordered[i + 1]!) });
    }
    out.leads.push(steps);
    // Every place of the net is joined to the first, whatever the leads that make it so.
    out.checks.push(ends.slice(1).map((e) => ({ kind: 'joined', a: ends[0]!, b: e }) as Check));
  }
  return out;
}

/** A step that says what to join, with the checks of the nets it names. */
export function joinStep(
  id: string,
  text: string,
  why: string,
  wired: Wired,
  nets: readonly number[],
  extra: readonly Check[] = [],
  hint?: string,
): Step {
  return {
    id,
    text,
    why,
    ...(hint !== undefined && { hint }),
    done: { kind: 'all', checks: [...nets.flatMap((n) => wired.checks[n]!), ...extra] },
  };
}

export const leadsOf = (wired: Wired, nets: readonly number[]): SolutionStep[] =>
  nets.flatMap((n) => wired.leads[n]!);

/** A switch to ground: closed is a 0, open a 1 (the input pulls itself high). */
export const closed = (ref: string, value: boolean): Check => ({
  kind: 'partValue',
  ref,
  key: 'closed',
  within: value ? [1, 1] : [0, 0],
});

export const setSwitch = (ref: string, value: boolean): SolutionStep => ({
  do: 'set',
  ref,
  key: 'closed',
  value,
});

/** An input at level `v` for a switch to ground: low when the switch is closed. */
export const inputCheck = (ref: string, v: 0 | 1): Check => closed(ref, v === 0);
export const inputStep = (ref: string, v: 0 | 1): SolutionStep => setSwitch(ref, v === 0);

export const supply5: Check = {
  kind: 'all',
  checks: [
    { kind: 'setting', instrument: PSU, key: 'voltage', within: [4.9, 5.1] },
    { kind: 'outputEnabled', instrument: PSU },
  ],
};

export const supplySteps = (): SolutionStep[] => [
  { do: 'set', ref: PSU, key: 'voltage', value: 5 },
  { do: 'set', ref: PSU, key: 'power', value: true },
  { do: 'set', ref: PSU, key: 'output', value: true },
];

/** A reading of the levels of some outputs as one number: channel n is bit n. */
export function wordTask(t: {
  id: string;
  label: string;
  channels: readonly { channel: number; at: string }[];
  ground: string;
  expected: string;
  requires: readonly Check[];
  setup: string;
}): Task {
  return {
    id: t.id,
    label: t.label,
    instrument: LA,
    measure: { kind: 'word', channels: t.channels, ground: t.ground },
    expected: t.expected,
    unit: '',
    tolerance: { absolute: 0 },
    setup: t.setup,
    requires: t.requires,
  };
}

/** A reading of the timing of an input of the analyzer. */
export function timingTask(t: {
  id: string;
  label: string;
  channel: number;
  at: string;
  ground: string;
  quantity: LogicQuantity;
  from?: { channel: number; at: string };
  expected: string;
  tolerance: Task['tolerance'];
  requires: readonly Check[];
  setup: string;
}): Task {
  return {
    id: t.id,
    label: t.label,
    instrument: LA,
    measure: {
      kind: 'timing',
      channel: t.channel,
      at: t.at,
      ground: t.ground,
      quantity: t.quantity,
      ...(t.from !== undefined && { from: t.from }),
    },
    expected: t.expected,
    unit: t.quantity === 'duty' ? '' : t.quantity === 'frequency' ? 'Hz' : 's',
    tolerance: t.tolerance,
    setup: t.setup,
    requires: t.requires,
  };
}

/** The analyzer's mode and time base as checks and as steps. */
export const analyzerMode = (mode: 'timing' | 'state'): Check => ({
  kind: 'settingIs',
  instrument: LA,
  key: 'mode',
  value: mode,
});

export const analyzerTimeBase = (seconds: number): Check => ({
  kind: 'setting',
  instrument: LA,
  key: 'timeDiv',
  within: [seconds * 0.99, seconds * 1.01],
});

/** The circuit the diagram shows: a gate's output as a source, a resistance and the input of a meter, as the older digital ones. */
export function levelDiagram(slug: string, title: string) {
  const s = new Sketch(slug, title);
  s.part('v1', 'dc_voltage', { x: 100, y: 200 }, { voltage: 5 }, 90);
  s.part('r1', 'resistor', { x: 240, y: 120 }, { resistance: 100 }, 0);
  s.part('r2', 'resistor', { x: 380, y: 200 }, { resistance: 1e7 }, 90);
  s.part('g1', 'ground', { x: 100, y: 320 });
  s.part('g2', 'ground', { x: 380, y: 320 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'A'), [{ x: 100, y: 120 }]);
  s.wire(s.t('r1', 'B'), s.t('r2', 'A'), [{ x: 380, y: 120 }]);
  s.wire(s.t('r2', 'B'), s.t('g2', 'G'));
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  return s.doc;
}

/** The checks that every listed task has been recorded. */
export const recordedAll = (ids: readonly string[]): Check => ({
  kind: 'all',
  checks: ids.map((task) => ({ kind: 'recorded', task }) as Check),
});

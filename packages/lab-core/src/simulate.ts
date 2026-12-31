import type { DCResult } from '@eee/circuit-engine';
import type { DmmMode, FgenShape } from './catalogue.ts';
import { resolveNets, terminalVertex } from './connectivity.ts';
import type { NetResolution } from './connectivity.ts';
import { MAX_MISTAKES } from './document.ts';
import type { BenchDocument, ObjectRef, PlacedInstrument } from './document.ts';
import { acReadings } from './acMeter.ts';
import type { AcReading } from './acMeter.ts';
import {
  DMM_ACCURACY,
  DMM_ACCURACY_AC,
  DMM_MODEL,
  PSU_MODEL,
  autoRange,
  dmmPanel,
  fgenOpenCircuit,
  fgenPanel,
  formatReading,
  ohmTestCurrent,
  psuPanel,
  rangesOf,
  roundToStep,
} from './instruments.ts';
import type { Range } from './instruments.ts';
import {
  LOGIC_DEVICES,
  VCC_ABSOLUTE,
  clocked,
  drivesOfMemory,
  evaluate,
  memoryEqual,
  powerMode,
  readLevel,
} from './logic.ts';
import type { Level, Levels, LogicDevice } from './logic.ts';
import { AMBIENT_TEMPERATURE, REGULATOR_MODELS } from './regulator.ts';
import {
  between,
  compile,
  fuseKey,
  isModelled,
  islandFor,
  other,
  solveCompiled,
} from './netlist.ts';
import type { Compiled, LogicRun, MeterWiring, SimState, Solved } from './netlist.ts';
import { LATCH_MODELS, NE555, latchKind } from './components/latch.ts';
import { readProbes, segmentCurrents } from './components/readouts.ts';
import type { ProbeState } from './components/readouts.ts';
import { CAN_FAIL, FAILURE_FACTOR, ratingOf } from './ratings.ts';
import { mainsPanel } from './ac/mains.ts';
import { meterDisplays } from './meters/index.ts';
import type { MeterDisplay } from './meters/index.ts';
import { scopeDisplays } from './scopeSolve.ts';
import type { ScopeDisplay } from './scope.ts';

/**
 * The bench, settled (docs/virtual-lab/04 sections 4 to 8). The pure function of a bench document that gives what
 * every instrument shows and what is wrong. It calls the stateless engine as often as the instruments need: a supply
 * that reaches its limit is solved again as a current source, a fuse that opens takes its shunt out of the circuit and
 * the circuit is solved again, a range that is too small is changed and the circuit is solved again. Every number on a
 * display is read from one of those solutions. Nothing is made up and nothing is random, so the same bench always
 * settles the same way.
 */

export type SimFindingCode =
  | 'AMMETER_IN_PARALLEL'
  | 'VOLTMETER_IN_SERIES'
  | 'METER_JACK_MISMATCH'
  | 'ENERGISED_RESISTANCE_MEASUREMENT'
  | 'FUSE_BLOWN'
  | 'PSU_CURRENT_LIMIT'
  | 'PSU_OUTPUT_BOUNDARY'
  | 'PSU_PROTECTION_TRIPPED'
  | 'SHORT_CIRCUIT'
  | 'RATING_EXCEEDED'
  | 'LED_REVERSED'
  | 'IC_NOT_POWERED'
  | 'IC_REVERSED'
  | 'IC_SUPPLY_OUT_OF_RANGE'
  | 'REGULATOR_DROPOUT'
  | 'REGULATOR_SHUTDOWN'
  | 'REGULATOR_HOT'
  | 'LOGIC_LEVEL_UNDEFINED'
  | 'OUTPUT_CONTENTION'
  | 'PART_FAILED'
  | 'SCOPE_GROUND_LOOP'
  | 'SCOPE_NO_GROUND'
  | 'SCOPE_REFUSED'
  | 'SCOPE_LIMITED_BY_SAMPLING'
  | 'METER_FREQUENCY_RANGE'
  | 'RANGE_EXCEEDED'
  | 'ANALOG_REVERSED'
  | 'LCR_ENERGISED'
  | 'LCR_OUT_OF_RANGE'
  | 'LA_NO_GROUND'
  | 'PART_NOT_MODELLED'
  | 'SOLVE_FAILED'
  | 'SOLVE_UNVERIFIED'
  | 'NOT_SETTLED';

export interface SimFinding {
  code: SimFindingCode;
  severity: 'warning' | 'info';
  objects: ObjectRef[];
  /** The numbers that show the problem, and the names the explanation uses. */
  params: Record<string, string | number>;
}

export interface PsuDisplay {
  kind: 'psu';
  /** The power switch. Nothing is lit with it off. */
  powered: boolean;
  outputOn: boolean;
  mode: 'off' | 'CV' | 'CC';
  /** What the output measures. With the output off these are the settings, and `preset` is true. */
  volts: number;
  amps: number;
  watts: number;
  preset: boolean;
  voltsText: string;
  ampsText: string;
  /** The overcurrent trip has switched the output off, and the display says PROT. */
  tripped: boolean;
  unverified: boolean;
  failed: boolean;
}

export interface DmmDisplay {
  kind: 'dmm';
  /** The position of the selector. */
  mode: DmmMode;
  /**
   * `ok`: a number. `overload`: OL. `invalid`: ---- , with the reason. `off`: the selector is off.
   */
  state: 'off' | 'ok' | 'overload' | 'invalid';
  reason?: 'jack-mismatch' | 'energised' | 'failed';
  text: string;
  unit: string;
  /** The value as solved, in volts, amperes or ohms, before rounding. */
  value?: number;
  /** The value as the last digit can show it. */
  shown?: number;
  /** The range in use, as an index into the ranges of the selector position. */
  rangeIndex: number;
  fullScale: number;
  auto: boolean;
  /** The voltage the meter itself drops when it measures current. */
  burden?: number;
  /** Resistance modes: the voltage the test current made across the unknown. */
  testVolts?: number;
  testCurrent?: number;
  beep: boolean;
  /** AC functions: how the reading was found (`04` section 6.1), the frequency it is at, and whether that is outside the band the accuracy is stated for. */
  method?: 'none' | 'phasor' | 'transient';
  frequency?: number;
  outOfBand?: boolean;
  /** The bench is set to show the worst the stated accuracy allows, and the shown value has it added. */
  accuracyApplied: boolean;
  fuseMa: 'ok' | 'blown';
  fuseA: 'ok' | 'blown';
  unverified: boolean;
}

/** What the generator's panel shows: its settings, and what they make of the output. */
export interface FgenDisplay {
  kind: 'fgen';
  output: boolean;
  shape: FgenShape;
  frequency: number;
  /** The peak of the open circuit, as the output makes it, and the offset. */
  openCircuitPeak: number;
  offset: number;
  duty: number;
  load: 'highz' | '50ohm';
  /** The output impedance in ohms, and whether the amplitude asked for is more than the generator can make. */
  outputImpedance: number;
  limited: boolean;
}

/** What the mains supply's panel shows: its settings, and whether it is on. */
export interface MainsDisplay {
  kind: 'mains';
  output: boolean;
  /** RMS volts and the frequency. */
  volts: number;
  frequency: number;
}

export type InstrumentDisplay =
  PsuDisplay | DmmDisplay | FgenDisplay | ScopeDisplay | MeterDisplay | MainsDisplay;

export interface DamageEvent {
  instrumentId: string;
  fuse: 'fuseMa' | 'fuseA';
  /** The current that opened it, and what it is rated for. */
  current: number;
  rating: number;
}

/** A part that failed open because the circuit asked too much of it. */
export interface PartDamageEvent {
  partId: string;
  ref: string;
  quantity: 'power' | 'current';
  value: number;
  rating: number;
}

/** A regulator that switched itself off because its junction would have passed its shutdown temperature. */
export interface ThermalEvent {
  partId: string;
  ref: string;
  /** The power it was dissipating, in watts, and the junction temperature that gave, in degrees Celsius. */
  power: number;
  temperature: number;
  shutdown: number;
}

export interface TripEvent {
  instrumentId: string;
  /** The current limit it tripped at. */
  current: number;
}

export interface BenchSolution {
  displays: Record<string, InstrumentDisplay>;
  findings: SimFinding[];
  /** The parts that failed open while settling, in the order they failed. */
  partDamage: PartDamageEvent[];
  /** The supplies that tripped while settling. */
  trips: TripEvent[];
  /** The fuses that opened while settling, in the order they opened. */
  damage: DamageEvent[];
  /** Every fuse that is open at the end, including those the file already had open. */
  blown: { instrumentId: string; fuse: 'fuseMa' | 'fuseA' }[];
  /** How many times the circuit was solved to settle the bench. */
  passes: number;
  settled: boolean;
  /** Whether every island passed the engine's own checks. */
  verified: boolean;
  /** The potential of each net (`n1`, ...) relative to the reference of its island, for the nets that solved. */
  netVoltage: Record<string, number>;
  /** The nets whose island did not pass the engine's checks, or could not be solved: their numbers carry the marker. */
  unverifiedNets: string[];
  /** The nets that are the reference of their island, and how each was chosen. */
  references: Record<string, 'earth' | 'supply' | 'first'>;
  /** The current through each LED that is in the circuit, in amperes into its anode, by part. The drawing's brightness is read from it. */
  leds: Record<string, number>;
  /** What each logic probe shows, by part. */
  probes: Record<string, ProbeState>;
  /** What each flip-flop and counter on the bench remembers, by part id: the numbers that `withLogic` writes into the part. */
  logic: Record<string, { state: number; clock: number }>;
}

export const MAX_PASSES = 60;

/** A supply of the wrong sign by more than this is an IC the wrong way round. A supply that is limiting its current falls short of its setting, so the sign is what is looked at, not the size. */
const REVERSED_VOLTS = 0.3;

/** Whether a supply post of the bench has its plus where the minus pin of an IC is and its minus where the plus pin is. */
const reversedOnSupply = (
  compiled: Compiled,
  vcc: string | undefined,
  gnd: string | undefined,
): boolean =>
  vcc !== undefined &&
  gnd !== undefined &&
  [...compiled.supplies.values()].some((p) => p.pos === gnd && p.neg === vcc && p.pos !== p.neg);

const EPS = 1e-12;

function failureText(result: DCResult): string {
  return result.status === 'failed' ? result.diagnostics.map((d) => d.message).join(' ') : '';
}

const objectOf = (instrument: PlacedInstrument): ObjectRef => ({
  kind: 'instrument',
  id: instrument.id,
});

interface Settling {
  state: {
    blown: Set<string>;
    failed: Set<string>;
    limiting: Set<string>;
    tripped: Set<string>;
    range: Map<string, number>;
    logic: Map<string, LogicRun>;
  };
  /** The states the logic has been in while settling, to see that it has come round to one again, and whether it is now changed one output at a time. */
  seen: Set<string>;
  oneAtATime: boolean;
  /** Supplies that sit on the edge between the two modes, held in constant-voltage mode. */
  held: Set<string>;
  damage: DamageEvent[];
  partDamage: PartDamageEvent[];
  thermal: ThermalEvent[];
  trips: TripEvent[];
}

const asState = (s: Settling['state']): SimState => s;

function shuntCurrent(solved: Solved, id: string | undefined, node: string): number | undefined {
  if (id === undefined) return undefined;
  return islandFor(solved, node)?.elements.get(id)?.current;
}

/** The range a value needs, or the top one when it needs more than there is. */
function neededRange(ranges: readonly Range[], value: number): number {
  return autoRange(ranges, value) ?? ranges.length - 1;
}

// ---------------------------------------------------------------------------------------------------------------
// Logic

const numberOr = (v: unknown, fallback: number, max: number): number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max ? v : fallback;

/** What each logic part on the bench starts from: its memory as saved, and what that memory shows. A gate drives nothing yet. */
function initialLogic(doc: BenchDocument): Map<string, LogicRun> {
  const out = new Map<string, LogicRun>();
  for (const part of doc.parts) {
    // A relay, a thyristor or a 555 remembers a state, which is kept with the part in the same two numbers.
    if (latchKind(part.type, part.params) !== undefined) {
      out.set(part.id, {
        drives: {},
        state: numberOr(part.params['state'], 0, 3),
        clock: 0,
        mode: 'ok',
      });
      continue;
    }
    if (part.type !== 'ic-dip14' && part.type !== 'ic-dip16') continue;
    const device = LOGIC_DEVICES[String(part.params['device'])];
    if (device === undefined) continue;
    const memory = {
      state: numberOr(part.params['state'], 0, 1_073_741_823),
      clock: numberOr(part.params['clock'], 0, 31),
    };
    out.set(part.id, { drives: drivesOfMemory(device, memory), ...memory, mode: 'ok' });
  }
  return out;
}

interface LogicRead {
  partId: string;
  ref: string;
  device: LogicDevice;
  levels: Levels;
  volts: Record<string, number>;
  supply: number;
}

/**
 * What is wrong with the logic parts of a bench: a part with no supply, or with one outside what it works on, an input at a
 * voltage that is neither a low nor a high, and two outputs that drive one conductor to different levels.
 */
function logicFindings(compiled: Compiled, solved: Solved, state: SimState): SimFinding[] {
  const out: SimFinding[] = [];
  const driven = new Map<string, { level: 'H' | 'L'; partId: string }[]>();
  for (const r of readLogic(compiled, solved)) {
    const run = state.logic.get(r.partId);
    const wiring = compiled.logic.get(r.partId);
    if (run === undefined || wiring === undefined) continue;
    const objects: ObjectRef[] = [{ kind: 'part', id: r.partId }];
    if (run.mode === 'off') {
      out.push({
        // A supply of the wrong sign is not a part with no supply: it is a part put in the wrong way round.
        code:
          r.supply < -REVERSED_VOLTS ||
          reversedOnSupply(compiled, wiring.nodes[r.device.vcc], wiring.nodes[r.device.gnd])
            ? 'IC_REVERSED'
            : 'IC_NOT_POWERED',
        severity: 'warning',
        objects,
        params: { ref: r.ref, volts: r.supply },
      });
      continue;
    }
    if (run.mode === 'range' || r.supply > VCC_ABSOLUTE) {
      out.push({
        code: 'IC_SUPPLY_OUT_OF_RANGE',
        severity: 'warning',
        objects,
        params: { ref: r.ref, volts: r.supply, over: r.supply > VCC_ABSOLUTE ? 1 : 0 },
      });
    }
    for (const pin of r.device.inputs) {
      if (r.levels[pin] === 'X' && r.volts[pin] !== undefined) {
        out.push({
          code: 'LOGIC_LEVEL_UNDEFINED',
          severity: 'warning',
          objects,
          params: { ref: r.ref, pin, volts: r.volts[pin]! },
        });
      }
    }
    for (const pin of r.device.outputs) {
      const drive = run.drives[pin];
      const node = wiring.nodes[pin];
      if (node === undefined || (drive !== 'H' && drive !== 'L')) continue;
      driven.set(node, [...(driven.get(node) ?? []), { level: drive, partId: r.partId }]);
    }
  }
  for (const group of driven.values()) {
    if (!group.some((g) => g.level === 'H') || !group.some((g) => g.level === 'L')) continue;
    const ids = [...new Set(group.map((g) => g.partId))];
    out.push({
      code: 'OUTPUT_CONTENTION',
      severity: 'warning',
      objects: ids.map((id) => ({ kind: 'part' as const, id })),
      params: { refs: ids.map((id) => compiled.logic.get(id)?.ref ?? id).join(', ') },
    });
  }
  return out;
}

/** The voltage of each input pin against the ground pin of the part, read as a level, and the supply across the part. */
function readLogic(compiled: Compiled, solved: Solved): LogicRead[] {
  return [...compiled.logic.values()]
    .sort((a, b) => naturalOrder(a.ref, b.ref))
    .map((wiring) => {
      const device = LOGIC_DEVICES[wiring.device]!;
      const gnd = wiring.nodes[device.gnd]!;
      const levels: Record<string, Level> = {};
      const volts: Record<string, number> = {};
      for (const pin of device.inputs) {
        const v = between(solved, wiring.nodes[pin]!, gnd);
        if (v !== undefined) volts[pin] = v;
        levels[pin] = v === undefined ? 'X' : readLevel(v);
      }
      return {
        partId: wiring.partId,
        ref: wiring.ref,
        device,
        levels,
        volts,
        supply: between(solved, wiring.nodes[device.vcc]!, gnd) ?? 0,
      };
    });
}

const naturalOrder = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true });

const sameRun = (a: LogicRun, b: LogicRun): boolean =>
  a.mode === b.mode &&
  a.state === b.state &&
  a.clock === b.clock &&
  Object.keys(b.drives).every((pin) => a.drives[pin] === b.drives[pin]);

const logicKey = (logic: ReadonlyMap<string, LogicRun>): string =>
  JSON.stringify([...logic.entries()].sort(([a], [b]) => a.localeCompare(b)));

/**
 * The nodes that only logic parts touch: an output of one part into the inputs of others and nothing else (no resistor, no
 * meter, no lamp). The level on such a node is what its driver drives, so it can be worked out without solving the circuit again.
 */
const internalCache = new WeakMap<Compiled, Set<string>>();
function internalNodes(compiled: Compiled): Set<string> {
  const known = internalCache.get(compiled);
  if (known !== undefined) return known;
  const logicParts = new Set(compiled.logic.keys());
  const other = new Set<string>();
  for (const e of compiled.elements) {
    const own = e.owner.kind === 'part' && logicParts.has(e.owner.id);
    if (!own) for (const node of Object.values(e.element.nodes)) other.add(node);
  }
  const nodes = new Set<string>();
  for (const w of compiled.logic.values()) {
    const device = LOGIC_DEVICES[w.device]!;
    for (const pin of [...device.inputs, ...device.outputs]) {
      const node = w.nodes[pin];
      if (node !== undefined && node !== '0' && !other.has(node)) nodes.add(node);
    }
    // The supply nodes of a part are not logic nodes.
    nodes.delete(w.nodes[device.vcc]!);
    nodes.delete(w.nodes[device.gnd]!);
  }
  internalCache.set(compiled, nodes);
  return nodes;
}

/**
 * Carries the logic of the bench to rest without solving the circuit between the steps, for the nodes that only logic touches.
 * Each step is what a pass of the bench does (every part looks at its inputs and every output that should change changes),
 * but the level of an input on such a node is taken from what its driver now drives, so a chain of any length settles in as
 * many steps as it is long and not in as many solves. A state that comes round again (a latch let go by both inputs at once, a ring
 * of inverters) is not carried further: it returns nothing, and the passes of the bench deal with it as they always did.
 */
function propagateLogic(
  compiled: Compiled,
  reads: LogicRead[],
  first: Map<string, LogicRun>,
): Map<string, LogicRun> | undefined {
  const internal = internalNodes(compiled);
  if (internal.size === 0) return undefined;
  // The drivers of each node of this kind, by part and pin.
  const drivers = new Map<string, { partId: string; pin: string }[]>();
  let outputs = 0;
  for (const r of reads) {
    const w = compiled.logic.get(r.partId)!;
    for (const pin of r.device.outputs) {
      outputs += 1;
      const node = w.nodes[pin];
      if (node === undefined || !internal.has(node)) continue;
      const list = drivers.get(node) ?? [];
      list.push({ partId: r.partId, pin });
      drivers.set(node, list);
    }
  }
  if (drivers.size === 0) return undefined;
  const local = new Map(first);
  const seen = new Set<string>([logicKey(local)]);
  const limit = 2 * outputs + 50;
  for (let wave = 0; wave < limit; wave += 1) {
    const changes: [string, LogicRun][] = [];
    for (const r of reads) {
      const run = local.get(r.partId);
      if (run === undefined) continue;
      const w = compiled.logic.get(r.partId)!;
      const levels: Record<string, Level> = { ...r.levels };
      for (const pin of r.device.inputs) {
        const node = w.nodes[pin];
        const list = node === undefined ? undefined : drivers.get(node);
        if (list === undefined) continue;
        let level: Level | undefined;
        let conflict = false;
        for (const d of list) {
          const drive = local.get(d.partId)?.drives[d.pin];
          if (drive === undefined || drive === 'Z') continue;
          const v: Level = drive === 'H' ? 1 : drive === 'L' ? 0 : 'X';
          if (level === undefined) level = v;
          else if (level !== v) conflict = true;
        }
        if (conflict) levels[pin] = 'X';
        else if (level !== undefined) levels[pin] = level;
      }
      const mode = powerMode(r.supply);
      const ev = evaluate(r.device, run, levels, mode);
      const next: LogicRun = {
        drives: ev.drives,
        state: ev.memory.state,
        clock: ev.memory.clock,
        mode,
      };
      if (!sameRun(run, next)) changes.push([r.partId, next]);
    }
    if (changes.length === 0) return local;
    for (const [id, run] of changes) local.set(id, run);
    const key = logicKey(local);
    if (seen.has(key)) return undefined;
    seen.add(key);
  }
  return undefined;
}

/**
 * 0. The logic parts. What each output drives follows from the levels its part reads, and each level is read from the
 *    circuit the outputs were last given, so a chain of gates settles one gate further on each pass. Outputs that
 *    should change change together; a state that comes round again (a latch that two gates set at the same moment,
 *    a ring of inverters) is then changed one output at a time, in the order of the references, which settles a latch and
 *    leaves a ring with no rest, which is told as the bench not settling. Only when every output is at rest are the clock
 *    inputs looked at, all of them against the same solution, so that a counter that clocks another counts once.
 */
function settleLogic(compiled: Compiled, solved: Solved, s: Settling): boolean {
  const reads = readLogic(compiled, solved);
  if (reads.length === 0) return false;
  const changes: [string, LogicRun][] = [];
  for (const r of reads) {
    const run = s.state.logic.get(r.partId);
    if (run === undefined) continue;
    const mode = powerMode(r.supply);
    const ev = evaluate(r.device, run, r.levels, mode);
    const next: LogicRun = {
      drives: ev.drives,
      state: ev.memory.state,
      clock: ev.memory.clock,
      mode,
    };
    if (!sameRun(run, next)) changes.push([r.partId, next]);
  }
  if (changes.length === 0) {
    for (const r of reads) {
      const run = s.state.logic.get(r.partId);
      if (run === undefined) continue;
      const memory = clocked(r.device, run, r.levels, run.mode);
      if (!memoryEqual(run, memory))
        changes.push([r.partId, { ...run, state: memory.state, clock: memory.clock }]);
    }
    if (changes.length === 0) return false;
    for (const [id, run] of changes) s.state.logic.set(id, run);
    return true;
  }
  if (s.oneAtATime) {
    // One output pin, the first of the first part that has a change; a part whose only change is not a pin changes whole.
    const [id, next] = changes[0]!;
    const run = s.state.logic.get(id)!;
    const pin = Object.keys(next.drives)
      .sort((a, b) => Number(a) - Number(b))
      .find((p) => next.drives[p] !== run.drives[p]);
    s.state.logic.set(
      id,
      pin === undefined ? next : { ...run, drives: { ...run.drives, [pin]: next.drives[pin]! } },
    );
  } else {
    const trial = new Map(s.state.logic);
    for (const [id, run] of changes) trial.set(id, run);
    // Carry what can be carried to rest at once; what is left is the work of the next passes.
    const rest = propagateLogic(compiled, reads, trial) ?? trial;
    for (const [id, run] of rest) s.state.logic.set(id, run);
  }
  const key = logicKey(s.state.logic);
  if (s.seen.has(key) && !s.oneAtATime) s.oneAtATime = true;
  s.seen.add(key);
  return true;
}

/** The current of an element of the solved circuit, by its id. */
function currentOf(solved: Solved, id: string): number | undefined {
  for (const island of solved.islands) {
    const element = island.elements.get(id);
    if (element !== undefined) return element.current;
  }
  return undefined;
}

/**
 * 0b. The parts that remember: a relay, a thyristor, a 555. Each is asked what its next state is from the circuit it was
 *     just solved in. One that changes is solved again. A circuit that never rests (a relay that cuts off its own coil)
 *     runs out the passes and is told as not settled, as a ring of gates is.
 */
function settleLatches(compiled: Compiled, solved: Solved, s: Settling): boolean {
  let changed = false;
  for (const wiring of compiled.latches.values()) {
    const run = s.state.logic.get(wiring.partId);
    if (run === undefined) continue;
    const next = LATCH_MODELS[wiring.kind]!.next(
      { nodes: wiring.nodes, params: wiring.params, ref: wiring.ref },
      run.state,
      {
        volts: (a, b) => between(solved, a, b),
        current: (id) => currentOf(solved, id),
      },
    );
    if (next !== run.state) {
      s.state.logic.set(wiring.partId, { ...run, state: next });
      changed = true;
    }
  }
  return changed;
}

function settleOnce(doc: BenchDocument, compiled: Compiled, solved: Solved, s: Settling): boolean {
  // 0. Logic settles first, so that nothing below is decided on a circuit whose gates are still on their way.
  if (settleLogic(compiled, solved, s)) return true;
  if (settleLatches(compiled, solved, s)) return true;

  // 1. A supply that would give more than its limit limits instead. A supply that limits and then finds its output
  //    above its setting has two answers, and is held at constant voltage with a note.
  for (const instrument of doc.instruments) {
    const wiring = compiled.supplies.get(instrument.id);
    if (wiring === undefined || !wiring.active) continue;
    const panel = psuPanel(instrument);
    if (!wiring.limiting) {
      const element = islandFor(solved, wiring.pos)?.elements.get(`${instrument.ref}.Rout`);
      if (
        element !== undefined &&
        !s.held.has(instrument.id) &&
        element.current > panel.currentLimit * (1 + PSU_MODEL.limitTolerance) + EPS
      ) {
        if (panel.protect) {
          // With the overcurrent trip on, the output goes off instead of limiting, and everything is solved again.
          s.state.tripped.add(instrument.id);
          s.trips.push({ instrumentId: instrument.id, current: panel.currentLimit });
          s.state.limiting.clear();
          s.held.clear();
          return true;
        }
        s.state.limiting.add(instrument.id);
        return true;
      }
    } else if (!wiring.shorted) {
      const volts = between(solved, wiring.pos, wiring.neg);
      if (volts !== undefined && volts > panel.voltage + Math.max(1e-6, 1e-6 * panel.voltage)) {
        s.state.limiting.delete(instrument.id);
        s.held.add(instrument.id);
        return true;
      }
    }
  }

  // 2. A fuse opens when the current left after the supplies have limited is over its rating. The most overloaded one goes first, so that the order does
  //    not depend on anything but the bench. Everything is solved again from constant-voltage mode afterwards.
  const overloaded: (DamageEvent & { ratio: number })[] = [];
  for (const instrument of doc.settings.damage ? doc.instruments : []) {
    const wiring = compiled.meters.get(instrument.id);
    if (wiring === undefined) continue;
    for (const [fuse, element, node, rating] of [
      ['fuseA', wiring.shuntA, wiring.a10, DMM_MODEL.ampFuse],
      ['fuseMa', wiring.shuntMa, wiring.ma, DMM_MODEL.milliampFuse],
    ] as const) {
      const current = shuntCurrent(solved, element, node);
      if (current !== undefined && Math.abs(current) > rating * (1 + 1e-9)) {
        overloaded.push({
          instrumentId: instrument.id,
          fuse,
          current: Math.abs(current),
          rating,
          ratio: Math.abs(current) / rating,
        });
      }
    }
  }
  if (overloaded.length > 0) {
    overloaded.sort((a, b) => b.ratio - a.ratio || a.instrumentId.localeCompare(b.instrumentId));
    const first = overloaded[0]!;
    s.state.blown.add(fuseKey(first.instrumentId, first.fuse));
    s.damage.push({
      instrumentId: first.instrumentId,
      fuse: first.fuse,
      current: first.current,
      rating: first.rating,
    });
    s.state.limiting.clear();
    s.held.clear();
    return true;
  }

  // 2b. A part asked for twice what it can take fails open. The most stressed goes first, ties by name.
  if (doc.settings.damage) {
    const worst = partStresses(doc, solved, s.state.failed)
      .filter((x) => x.ratio >= FAILURE_FACTOR)
      .sort((a, b) => b.ratio - a.ratio || a.ref.localeCompare(b.ref))[0];
    if (worst !== undefined) {
      s.state.failed.add(worst.partId);
      s.partDamage.push({
        partId: worst.partId,
        ref: worst.ref,
        quantity: worst.quantity,
        value: worst.value,
        rating: worst.rating,
      });
      s.state.limiting.clear();
      s.held.clear();
      return true;
    }
  }

  // 2c. A regulator that would pass its shutdown temperature switches itself off. It stays off while the circuit is as it is, as
  //     a part that has failed does, but is not written into the bench as damage: a new circuit starts it again.
  for (const heat of regulatorHeat(doc, solved, s.state.failed)) {
    if (heat.temperature <= heat.shutdown) continue;
    s.state.failed.add(heat.partId);
    s.thermal.push(heat);
    s.state.limiting.clear();
    s.held.clear();
    return true;
  }

  // 3. Auto-range goes up when the reading does not fit. It never comes down while settling, which is what keeps it
  //    from flipping between two ranges that load the circuit differently.
  for (const instrument of doc.instruments) {
    const wiring = compiled.meters.get(instrument.id);
    if (wiring === undefined) continue;
    const panel = dmmPanel(instrument);
    if (panel.range !== 'auto') continue;
    const have = s.state.range.get(instrument.id) ?? 0;
    let needed: number | undefined;
    if (panel.mode === 'vdc') {
      const v = between(solved, wiring.vohm, wiring.com);
      if (v !== undefined) needed = neededRange(rangesOf('vdc'), v);
    } else if (panel.mode === 'ohm' && wiring.ohm === 'ready') {
      const ohms = resistanceOf(wiring, solved, ohmTestCurrent(Math.min(have, 5)));
      if (ohms !== undefined) needed = neededRange(rangesOf('ohm'), ohms);
    }
    if (needed !== undefined && needed > have) {
      s.state.range.set(instrument.id, needed);
      return true;
    }
  }
  return false;
}

/** The regulators of a bench with the power each dissipates and the junction temperature that gives, with no heat sink. */
export function regulatorHeat(
  doc: BenchDocument,
  solved: Solved,
  failed: ReadonlySet<string>,
): ThermalEvent[] {
  const out: ThermalEvent[] = [];
  for (const part of doc.parts) {
    if (part.type !== 'regulator' && part.type !== 'regulator-neg' && part.type !== 'regulator-adj')
      continue;
    const model = REGULATOR_MODELS[String(part.params['model'])];
    if (model === undefined || failed.has(part.id) || part.params['damaged'] === true) continue;
    // The heat is in the pass element, which carries the load current from the input to the output, and in the quiescent current.
    let power = 0;
    for (const island of solved.islands)
      for (const [id, r] of island.elements)
        if ([`${part.ref}.Go`, `${part.ref}.Rq`, `${part.ref}.Ia`].includes(id)) power += r.power;
    if (!(power > 0)) continue;
    out.push({
      partId: part.id,
      ref: part.ref,
      power,
      temperature: AMBIENT_TEMPERATURE + power * model.thermalResistance,
      shutdown: model.shutdownTemperature,
    });
  }
  return out;
}

export interface Stress {
  partId: string;
  ref: string;
  quantity: 'power' | 'current';
  value: number;
  rating: number;
  ratio: number;
}

/** How hard each part that can fail is being worked, against its rating. A part that has failed already is not asked about. */
export function partStresses(
  doc: BenchDocument,
  solved: Solved,
  failed: ReadonlySet<string>,
): Stress[] {
  const out: Stress[] = [];
  for (const part of doc.parts) {
    if (!CAN_FAIL.has(part.type) || part.params['damaged'] === true || failed.has(part.id))
      continue;
    const rating = ratingOf(part.type, part.params);
    if (rating === undefined) continue;
    // A part made of several devices is as stressed as its most stressed one.
    const ids =
      part.type === 'bridge-rectifier'
        ? ['D1', 'D2', 'D3', 'D4'].map((d) => `${part.ref}.${d}`)
        : [part.ref];
    for (const island of solved.islands) {
      const found = ids.flatMap((id) => {
        const e = island.elements.get(id);
        return e === undefined ? [] : [e];
      });
      if (found.length === 0) continue;
      const reading = (r: (typeof found)[number]): number =>
        rating.quantity === 'power'
          ? Math.abs(r.power)
          : Math.abs(
              part.type === 'transistor-npn' || part.type === 'transistor-pnp'
                ? (r.terminalCurrents['C'] ?? 0)
                : part.type === 'mosfet-n' || part.type === 'mosfet-p'
                  ? (r.terminalCurrents['D'] ?? 0)
                  : r.current,
            );
      const value = Math.max(...found.map(reading));
      out.push({
        partId: part.id,
        ref: part.ref,
        quantity: rating.quantity,
        value,
        rating: rating.value,
        ratio: value / rating.value,
      });
    }
  }
  return out;
}

function resistanceOf(wiring: MeterWiring, solved: Solved, current: number): number | undefined {
  const v = between(solved, wiring.vohm, wiring.com);
  return v === undefined ? undefined : v / current;
}

// ---------------------------------------------------------------------------------------------------------------
// Displays

const jackMismatch = (
  mode: ReturnType<typeof dmmPanel>['mode'],
  p: MeterWiring['plugged'],
): boolean => {
  switch (mode) {
    case 'vdc':
    case 'vac':
    case 'ohm':
    case 'cont':
    case 'diode':
      return p.ma || p.a10;
    case 'madc':
    case 'maac':
      return p.vohm || p.a10;
    case 'adc':
    case 'aac':
      return p.vohm || p.ma;
    case 'off':
      return false;
  }
};

function dmmDisplay(
  instrument: PlacedInstrument,
  wiring: MeterWiring,
  solved: Solved,
  state: SimState,
  verifiedNodes: (node: string) => boolean,
  accuracy: boolean,
  ac?: AcReading,
): DmmDisplay {
  const panel = dmmPanel(instrument);
  const ranges = rangesOf(panel.mode);
  const chosen = panel.range === 'auto' ? (state.range.get(instrument.id) ?? 0) : panel.range;
  const index = Math.min(chosen, Math.max(0, ranges.length - 1));
  const range = ranges[index];
  const base: DmmDisplay = {
    kind: 'dmm',
    mode: panel.mode,
    state: 'off',
    text: '',
    unit: '',
    rangeIndex: index,
    fullScale: range?.fullScale ?? 0,
    auto: panel.range === 'auto',
    beep: false,
    accuracyApplied: accuracy,
    fuseMa: state.blown.has(fuseKey(instrument.id, 'fuseMa')) ? 'blown' : 'ok',
    fuseA: state.blown.has(fuseKey(instrument.id, 'fuseA')) ? 'blown' : 'ok',
    unverified: !verifiedNodes(wiring.vohm) || !verifiedNodes(wiring.com),
  };
  if (panel.mode === 'off' || range === undefined) return base;

  const invalid = (reason: NonNullable<DmmDisplay['reason']>): DmmDisplay => ({
    ...base,
    state: 'invalid',
    reason,
    text: '----',
  });
  const overload = (extra: Partial<DmmDisplay> = {}): DmmDisplay => ({
    ...base,
    ...extra,
    state: 'overload',
    text: 'OL',
  });
  const shows = (
    value: number,
    unit: 'V' | 'A' | 'Ω',
    scale: 'milli' | 'base' | 'ohm',
    extra: Partial<DmmDisplay> = {},
    at: number = index,
  ): DmmDisplay => {
    const used = ranges[at] ?? range;
    const placed = { rangeIndex: at, fullScale: used.fullScale };
    // "Apply the stated accuracy" adds the worst the display may be off by, in the direction that makes the number
    // larger. The same bench always shows the same error, and the solved value is kept as it is.
    const stated =
      panel.mode === 'vac' || panel.mode === 'maac' || panel.mode === 'aac'
        ? DMM_ACCURACY_AC
        : DMM_ACCURACY;
    const offset = accuracy
      ? (value < 0 ? -1 : 1) *
        ((stated.percent / 100) * Math.abs(value) + stated.counts * used.step)
      : 0;
    if (Math.abs(value + offset) > used.fullScale * (1 + 1e-9))
      return overload({ value, ...placed, ...extra });
    const shown = roundToStep(value + offset, used.step);
    const text = formatReading(shown, used.step, unit, scale);
    return {
      ...base,
      ...placed,
      ...extra,
      state: 'ok',
      value,
      shown,
      text: text.text,
      unit: text.unit,
    };
  };

  if (jackMismatch(panel.mode, wiring.plugged)) return invalid('jack-mismatch');

  switch (panel.mode) {
    case 'vdc': {
      // The mean of a waveform that a rectifier made: from a solve in time, when the circuit needs one.
      if (ac?.mean === true)
        return ac.failed
          ? invalid('failed')
          : shows(
              ac.value,
              'V',
              'base',
              { method: ac.method, unverified: base.unverified || !ac.verified },
              panel.range === 'auto' ? neededRange(ranges, ac.value) : index,
            );
      const v = between(solved, wiring.vohm, wiring.com);
      return v === undefined ? invalid('failed') : shows(v, 'V', 'base');
    }
    case 'vac':
    case 'maac':
    case 'aac': {
      if (ac === undefined || ac.failed) return invalid('failed');
      const volts = panel.mode === 'vac';
      const milli = panel.mode === 'maac';
      const plugged = volts ? true : milli ? wiring.plugged.ma : wiring.plugged.a10;
      const shunt = milli ? DMM_MODEL.milliampShunt : DMM_MODEL.ampShunt;
      const reading = plugged ? ac.value : 0;
      // The AC ranges change nothing in the circuit either, so the best one is chosen from the reading.
      return shows(
        reading,
        volts ? 'V' : 'A',
        milli ? 'milli' : 'base',
        {
          method: ac.method,
          ...(ac.frequency !== undefined && { frequency: ac.frequency }),
          outOfBand: ac.outOfBand,
          unverified: base.unverified || !ac.verified,
          ...(!volts && { burden: Math.abs(reading) * shunt }),
        },
        panel.range === 'auto' ? neededRange(ranges, reading) : index,
      );
    }
    case 'madc':
    case 'adc': {
      const element = panel.mode === 'madc' ? wiring.shuntMa : wiring.shuntA;
      const node = panel.mode === 'madc' ? wiring.ma : wiring.a10;
      const plugged = panel.mode === 'madc' ? wiring.plugged.ma : wiring.plugged.a10;
      const shunt = panel.mode === 'madc' ? DMM_MODEL.milliampShunt : DMM_MODEL.ampShunt;
      if (!plugged) return shows(0, 'A', panel.mode === 'madc' ? 'milli' : 'base');
      if (ac?.mean === true && element !== undefined)
        return ac.failed
          ? invalid('failed')
          : shows(
              ac.value,
              'A',
              panel.mode === 'madc' ? 'milli' : 'base',
              {
                burden: Math.abs(ac.value) * shunt,
                method: ac.method,
                unverified: base.unverified || !ac.verified,
              },
              panel.range === 'auto' ? neededRange(ranges, ac.value) : index,
            );
      // A blown fuse is an open circuit: the meter reads nothing, and the console says why.
      const current = element === undefined ? 0 : shuntCurrent(solved, element, node);
      if (current === undefined) return invalid('failed');
      // Current ranges change nothing in the circuit, so the best one is chosen from the reading itself.
      return shows(
        current,
        'A',
        panel.mode === 'madc' ? 'milli' : 'base',
        { burden: Math.abs(current) * shunt },
        panel.range === 'auto' ? neededRange(ranges, current) : index,
      );
    }
    case 'diode': {
      if (wiring.ohm === 'energised') return invalid('energised');
      const volts = between(solved, wiring.vohm, wiring.com);
      if (volts === undefined) return invalid('failed');
      // Reverse biased or nothing there: the open-circuit voltage of the test, and the meter says OL.
      if (volts >= DMM_MODEL.diodeOverload) return overload({ value: volts, testVolts: volts });
      return shows(volts, 'V', 'base', {
        testVolts: volts,
        testCurrent: (DMM_MODEL.diodeOpenVolts - volts) / DMM_MODEL.diodeResistance,
      });
    }
    case 'ohm':
    case 'cont': {
      if (wiring.ohm === 'energised') return invalid('energised');
      if (wiring.ohm === 'open') return overload();
      const current = panel.mode === 'cont' ? DMM_MODEL.continuityCurrent : ohmTestCurrent(index);
      if (wiring.vohm === wiring.com)
        return shows(0, 'Ω', 'ohm', {
          testCurrent: current,
          testVolts: 0,
          beep: panel.mode === 'cont',
        });
      const volts = between(solved, wiring.vohm, wiring.com);
      if (volts === undefined) return invalid('failed');
      const ohms = volts / current;
      return shows(ohms, 'Ω', 'ohm', {
        testCurrent: current,
        testVolts: volts,
        beep: panel.mode === 'cont' && ohms <= DMM_MODEL.continuityThreshold,
      });
    }
  }
}

function psuDisplay(
  instrument: PlacedInstrument,
  compiled: Compiled,
  solved: Solved,
  verified: boolean,
  tripped: boolean,
): PsuDisplay {
  const panel = psuPanel(instrument);
  const wiring = compiled.supplies.get(instrument.id)!;
  const blank: PsuDisplay = {
    kind: 'psu',
    powered: panel.power,
    outputOn: panel.output,
    mode: 'off',
    volts: 0,
    amps: 0,
    watts: 0,
    preset: false,
    voltsText: '',
    ampsText: '',
    tripped,
    unverified: false,
    failed: false,
  };
  if (!panel.power) return blank;
  if (tripped) return { ...blank, voltsText: 'PROT', ampsText: '' };
  const text = (volts: number, amps: number): Pick<PsuDisplay, 'voltsText' | 'ampsText'> => ({
    voltsText: volts.toFixed(2),
    ampsText: amps.toFixed(3),
  });
  if (!wiring.active) {
    return { ...blank, volts: panel.voltage, preset: true, ...text(panel.voltage, 0) };
  }
  if (wiring.limiting && wiring.shorted) {
    // The posts are joined: the voltage is nothing and the whole limit circulates.
    return {
      ...blank,
      mode: 'CC',
      amps: panel.currentLimit,
      ...text(0, roundToStep(panel.currentLimit, PSU_MODEL.currentStep)),
      unverified: !verified,
    };
  }
  const volts = between(solved, wiring.pos, wiring.neg);
  const island = islandFor(solved, wiring.pos);
  if (volts === undefined || island === undefined) {
    return {
      ...blank,
      mode: wiring.limiting ? 'CC' : 'CV',
      failed: true,
      voltsText: '--.--',
      ampsText: '-.---',
    };
  }
  const amps = wiring.limiting
    ? wiring.shorted
      ? panel.currentLimit
      : panel.currentLimit - volts * PSU_MODEL.shuntConductance
    : (island.elements.get(`${instrument.ref}.Rout`)?.current ?? 0);
  const v = roundToStep(volts, PSU_MODEL.voltageStep);
  const a = roundToStep(amps, PSU_MODEL.currentStep);
  return {
    ...blank,
    mode: wiring.limiting ? 'CC' : 'CV',
    volts,
    amps,
    watts: volts * amps,
    ...text(v, a),
    unverified: !verified,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The whole bench

/** A bench with contact resistances keeps each lead and its strip apart, so its nets are not those of the picture. */
function solvingNets(doc: BenchDocument, res: NetResolution): NetResolution {
  return doc.settings.contactResistance > 0 ? resolveNets(doc, { separateLeads: true }) : res;
}

/** Below this much resistance across its output a source is in a short circuit. */
export const SHORT_CIRCUIT_OHMS = 1;

/** A supply set below this is asked for nothing: the volts and amps it shows are the circuit's offsets, and their ratio is not a resistance. */
export const SHORT_CIRCUIT_MIN_SET = 0.01;

/** The bench settled, with what the pass that settled it was made of. `simulate` reads the displays from it. */
export interface Settled {
  /** The nets the bench was solved on: those of the picture, or with a node for each lead when contacts have resistance. */
  nets: NetResolution;
  compiled: Compiled;
  solved: Solved;
  /** The first solution, before any instrument changed the circuit. */
  first: { compiled: Compiled; solved: Solved; state: SimState };
  state: SimState;
  held: ReadonlySet<string>;
  damage: DamageEvent[];
  partDamage: PartDamageEvent[];
  thermal: ThermalEvent[];
  trips: TripEvent[];
  passes: number;
  settled: boolean;
}

/** Solves the bench, and solves it again whenever an instrument changes the circuit, until nothing more changes. */
export function settleBench(doc: BenchDocument, res: NetResolution = resolveNets(doc)): Settled {
  const nets = solvingNets(doc, res);
  const s: Settling = {
    state: {
      blown: new Set(),
      failed: new Set(),
      limiting: new Set(),
      tripped: new Set(),
      range: new Map(),
      logic: initialLogic(doc),
    },
    seen: new Set(),
    oneAtATime: false,
    held: new Set(),
    damage: [],
    partDamage: [],
    thermal: [],
    trips: [],
  };
  for (const instrument of doc.instruments) {
    if (instrument.type === 'dmm') {
      const panel = dmmPanel(instrument);
      if (panel.fuseMa === 'blown') s.state.blown.add(fuseKey(instrument.id, 'fuseMa'));
      if (panel.fuseA === 'blown') s.state.blown.add(fuseKey(instrument.id, 'fuseA'));
    }
    if (instrument.type === 'psu' && psuPanel(instrument).tripped)
      s.state.tripped.add(instrument.id);
  }

  let compiled = compile(doc, nets, asState(s.state));
  let solved = solveCompiled(compiled, nets);
  const first = {
    compiled,
    solved,
    state: {
      blown: new Set(s.state.blown),
      failed: new Set<string>(),
      limiting: new Set<string>(),
      tripped: new Set(s.state.tripped),
      range: new Map<string, number>(),
      logic: new Map(s.state.logic),
    },
  };
  let passes = 1;
  let settled = false;
  while (passes <= MAX_PASSES) {
    if (!settleOnce(doc, compiled, solved, s)) {
      settled = true;
      break;
    }
    passes += 1;
    compiled = compile(doc, nets, asState(s.state));
    solved = solveCompiled(compiled, nets);
  }
  return {
    nets,
    compiled,
    solved,
    first,
    state: asState(s.state),
    held: s.held,
    damage: s.damage,
    partDamage: s.partDamage,
    thermal: s.thermal,
    trips: s.trips,
    passes,
    settled,
  };
}

/** A 555 with no supply (under 2.5 V, as for the logic parts), or with one outside its 4.5 to 16 V. */
function timerFindings(
  doc: BenchDocument,
  nets: NetResolution,
  solved: Solved,
  compiled: Compiled,
): SimFinding[] {
  const out: SimFinding[] = [];
  for (const wiring of compiled.latches.values()) {
    if (wiring.kind !== 'ne555') continue;
    const part = doc.parts.find((p) => p.id === wiring.partId);
    if (part === undefined) continue;
    const vcc = nets.netOf.get(terminalVertex(part.id, '8'));
    const gnd = nets.netOf.get(terminalVertex(part.id, '1'));
    const supply = vcc === undefined || gnd === undefined ? undefined : between(solved, vcc, gnd);
    const objects: ObjectRef[] = [{ kind: 'part', id: part.id }];
    if (supply === undefined || supply < 2.5) {
      out.push({
        code:
          (supply !== undefined && supply < -REVERSED_VOLTS) || reversedOnSupply(compiled, vcc, gnd)
            ? 'IC_REVERSED'
            : 'IC_NOT_POWERED',
        severity: 'warning',
        objects,
        params: { ref: part.ref, volts: supply ?? 0 },
      });
    } else if (supply < NE555.minSupply || supply > NE555.maxSupply) {
      out.push({
        code: 'IC_SUPPLY_OUT_OF_RANGE',
        severity: 'warning',
        objects,
        params: { ref: part.ref, volts: supply, over: supply > NE555.maxSupply ? 1 : 0 },
      });
    }
  }
  return out;
}

export function simulate(doc: BenchDocument, res: NetResolution = resolveNets(doc)): BenchSolution {
  const settledBench = settleBench(doc, res);
  const {
    nets,
    compiled,
    solved,
    first,
    state,
    held,
    damage,
    partDamage,
    thermal,
    trips,
    passes,
    settled,
  } = settledBench;
  const findings: SimFinding[] = [];
  const ac = acReadings(doc, settledBench);
  const scopes = scopeDisplays(doc, settledBench);
  const displays: Record<string, InstrumentDisplay> = {};
  const verifiedAt = (node: string): boolean => {
    const island = islandFor(solved, node);
    return (
      island === undefined || (island.result.status === 'ok' && island.result.verification.verified)
    );
  };

  for (const instrument of doc.instruments) {
    if (instrument.type === 'psu') {
      const wiring = compiled.supplies.get(instrument.id)!;
      const panel = psuPanel(instrument);
      const tripped = state.tripped.has(instrument.id);
      const display = psuDisplay(instrument, compiled, solved, verifiedAt(wiring.pos), tripped);
      displays[instrument.id] = display;
      if (tripped) {
        findings.push({
          code: 'PSU_PROTECTION_TRIPPED',
          severity: 'warning',
          objects: [objectOf(instrument)],
          params: { ref: instrument.ref, limit: panel.currentLimit },
        });
      }
      if (display.mode === 'CC' && !display.failed) {
        findings.push({
          code: 'PSU_CURRENT_LIMIT',
          severity: 'warning',
          objects: [objectOf(instrument)],
          params: {
            ref: instrument.ref,
            limit: panel.currentLimit,
            volts: display.volts,
            setVolts: panel.voltage,
          },
        });
      }
      if (held.has(instrument.id)) {
        findings.push({
          code: 'PSU_OUTPUT_BOUNDARY',
          severity: 'warning',
          objects: [objectOf(instrument)],
          params: { ref: instrument.ref },
        });
      }
      if (
        !display.failed &&
        wiring.active &&
        (wiring.shorted || (panel.voltage > SHORT_CIRCUIT_MIN_SET && shortAcross(display)))
      ) {
        findings.push(
          shortFinding(instrument.ref, objectOf(instrument), display.volts, display.amps),
        );
      }
    }
    if (instrument.type === 'dmm') {
      const wiring = compiled.meters.get(instrument.id)!;
      const display = dmmDisplay(
        instrument,
        wiring,
        solved,
        state,
        verifiedAt,
        doc.settings.instrumentAccuracy,
        ac.get(instrument.id),
      );
      displays[instrument.id] = display;
      if (display.outOfBand === true) {
        findings.push({
          code: 'METER_FREQUENCY_RANGE',
          severity: 'warning',
          objects: [objectOf(instrument)],
          params: { ref: instrument.ref, hz: display.frequency ?? 0 },
        });
      }
      findings.push(...meterFindings(instrument, wiring, display, compiled, first, doc, nets));
    }
  }

  for (const instrument of doc.instruments) {
    if (instrument.type === 'fgen') {
      const panel = fgenPanel(instrument);
      displays[instrument.id] = {
        kind: 'fgen',
        output: panel.output,
        shape: panel.shape,
        frequency: panel.frequency,
        openCircuitPeak: fgenOpenCircuit(panel).peak,
        outputImpedance: panel.outputImpedance,
        limited: fgenOpenCircuit(panel).limited,
        offset: panel.offset,
        duty: panel.duty,
        load: panel.load,
      };
    }
    if (instrument.type === 'mains') {
      const panel = mainsPanel(instrument);
      displays[instrument.id] = {
        kind: 'mains',
        output: panel.output,
        volts: panel.voltage,
        frequency: panel.frequency,
      };
    }
    if (instrument.type === 'scope') {
      const entry = scopes.byId.get(instrument.id)!;
      displays[instrument.id] = entry.display;
      findings.push(...entry.findings);
    }
  }
  findings.push(...scopes.loops);
  const meters = meterDisplays(doc, settledBench);
  Object.assign(displays, meters.displays);
  findings.push(...meters.findings);

  // A battery with next to nothing across it is in a short circuit as well.
  for (const [partId, battery] of compiled.batteries) {
    const island = islandFor(solved, battery.plus);
    const current = island?.elements.get(`${battery.ref}.Rint`)?.current;
    const volts = between(solved, battery.plus, battery.minus);
    if (current === undefined || volts === undefined) continue;
    if (
      battery.plus === battery.minus ||
      (Math.abs(current) > EPS && Math.abs(volts / current) < SHORT_CIRCUIT_OHMS)
    ) {
      findings.push(shortFinding(battery.ref, { kind: 'part', id: partId }, volts, current));
    }
  }

  for (const [id, fuse] of [...state.blown].map(
    (k) => k.split(':') as [string, 'fuseMa' | 'fuseA'],
  )) {
    const instrument = doc.instruments.find((i) => i.id === id);
    if (instrument === undefined) continue;
    findings.push({
      code: 'FUSE_BLOWN',
      severity: 'warning',
      objects: [objectOf(instrument)],
      params: {
        ref: instrument.ref,
        jack: fuse === 'fuseMa' ? 'mA' : '10A',
        rating: fuse === 'fuseMa' ? DMM_MODEL.milliampFuse : DMM_MODEL.ampFuse,
      },
    });
  }

  // An LED with the supply across it the wrong way round: more than half a volt of reverse voltage, and it does not light.
  for (const part of doc.parts) {
    if (part.type !== 'led') continue;
    for (const island of solved.islands) {
      const r = island.elements.get(part.ref);
      if (r !== undefined && r.voltage < -0.5) {
        findings.push({
          code: 'LED_REVERSED',
          severity: 'warning',
          objects: [{ kind: 'part', id: part.id }],
          params: { ref: part.ref, volts: -r.voltage },
        });
      }
    }
  }
  // An op-amp whose supply pins are less than three volts apart is not powered, whatever its other pins are on.
  for (const part of doc.parts) {
    const quad = part.type === 'ic-dip14' && part.params['device'] === 'LM324';
    const amplifier =
      part.type === 'ic-dip8' &&
      (part.params['device'] === 'LM741' || part.params['device'] === 'LM358');
    if ((!quad && !amplifier) || !isModelled(part.type, part.params)) continue;
    const pins = quad ? ['4', '11'] : part.params['device'] === 'LM358' ? ['8', '4'] : ['7', '4'];
    const nodes = pins.map((pin) => nets.netOf.get(terminalVertex(part.id, pin)));
    const high =
      nodes[0] === undefined ? undefined : between(solved, nodes[0], nodes[1] ?? nodes[0]);
    if (nodes[0] === undefined || nodes[1] === undefined || high === undefined || high < 3) {
      findings.push({
        code:
          (high !== undefined && high < -REVERSED_VOLTS) ||
          reversedOnSupply(compiled, nodes[0], nodes[1])
            ? 'IC_REVERSED'
            : 'IC_NOT_POWERED',
        severity: 'warning',
        objects: [{ kind: 'part', id: part.id }],
        params: { ref: part.ref, volts: high ?? 0 },
      });
    }
  }
  findings.push(...logicFindings(compiled, solved, state));
  findings.push(...timerFindings(doc, nets, solved, compiled));
  // A regulator whose input is within its dropout of its output has stopped regulating: its output follows its input down.
  for (const part of doc.parts) {
    const model =
      part.type === 'regulator' || part.type === 'regulator-neg'
        ? REGULATOR_MODELS[String(part.params['model'])]
        : undefined;
    if (model === undefined || part.params['damaged'] === true) continue;
    const [i, c, o] = ['IN', 'COM', 'OUT'].map((pin) =>
      nets.netOf.get(terminalVertex(part.id, pin)),
    );
    if (i === undefined || c === undefined || o === undefined) continue;
    // A 79xx has its voltages below its common pin: the same test, mirrored.
    const sign = model.outputVoltage < 0 ? -1 : 1;
    const nominal = Math.abs(model.outputVoltage);
    const vin = between(solved, i, c);
    const vout = between(solved, o, c);
    if (vin !== undefined && vout !== undefined && sign * vin > 1 && sign * vout < 0.98 * nominal) {
      findings.push({
        code: 'REGULATOR_DROPOUT',
        severity: 'info',
        objects: [{ kind: 'part', id: part.id }],
        params: { ref: part.ref, vin: sign * vin, vout: sign * vout, nominal },
      });
    }
  }
  // A regulator that shut itself off, and one that is hot: the junction temperature from the power, with no heat sink.
  for (const event of thermal) {
    findings.push({
      code: 'REGULATOR_SHUTDOWN',
      severity: 'warning',
      objects: [{ kind: 'part', id: event.partId }],
      params: {
        ref: event.ref,
        power: event.power,
        temperature: event.temperature,
        shutdown: event.shutdown,
      },
    });
  }
  for (const heat of regulatorHeat(doc, solved, state.failed)) {
    if (heat.temperature < 100) continue;
    findings.push({
      code: 'REGULATOR_HOT',
      severity: 'info',
      objects: [{ kind: 'part', id: heat.partId }],
      params: { ref: heat.ref, power: heat.power, temperature: heat.temperature },
    });
  }
  for (const stress of partStresses(doc, solved, state.failed)) {
    if (stress.ratio < 1) continue;
    findings.push({
      code: 'RATING_EXCEEDED',
      severity: 'warning',
      objects: [{ kind: 'part', id: stress.partId }],
      params: {
        ref: stress.ref,
        quantity: stress.quantity,
        value: stress.value,
        rating: stress.rating,
        ratio: stress.ratio,
      },
    });
  }
  for (const part of doc.parts) {
    if (part.params['damaged'] === true || state.failed.has(part.id)) {
      const event = partDamage.find((d) => d.partId === part.id);
      findings.push({
        code: 'PART_FAILED',
        severity: 'warning',
        objects: [{ kind: 'part', id: part.id }],
        params: {
          ref: part.ref,
          quantity: event?.quantity ?? 'none',
          value: event?.value ?? 0,
          rating: event?.rating ?? 0,
        },
      });
    }
  }

  for (const part of compiled.notModelled) {
    findings.push({
      code: 'PART_NOT_MODELLED',
      severity: 'info',
      objects: [{ kind: 'part', id: part.id }],
      params: { ref: part.ref },
    });
  }

  // The nets of the picture (`n1`, ...) and the nodes that were solved are the same thing, except when contacts have a
  // resistance: then each lead has a node of its own, and a net is read at its strip.
  const nodeOfNet = new Map<string, string>();
  for (const net of res.nets) {
    const vertex = net.vertices.find((v) => v.startsWith('strip:')) ?? net.vertices[0]!;
    const node = nets.netOf.get(vertex);
    if (node !== undefined) nodeOfNet.set(net.id, node);
  }

  let verified = true;
  const badNodes = new Set<string>();
  const netVoltage: Record<string, number> = {};
  const references: BenchSolution['references'] = {};
  solved.islands.forEach((island, i) => {
    const involved = compiled.elements
      .filter((e) => Object.values(e.element.nodes).some((n) => island.nodes.includes(n)))
      .map((e) => e.owner);
    const objects: ObjectRef[] = [];
    for (const o of involved) {
      if (!objects.some((x) => x.kind === o.kind && x.id === o.id))
        objects.push({ kind: o.kind, id: o.id });
    }
    if (island.result.status === 'failed') {
      verified = false;
      island.nodes.forEach((n) => badNodes.add(n));
      findings.push({
        code: 'SOLVE_FAILED',
        severity: 'warning',
        objects,
        params: { island: i + 1, message: failureText(island.result) },
      });
      return;
    }
    if (!island.result.verification.verified) {
      verified = false;
      island.nodes.forEach((n) => badNodes.add(n));
      findings.push({
        code: 'SOLVE_UNVERIFIED',
        severity: 'warning',
        objects,
        params: {
          island: i + 1,
          failed: island.result.verification.checks
            .filter((c) => !c.passed)
            .map((c) => c.label)
            .join(', '),
        },
      });
    }
    for (const [id, node] of nodeOfNet) {
      const volts = island.voltage.get(node);
      if (volts !== undefined) netVoltage[id] = volts;
      if (node === island.reference) references[id] = island.referenceBy;
    }
  });
  if (!settled) {
    findings.push({ code: 'NOT_SETTLED', severity: 'warning', objects: [], params: { passes } });
  }
  const unverifiedNets = [...nodeOfNet].filter(([, node]) => badNodes.has(node)).map(([id]) => id);

  const leds: Record<string, number> = {};
  for (const part of doc.parts) {
    if (part.type !== 'led' && part.type !== 'logic-indicator') continue;
    for (const island of solved.islands) {
      const element = island.elements.get(part.ref);
      if (element !== undefined) leds[part.id] = element.current;
    }
  }
  Object.assign(
    leds,
    segmentCurrents(doc, (id) => {
      for (const island of solved.islands) {
        const element = island.elements.get(id);
        if (element !== undefined) return element.current;
      }
      return undefined;
    }),
  );
  const probes = readProbes(doc, nets, (a, b) => between(solved, a, b));

  const blown = [...state.blown]
    .map((k) => k.split(':') as [string, 'fuseMa' | 'fuseA'])
    .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))
    .map(([instrumentId, fuse]) => ({ instrumentId, fuse }));
  return {
    displays,
    findings,
    trips,
    damage,
    partDamage,
    blown,
    passes,
    settled,
    verified,
    netVoltage,
    unverifiedNets,
    references,
    leds,
    probes,
    logic: Object.fromEntries(
      [...state.logic].map(([id, run]) => [id, { state: run.state, clock: run.clock }]),
    ),
  };
}

/** A supply that is giving current into less than the short circuit resistance. */
const shortAcross = (display: PsuDisplay): boolean =>
  Math.abs(display.amps) > EPS && Math.abs(display.volts / display.amps) < SHORT_CIRCUIT_OHMS;

const shortFinding = (ref: string, object: ObjectRef, volts: number, amps: number): SimFinding => ({
  code: 'SHORT_CIRCUIT',
  severity: 'warning',
  objects: [object],
  params: {
    ref,
    ohms: Math.abs(amps) > EPS ? Math.abs(volts / amps) : 0,
    volts: Math.abs(volts),
    amps: Math.abs(amps),
  },
});

function meterFindings(
  instrument: PlacedInstrument,
  wiring: MeterWiring,
  display: DmmDisplay,
  compiled: Compiled,
  first: { compiled: Compiled; solved: Solved; state: SimState },
  doc: BenchDocument,
  res: NetResolution,
): SimFinding[] {
  const out: SimFinding[] = [];
  const panel = dmmPanel(instrument);
  const objects = [objectOf(instrument)];
  const p = wiring.plugged;
  const ref = instrument.ref;

  if (display.reason === 'jack-mismatch') {
    out.push({
      code: 'METER_JACK_MISMATCH',
      severity: 'warning',
      objects,
      params: {
        ref,
        mode: panel.mode,
        jacks: [p.vohm && 'VΩ', p.ma && 'mA', p.a10 && '10A'].filter(Boolean).join(', '),
      },
    });
  }
  if (display.reason === 'energised') {
    out.push({
      code: 'ENERGISED_RESISTANCE_MEASUREMENT',
      severity: 'warning',
      objects,
      params: { ref },
    });
  }
  if (display.state === 'overload' && panel.range !== 'auto' && display.value !== undefined) {
    out.push({
      code: 'RANGE_EXCEEDED',
      severity: 'info',
      objects,
      params: {
        ref,
        value: display.value,
        fullScale: display.fullScale,
        unit:
          panel.mode === 'vdc' ? 'V' : panel.mode === 'madc' || panel.mode === 'adc' ? 'A' : 'Ω',
      },
    });
  }

  // A voltmeter that is the only thing on each side of its probe points is in the middle of a branch: it passes the
  // whole branch current, which its 10 megohm lets through almost none of.
  if (
    panel.mode === 'vdc' &&
    wiring.inputResistance !== undefined &&
    p.vohm &&
    p.com &&
    wiring.vohm !== wiring.com
  ) {
    const a = other(compiled, wiring.vohm, instrument.id);
    const b = other(compiled, wiring.com, instrument.id);
    if (a.size === 1 && b.size === 1 && [...a][0] !== [...b][0]) {
      out.push({
        code: 'VOLTMETER_IN_SERIES',
        severity: 'warning',
        objects,
        params: { ref, reading: display.value ?? 0 },
      });
    }
  }

  // An ammeter with next to nothing between its probe points is across a source: it is a short circuit with a fuse.
  // That is read from the first solve, before the fuse opened, with and without the meter's shunt.
  if (panel.mode === 'madc' || panel.mode === 'adc') {
    const ma = panel.mode === 'madc';
    const element = ma
      ? first.compiled.meters.get(instrument.id)?.shuntMa
      : first.compiled.meters.get(instrument.id)?.shuntA;
    const node = ma ? wiring.ma : wiring.a10;
    const shunt = ma ? DMM_MODEL.milliampShunt : DMM_MODEL.ampShunt;
    const current = shuntCurrent(first.solved, element, node);
    if (element !== undefined && current !== undefined && Math.abs(current) > EPS) {
      const bare = compile(doc, res, first.state, { withoutShunt: new Set([instrument.id]) });
      const solvedBare = solveCompiled(bare, res);
      const open = between(solvedBare, node, wiring.com);
      if (open !== undefined) {
        const resistance = Math.abs(open) / Math.abs(current) - shunt;
        if (resistance <= DMM_MODEL.parallelFactor * shunt) {
          out.push({
            code: 'AMMETER_IN_PARALLEL',
            severity: 'warning',
            objects,
            params: {
              ref,
              current: Math.abs(current),
              volts: Math.abs(open),
              ohms: Math.max(0, resistance),
            },
          });
        }
      }
    }
  }
  return out;
}

/**
 * The part of a bench that the electrical result depends on, as a string. Where things are drawn is not in it, so
 * moving a part or bending a wire does not ask for a new solution (docs/virtual-lab/04 section 3: the connectivity
 * hash). Seatings, wires' ends, values, the settings of the instruments and the fuses are.
 */
export function electricalKey(doc: BenchDocument): string {
  return JSON.stringify([
    doc.seed,
    [
      doc.settings.toleranceMode,
      doc.settings.contactResistance,
      doc.settings.instrumentAccuracy,
      doc.settings.damage,
    ],
    doc.boards.map((b) => [b.id, b.model]),
    doc.parts.map((p) => [p.id, p.type, p.ref, p.params, p.seating ?? null]),
    doc.instruments.map((i) => [i.id, i.type, i.ref, i.panel]),
    doc.wires.map((w) => [w.id, w.a, w.b]),
  ]);
}

/**
 * The bench with what was damaged while it settled written into the panels, so that it is part of what is saved: the
 * fuses that opened, and the supplies whose trip switched their output off. The same document when there is none.
 */
export function withDamage(
  doc: BenchDocument,
  damage: readonly DamageEvent[],
  trips: readonly TripEvent[] = [],
  partDamage: readonly PartDamageEvent[] = [],
): BenchDocument {
  if (damage.length === 0 && trips.length === 0 && partDamage.length === 0) return doc;
  return {
    ...doc,
    parts: doc.parts.map((p) =>
      partDamage.some((d) => d.partId === p.id)
        ? { ...p, params: { ...p.params, damaged: true } }
        : p,
    ),
    instruments: doc.instruments.map((i) => {
      const fuses = damage.filter((d) => d.instrumentId === i.id);
      const tripped = trips.some((t) => t.instrumentId === i.id);
      if (fuses.length === 0 && !tripped) return i;
      return {
        ...i,
        panel: {
          ...i.panel,
          ...Object.fromEntries(fuses.map((d) => [d.fuse, 'blown'])),
          ...(tripped && { tripped: true, output: false }),
        },
      };
    }),
  };
}

/**
 * The bench with what its flip-flops and counters remember written into their settings, so that it is saved with the bench
 * and the next solution starts from it. The same document when nothing changed, which is also what makes a bench that has
 * settled settle the same way again.
 */
export function withLogic(
  doc: BenchDocument,
  logic: Readonly<Record<string, { state: number; clock: number }>>,
): BenchDocument {
  let changed = false;
  const parts = doc.parts.map((p) => {
    const memory = logic[p.id];
    if (memory === undefined) return p;
    if (p.params['state'] === memory.state && p.params['clock'] === memory.clock) return p;
    changed = true;
    return { ...p, params: { ...p.params, state: memory.state, clock: memory.clock } };
  });
  return changed ? { ...doc, parts } : doc;
}

/**
 * The findings that are mistakes of the student's, as against what the solver reports about itself, or what a setting makes
 * normal (a supply that limits its current is doing its job).
 */
export const MISTAKE_CODES: ReadonlySet<SimFindingCode> = new Set<SimFindingCode>([
  'SHORT_CIRCUIT',
  'FUSE_BLOWN',
  'PSU_PROTECTION_TRIPPED',
  'AMMETER_IN_PARALLEL',
  'VOLTMETER_IN_SERIES',
  'METER_JACK_MISMATCH',
  'ENERGISED_RESISTANCE_MEASUREMENT',
  'RATING_EXCEEDED',
  'PART_FAILED',
  'LED_REVERSED',
  'IC_NOT_POWERED',
  'IC_REVERSED',
  'IC_SUPPLY_OUT_OF_RANGE',
  'LOGIC_LEVEL_UNDEFINED',
  'OUTPUT_CONTENTION',
  'SCOPE_GROUND_LOOP',
  'ANALOG_REVERSED',
  'LCR_ENERGISED',
  'LA_NO_GROUND',
]);

/** The key a finding is noted under: what it is and what it is about, so that the same mistake is counted once. */
export function mistakeKey(finding: { code: string; objects: readonly ObjectRef[] }): string {
  return `${finding.code}:${finding.objects
    .map((o) => `${o.kind}-${o.id}`)
    .sort()
    .join(',')}`.slice(0, 120);
}

/**
 * The bench with the mistakes it showed noted in its experiment, once each, while it is in assessment mode and has not been
 * handed in, and only once a supply or a generator is switched on: a bench with nothing switched on, in the middle of being
 * built, has not made a mistake that matters yet. The same document when there is nothing new, so that noting a mistake is
 * not a step of the student's.
 */
export function withMistakes(
  doc: BenchDocument,
  findings: readonly { code: string; severity: string; objects: readonly ObjectRef[] }[],
): BenchDocument {
  const experiment = doc.experiment;
  if (
    doc.settings.mode !== 'assessment' ||
    experiment === undefined ||
    experiment.submission !== undefined
  )
    return doc;
  const energised = doc.instruments.some(
    (i) =>
      (i.type === 'psu' && psuPanel(i).power && psuPanel(i).output) ||
      (i.type === 'fgen' && fgenPanel(i).output) ||
      (i.type === 'mains' && mainsPanel(i).output),
  );
  if (!energised) return doc;
  const known = experiment.mistakes ?? {};
  const fresh = findings
    .filter((f) => f.severity === 'warning' && MISTAKE_CODES.has(f.code as SimFindingCode))
    .map(mistakeKey)
    .filter((key) => !(key in known));
  const room = MAX_MISTAKES - Object.keys(known).length;
  const keys = [...new Set(fresh)].slice(0, Math.max(0, room));
  if (keys.length === 0) return doc;
  return {
    ...doc,
    experiment: {
      ...experiment,
      mistakes: { ...known, ...Object.fromEntries(keys.map((k) => [k, 1])) },
    },
  };
}

import { terminalVertex } from '../connectivity.ts';
import type { BenchDocument } from '../document.ts';
import { fgenPanel } from '../instruments.ts';
import { LOGIC_DEVICES, powerMode, readLevel } from '../logic.ts';
import { between } from '../netlist.ts';
import { settleBench } from '../simulate.ts';
import type { Settled } from '../simulate.ts';
import { unpackFields } from './cells.ts';
import { addCell, addConstant } from './instance.ts';
import type { CellInstance } from './instance.ts';
import { legacyCell } from './legacy.ts';
import { NS, Simulator, clockSource } from './kernel.ts';
import type { Change, NetId, Oscillation, Violation } from './kernel.ts';

/**
 * The digital part of a bench run in time (docs/DIGITAL_LAB.md section 4). The bench is settled as it always is, which gives
 * the supply of each part, the levels that the switches and the tied pins put on the inputs, and what each part remembers.
 * From that the logic parts are put in the event-driven simulator, each with the delays of its data sheet, and the clocks
 * of the bench (the clock source, a function generator on a square wave) run. What comes out is the level of every net that a
 * logic pin is on, from time zero, as a list of changes: the data of the timing diagram and of the logic analyzer.
 *
 * The analog circuit is not solved again in time: a net that no logic output drives is a source at the level the settled
 * bench gave it, or a clock. That is true of a bench of logic, switches and indicators, and not of one whose logic inputs
 * come from an analog circuit that changes (a filter, an oscillator made of a capacitor and a resistor): those go on being
 * read by the analog solve.
 */

export interface StudySignal {
  /** One signal for each net a logic pin is on. */
  id: string;
  /** The net as the bench numbers it. */
  node: string;
  /** How a person names it: the output pin that drives it, or the clock, or where the input is. */
  label: string;
  role: 'output' | 'clock' | 'input';
  /** The part and pin that gives the name. */
  ref: string;
  pin: string;
  /** A level that never changes: a switch, a tie to the supply or ground. */
  constant: boolean;
  trace: readonly Change[];
}

export interface PartState {
  ref: string;
  device: string;
  /** What the part remembers at the end of the run, as the number that is saved with it. */
  state: number;
}

export type DigitalStudy =
  | {
      ok: true;
      durationPs: number;
      signals: StudySignal[];
      byNode: ReadonlyMap<string, readonly Change[]>;
      violations: Violation[];
      oscillation?: Oscillation;
      /** The run was cut short by the limit on events. */
      truncated: boolean;
      clocks: { ref: string; frequency: number; duty: number }[];
      parts: PartState[];
    }
  | { ok: false; reason: 'no-logic' };

export interface StudyOptions {
  /** How long to run, in nanoseconds. The default is eight periods of the slowest clock, or a microsecond with none. */
  durationNs?: number;
  /** Multiplies every delay and time of the parts: 1 is the data sheet, 0 an ideal part. */
  scale?: number;
  settled?: Settled;
}

const natural = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true });

interface Clock {
  ref: string;
  node: string;
  periodPs: number;
  duty: number;
}

/** The clocks that the bench has: a clock source part, and a function generator on a square or pulse wave that is on. */
function clocksOf(doc: BenchDocument, settled: Settled): Clock[] {
  const out: Clock[] = [];
  for (const part of doc.parts) {
    if (part.type !== 'clock-source') continue;
    const node = settled.nets.netOf.get(terminalVertex(part.id, 'OUT'));
    if (node === undefined) continue;
    const frequency = Number(part.params['frequency'] ?? 1000);
    if (!(frequency > 0)) continue;
    // A clock whose high is not a high to the parts (under 2 V) is not a clock to them.
    if (readLevel(Number(part.params['voltage'] ?? 5)) !== 1) continue;
    out.push({
      ref: part.ref,
      node,
      periodPs: Math.round(1e12 / frequency),
      duty: Number(part.params['duty'] ?? 50) / 100,
    });
  }
  for (const [id, wiring] of settled.compiled.generators) {
    const instrument = doc.instruments.find((i) => i.id === id);
    if (instrument === undefined || !wiring.active) continue;
    const panel = fgenPanel(instrument);
    if (panel.shape !== 'square' && panel.shape !== 'pulse') continue;
    if (!(panel.frequency > 0)) continue;
    // Its levels have to be a high and a low to the parts: 0 to 5 V is, 0 to 1 V is not.
    if (
      readLevel(panel.offset + panel.amplitude) !== 1 ||
      readLevel(panel.offset - panel.amplitude) !== 0
    )
      continue;
    out.push({
      ref: instrument.ref,
      node: wiring.out,
      periodPs: Math.round(1e12 / panel.frequency),
      duty: panel.shape === 'pulse' ? panel.duty / 100 : 0.5,
    });
  }
  return out;
}

export function digitalStudy(doc: BenchDocument, options: StudyOptions = {}): DigitalStudy {
  const settled = options.settled ?? settleBench(doc);
  const { compiled, solved } = settled;
  if (compiled.logic.size === 0) return { ok: false, reason: 'no-logic' };
  const scale = options.scale ?? 1;
  const sim = new Simulator();
  const nets = new Map<string, NetId>();
  const netFor = (node: string): NetId => {
    let n = nets.get(node);
    if (n === undefined) {
      n = sim.addNet(node);
      nets.set(node, n);
    }
    return n;
  };

  const wirings = [...compiled.logic.values()].sort((a, b) => natural(a.ref, b.ref));
  const driven = new Set<string>();
  const names = new Map<
    string,
    { label: string; role: StudySignal['role']; ref: string; pin: string }
  >();
  const readers = new Map<string, { gnd: string; ref: string; pin: string }>();
  for (const w of wirings) {
    const spec = legacyCell(LOGIC_DEVICES[w.device]!);
    const device = LOGIC_DEVICES[w.device]!;
    for (const pin of spec.outputs) {
      const node = w.nodes[pin];
      if (node === undefined) continue;
      driven.add(node);
      if (!names.has(node) || names.get(node)!.role !== 'output')
        names.set(node, {
          label: `${w.ref} ${spec.labels[pin] ?? pin}`,
          role: 'output',
          ref: w.ref,
          pin,
        });
    }
    for (const pin of spec.inputs) {
      const node = w.nodes[pin];
      if (node === undefined) continue;
      if (!readers.has(node)) readers.set(node, { gnd: w.nodes[device.gnd]!, ref: w.ref, pin });
      if (!names.has(node))
        names.set(node, {
          label: `${w.ref} ${spec.labels[pin] ?? pin}`,
          role: 'input',
          ref: w.ref,
          pin,
        });
    }
  }

  // The nets that something other than a logic output drives: a clock, or a level the settled bench gave.
  const clocks = clocksOf(doc, settled);
  const clockNodes = new Set<string>();
  const constant = new Set<string>();
  for (const c of clocks) {
    if (driven.has(c.node) || !readers.has(c.node)) continue;
    clockNodes.add(c.node);
    const driver = sim.addDriver(netFor(c.node), 'Z');
    clockSource(sim, driver, { periodPs: c.periodPs, duty: c.duty });
    names.set(c.node, { label: c.ref, role: 'clock', ref: c.ref, pin: 'OUT' });
  }
  for (const [node, r] of readers) {
    if (driven.has(node) || clockNodes.has(node)) continue;
    const v = between(solved, node, r.gnd);
    addConstant(sim, netFor(node), v === undefined ? 'X' : readLevel(v));
    constant.add(node);
  }

  const instances: { ref: string; device: string; instance: CellInstance }[] = [];
  for (const w of wirings) {
    const device = LOGIC_DEVICES[w.device]!;
    const spec = legacyCell(device);
    const pins: Record<string, NetId> = {};
    for (const pin of [...spec.inputs, ...spec.outputs]) {
      const node = w.nodes[pin];
      if (node !== undefined) pins[pin] = netFor(node);
    }
    const supply = between(solved, w.nodes[device.vcc]!, w.nodes[device.gnd]!) ?? 0;
    const run = settled.state.logic.get(w.partId);
    instances.push({
      ref: w.ref,
      device: w.device,
      instance: addCell(sim, spec, w.ref, pins, {
        fields: unpackFields(run?.state ?? 0, spec.radix),
        scale,
        mode: powerMode(supply),
      }),
    });
  }
  for (const n of nets.values()) sim.watch(n);

  const slowest = clocks.length === 0 ? 0 : Math.max(...clocks.map((c) => c.periodPs));
  const durationPs =
    options.durationNs !== undefined
      ? Math.round(options.durationNs * NS)
      : slowest > 0
        ? 8 * slowest
        : 1000 * NS;
  const result = sim.run(durationPs);

  const signals: StudySignal[] = [];
  const byNode = new Map<string, readonly Change[]>();
  for (const [node, net] of nets) {
    const trace = sim.traceOf(net);
    byNode.set(node, trace);
    const name = names.get(node);
    if (name === undefined) continue;
    signals.push({
      id: node,
      node,
      label: name.label,
      role: name.role,
      ref: name.ref,
      pin: name.pin,
      constant: constant.has(node),
      trace,
    });
  }
  signals.sort(
    (a, b) =>
      ({ clock: 0, input: 1, output: 2 })[a.role] - { clock: 0, input: 1, output: 2 }[b.role] ||
      natural(a.label, b.label),
  );
  return {
    ok: true,
    durationPs,
    signals,
    byNode,
    violations: sim.violations,
    ...(result.oscillation !== undefined && { oscillation: result.oscillation }),
    truncated: result.truncated,
    clocks: clocks.map((c) => ({ ref: c.ref, frequency: 1e12 / c.periodPs, duty: c.duty * 100 })),
    parts: instances.map((i) => ({ ref: i.ref, device: i.device, state: i.instance.state() })),
  };
}

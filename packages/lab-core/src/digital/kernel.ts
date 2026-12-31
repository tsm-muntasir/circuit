/**
 * The event-driven digital simulator (docs/DIGITAL_LAB.md section 2). It knows nothing of the bench, the breadboard or the
 * analog solve: it is nets, drivers, processes and a queue of events in time.
 *
 * Time is a whole number of picoseconds, so that a delay of 12 ns added to 12 ns is exactly 24 ns and an edge is on the
 * instant it is said to be. A level is `0`, `1`, `X` (unknown or in conflict) or `Z` (nothing drives it).
 *
 * How it runs. Every change of a driver is an event at a time. All the events at one instant are applied together; the nets
 * whose value changed wake the processes that read them; each process looks at the nets and schedules its outputs, at the
 * same instant (a delay of nothing is the next delta cycle, and not the same one) or later. The instant is finished when no
 * event is left at it. Nothing in this depends on how many gates are in a chain: a chain of ten thousand inverters is ten
 * thousand delta cycles. What is bounded is a loop that never rests (a ring of inverters with no delay): a combinational
 * network without a loop settles in at most as many delta cycles as it has processes, so an instant that takes more than a
 * little over twice that is an oscillation, and is said to be one.
 *
 * Delays are inertial. A process that changes its mind about an output before the first change has reached it cancels
 * the first, so a pulse shorter than the delay does not get through, as in a gate. A flip-flop that is clocked while its data
 * is still changing (a setup violation) or whose data changes just after (hold) is told by the process, which makes its output
 * `X` and reports it.
 */

export type Logic = 0 | 1 | 'X' | 'Z';

/** Picoseconds in a nanosecond. */
export const NS = 1000;
export const ns = (x: number): number => Math.round(x * NS);
export const seconds = (ps: number): number => ps / 1e12;
export const toPs = (s: number): number => Math.round(s * 1e12);

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

export type NetId = number;
export type DriverId = number;

export interface Change {
  /** The instant, in picoseconds, and the level from then on. */
  t: number;
  v: Logic;
}

export interface Violation {
  time: number;
  kind: 'setup' | 'hold' | 'pulse';
  /** The process that saw it, the pin of the part, and the distance in time that was too short. */
  process: string;
  pin: string;
  detail: string;
  /** How long the input was steady (set-up), changed after the edge (hold), or the pulse was, and the least that is allowed: in picoseconds. */
  gap?: number;
  limit?: number;
  /** The name of the pin as the data sheet gives it. */
  label?: string;
}

export interface Oscillation {
  time: number;
  /** The nets that were still changing when the instant was given up. */
  nets: string[];
}

interface NetState {
  name: string;
  value: Logic;
  /** What a net that nothing drives reads: a pull-up is 1. */
  pull: Logic | undefined;
  drivers: DriverId[];
  /** The value before the last change, the delta cycle it changed in, and the instant. */
  previous: Logic;
  changedDelta: number;
  changedAt: number;
  /** The value that the net had before the first change at the instant `changedAt`. */
  before: Logic;
  readers: number[];
  trace: Change[] | undefined;
}

interface Pending {
  token: number;
  time: number;
  value: Logic;
}

interface DriverState {
  net: NetId;
  value: Logic;
  pending: Pending | undefined;
}

export interface Context {
  /** The instant of this delta cycle, in picoseconds. */
  readonly time: number;
  /** The level of a net now, with `Z` read as `X`. */
  read(net: NetId): Logic;
  /**
   * The level a flip-flop samples: the one the net had before any change at this instant, so that a data input that changes
   * at the same instant as the clock is read as it was.
   */
  sample(net: NetId): Logic;
  /** `rise` or `fall` if the net changed 0 to 1 or 1 to 0 in this delta cycle. */
  edge(net: NetId): 'rise' | 'fall' | undefined;
  /** Whether the net changed in this delta cycle. */
  changed(net: NetId): boolean;
  /** The instant of the last change of the net, or minus infinity. */
  lastChange(net: NetId): number;
  /** Schedule `value` on a driver after `delay` picoseconds (inertial). */
  drive(driver: DriverId, value: Logic, delay: number): void;
  violation(v: Omit<Violation, 'time'>): void;
  /** Whether this is the first look, before time begins to run. */
  readonly initial: boolean;
}

export interface Process {
  name: string;
  inputs: readonly NetId[];
  run(ctx: Context): void;
}

interface QueueEntry {
  time: number;
  seq: number;
  /** A driver event (with the token that makes it valid) or a source tick. */
  driver: DriverId;
  token: number;
  tick: (() => void) | undefined;
}

/** A binary heap of events by time, and by order of scheduling for events at the same time. */
class Heap {
  private items: QueueEntry[] = [];
  get size(): number {
    return this.items.length;
  }
  peek(): QueueEntry | undefined {
    return this.items[0];
  }
  private less(a: QueueEntry, b: QueueEntry): boolean {
    return a.time < b.time || (a.time === b.time && a.seq < b.seq);
  }
  push(e: QueueEntry): void {
    const a = this.items;
    a.push(e);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(a[i]!, a[p]!)) break;
      [a[i], a[p]] = [a[p]!, a[i]!];
      i = p;
    }
  }
  pop(): QueueEntry | undefined {
    const a = this.items;
    if (a.length === 0) return undefined;
    const top = a[0]!;
    const last = a.pop()!;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && this.less(a[l]!, a[m]!)) m = l;
        if (r < a.length && this.less(a[r]!, a[m]!)) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m]!, a[i]!];
        i = m;
      }
    }
    return top;
  }
  clear(): void {
    this.items = [];
  }
}

/** The value of a net from what drives it: the drivers that are not `Z` agree, or the net is in conflict. */
export function resolve(values: readonly Logic[], pull: Logic | undefined): Logic {
  let out: Logic = 'Z';
  for (const v of values) {
    if (v === 'Z') continue;
    if (out === 'Z') out = v;
    else if (out !== v) return 'X';
  }
  return out === 'Z' && pull !== undefined ? pull : out;
}

export interface RunResult {
  /** The instant the run reached, in picoseconds. */
  time: number;
  /** How many events were applied. */
  events: number;
  oscillation?: Oscillation;
  /** The run was stopped by the cap on events before it reached the time asked for. */
  truncated: boolean;
}

/** The most events one run applies: a guard, not a limit that a bench of the size of this one comes near. */
export const MAX_EVENTS = 5_000_000;

export class Simulator {
  private nets: NetState[] = [];
  private drivers: DriverState[] = [];
  private processes: Process[] = [];
  private queue = new Heap();
  private seq = 0;
  private token = 0;
  private delta = 0;
  private time = 0;
  private started = false;
  /** In settle mode every delay is nothing and the sources are still. */
  private settling = false;
  readonly violations: Violation[] = [];
  private sources: (() => void)[] = [];

  get now(): number {
    return this.time;
  }

  addNet(name: string, pull?: Logic): NetId {
    this.nets.push({
      name,
      value: 'Z',
      pull,
      drivers: [],
      previous: 'Z',
      changedDelta: -1,
      changedAt: -Infinity,
      before: 'Z',
      readers: [],
      trace: undefined,
    });
    const id = this.nets.length - 1;
    this.nets[id]!.value = resolve([], pull);
    this.nets[id]!.previous = this.nets[id]!.value;
    this.nets[id]!.before = this.nets[id]!.value;
    return id;
  }

  setPull(net: NetId, pull: Logic | undefined): void {
    const n = this.nets[net]!;
    n.pull = pull;
    n.value = resolve(
      n.drivers.map((d) => this.drivers[d]!.value),
      pull,
    );
    n.previous = n.value;
    n.before = n.value;
  }

  nameOf(net: NetId): string {
    return this.nets[net]!.name;
  }

  netCount(): number {
    return this.nets.length;
  }

  processCount(): number {
    return this.processes.length;
  }

  /** A driver on a net, which starts by driving nothing. */
  addDriver(net: NetId, initial: Logic = 'Z'): DriverId {
    this.drivers.push({ net, value: initial, pending: undefined });
    const id = this.drivers.length - 1;
    const n = this.nets[net]!;
    n.drivers.push(id);
    n.value = resolve(
      n.drivers.map((d) => this.drivers[d]!.value),
      n.pull,
    );
    n.previous = n.value;
    n.before = n.value;
    return id;
  }

  /** Set a driver's level before time begins, without an event: a source's level at time zero. */
  setInitial(driver: DriverId, value: Logic): void {
    const d = this.drivers[driver]!;
    d.value = value;
    d.pending = undefined;
    const n = this.nets[d.net]!;
    n.value = resolve(
      n.drivers.map((x) => this.drivers[x]!.value),
      n.pull,
    );
    n.previous = n.value;
    n.before = n.value;
  }

  addProcess(process: Process): number {
    this.processes.push(process);
    const id = this.processes.length - 1;
    for (const net of process.inputs) this.nets[net]!.readers.push(id);
    return id;
  }

  /** Record the changes of a net from now. */
  watch(net: NetId): void {
    const n = this.nets[net]!;
    n.trace ??= [{ t: this.time, v: n.value }];
  }

  traceOf(net: NetId): readonly Change[] {
    return this.nets[net]!.trace ?? [];
  }

  value(net: NetId): Logic {
    return this.nets[net]!.value;
  }

  driverValue(driver: DriverId): Logic {
    return this.drivers[driver]!.value;
  }

  /**
   * A source that sets a driver at fixed instants: a clock, or a pattern. `next` is given the instant of the change that has
   * just been made (or minus one at the start) and answers with the next change, or undefined for no more.
   */
  addSource(
    driver: DriverId,
    first: { time: number; value: Logic } | undefined,
    next: (time: number, value: Logic) => { time: number; value: Logic } | undefined,
  ): void {
    const begin = (): void => {
      let step = first;
      const arm = (): void => {
        if (step === undefined) return;
        const current = step;
        this.queue.push({
          time: Math.max(current.time, this.time),
          seq: this.seq++,
          driver,
          token: -1,
          tick: () => {
            this.force(driver, current.value);
            step = next(current.time, current.value);
            arm();
          },
        });
      };
      arm();
    };
    this.sources.push(begin);
    if (this.started && !this.settling) begin();
  }

  /** Set a driver at once, for the sources: a change of the driver at the present instant. */
  private force(driver: DriverId, value: Logic): void {
    const d = this.drivers[driver]!;
    d.pending = undefined;
    d.value = value;
  }

  /** Put the circuit at rest with every delay nothing, and the sources still: the state before time begins. */
  settle(): RunResult {
    this.settling = true;
    // Every process looks once, so that an output that follows from the inputs as they are is driven.
    this.initialLook();
    const result = this.drain(0, true);
    return result;
  }

  /** Begin time at zero from the settled state: the sources run, and the traces begin from the levels now. */
  start(): void {
    this.settling = false;
    this.started = true;
    this.time = 0;
    this.queue.clear();
    for (const n of this.nets) {
      n.changedAt = -Infinity;
      n.changedDelta = -1;
      n.previous = n.value;
      n.before = n.value;
      if (n.trace !== undefined) n.trace = [{ t: 0, v: n.value }];
    }
    for (const d of this.drivers) d.pending = undefined;
    for (const begin of this.sources) begin();
  }

  private initialLook(): void {
    const ctx = this.context(true);
    for (const p of this.processes) p.run(ctx);
  }

  private context(initial: boolean): Mutable<Context> {
    return {
      // The instant is set at each instant of the run: the processes read it as it goes.
      time: this.time,
      initial,
      read: (net) => {
        const v = this.nets[net]!.value;
        return v === 'Z' ? 'X' : v;
      },
      sample: (net) => {
        const n = this.nets[net]!;
        const v = n.changedAt === this.time ? n.before : n.value;
        return v === 'Z' ? 'X' : v;
      },
      edge: (net) => {
        const n = this.nets[net]!;
        if (n.changedDelta !== this.delta) return undefined;
        if (n.previous === 0 && n.value === 1) return 'rise';
        if (n.previous === 1 && n.value === 0) return 'fall';
        return undefined;
      },
      changed: (net) => this.nets[net]!.changedDelta === this.delta,
      lastChange: (net) => this.nets[net]!.changedAt,
      drive: (driver, value, delay) => this.schedule(driver, value, this.settling ? 0 : delay),
      violation: (v) => {
        if (!initial) this.violations.push({ ...v, time: this.time });
      },
    };
  }

  /** Inertial scheduling: the latest answer of a process stands, and a change that is undone before it arrives never happens. */
  private schedule(driver: DriverId, value: Logic, delay: number): void {
    const d = this.drivers[driver]!;
    const projected = d.pending !== undefined ? d.pending.value : d.value;
    if (value === projected) return;
    if (d.pending !== undefined && value === d.value) {
      d.pending = undefined;
      return;
    }
    const token = ++this.token;
    d.pending = { token, time: this.time + delay, value };
    this.queue.push({ time: this.time + delay, seq: this.seq++, driver, token, tick: undefined });
  }

  /** Run until `until` picoseconds, or until nothing is left to happen. */
  run(until: number): RunResult {
    if (!this.started) {
      this.settle();
      this.start();
    }
    return this.drain(until, false);
  }

  private drain(until: number, settleOnly: boolean): RunResult {
    let events = 0;
    let oscillation: Oscillation | undefined;
    const limit = 2 * this.processes.length + 100;
    const ctx = this.context(settleOnly);
    while (this.queue.size > 0) {
      const head = this.queue.peek()!;
      if (!settleOnly && head.time > until) break;
      const time = head.time;
      this.time = time;
      ctx.time = time;
      let deltas = 0;
      while (this.queue.size > 0 && this.queue.peek()!.time === time) {
        deltas += 1;
        if (deltas > limit) {
          oscillation = this.giveUp(time);
          break;
        }
        const batch: QueueEntry[] = [];
        while (this.queue.size > 0 && this.queue.peek()!.time === time)
          batch.push(this.queue.pop()!);
        this.delta += 1;
        const touched = new Set<NetId>();
        for (const e of batch) {
          if (e.tick !== undefined) {
            e.tick();
            events += 1;
            // A source drives through its driver, which is the one whose value it just set.
            touched.add(this.drivers[e.driver]!.net);
            continue;
          }
          const d = this.drivers[e.driver]!;
          if (d.pending === undefined || d.pending.token !== e.token) continue;
          d.value = d.pending.value;
          d.pending = undefined;
          touched.add(d.net);
          events += 1;
        }
        const woken = new Set<number>();
        for (const id of touched) {
          const n = this.nets[id]!;
          const value = resolve(
            n.drivers.map((x) => this.drivers[x]!.value),
            n.pull,
          );
          if (value === n.value) continue;
          if (n.changedAt !== time) n.before = n.value;
          n.previous = n.value;
          n.value = value;
          n.changedDelta = this.delta;
          n.changedAt = time;
          if (n.trace !== undefined) {
            const last = n.trace[n.trace.length - 1];
            if (last !== undefined && last.t === time) last.v = value;
            else n.trace.push({ t: time, v: value });
          }
          for (const r of n.readers) woken.add(r);
        }
        for (const id of [...woken].sort((a, b) => a - b)) this.processes[id]!.run(ctx);
        if (events > MAX_EVENTS) {
          this.time = until;
          return { time: time, events, truncated: true, ...(oscillation && { oscillation }) };
        }
      }
      if (oscillation !== undefined && settleOnly) break;
    }
    if (!settleOnly) this.time = until;
    return { time: this.time, events, truncated: false, ...(oscillation && { oscillation }) };
  }

  /** An instant that will not finish: what still changes is made unknown and the events at it are dropped. */
  private giveUp(time: number): Oscillation {
    const nets = new Set<string>();
    const pending: QueueEntry[] = [];
    while (this.queue.size > 0 && this.queue.peek()!.time === time) pending.push(this.queue.pop()!);
    for (const e of pending) {
      if (e.tick !== undefined) {
        e.tick();
        continue;
      }
      const d = this.drivers[e.driver]!;
      if (d.pending === undefined || d.pending.token !== e.token) continue;
      d.pending = undefined;
      d.value = 'X';
      const n = this.nets[d.net]!;
      nets.add(n.name);
      const value = resolve(
        n.drivers.map((x) => this.drivers[x]!.value),
        n.pull,
      );
      if (value !== n.value) {
        n.previous = n.value;
        n.value = value;
        n.changedAt = time;
        n.changedDelta = this.delta;
        n.trace?.push({ t: time, v: value });
      }
    }
    return { time, nets: [...nets].sort() };
  }
}

/** The level that a net has at an instant, from its trace. */
export function levelAt(trace: readonly Change[], t: number): Logic {
  let level: Logic = 'X';
  for (const c of trace) {
    if (c.t > t) break;
    level = c.v;
  }
  return level;
}

/**
 * A square clock as a source. It is low from time zero until the first rising edge at `phasePs` (by default the low part of the
 * period, so the first thing that happens is a rise), then high for `duty` of each period.
 */
export function clockSource(
  sim: Simulator,
  driver: DriverId,
  options: { periodPs: number; duty?: number; phasePs?: number },
): void {
  const duty = Math.min(0.95, Math.max(0.05, options.duty ?? 0.5));
  const period = options.periodPs;
  const high = Math.max(1, Math.round(period * duty));
  const phase = options.phasePs ?? period - high;
  sim.setInitial(driver, 0);
  const at = (n: number): { time: number; value: Logic } =>
    n % 2 === 0
      ? { time: phase + (n / 2) * period, value: 1 }
      : { time: phase + ((n - 1) / 2) * period + high, value: 0 };
  let n = 0;
  sim.addSource(driver, at(0), () => {
    n += 1;
    return at(n);
  });
}

/** A source that follows a list of changes: a pattern, or a pulse. The level before the first change is `initial`. */
export function patternSource(
  sim: Simulator,
  driver: DriverId,
  initial: Logic,
  changes: readonly Change[],
): void {
  sim.setInitial(driver, initial);
  let k = 0;
  sim.addSource(
    driver,
    changes[0] === undefined ? undefined : { time: changes[0].t, value: changes[0].v },
    () => {
      k += 1;
      const c = changes[k];
      return c === undefined ? undefined : { time: c.t, value: c.v };
    },
  );
}

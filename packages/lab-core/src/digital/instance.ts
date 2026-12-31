import { NS, Simulator, clockSource, patternSource } from './kernel.ts';
import type { Change, Context, DriverId, Logic, NetId } from './kernel.ts';
import { GATE_DELAY, gateOf, packFields, unpackFields, violated } from './cells.ts';
import type { CellSpec, Cause, GateKind } from './cells.ts';
import type { Level } from './levels.ts';

/**
 * A cell or a gate in a simulator (docs/DIGITAL_LAB.md section 3): the process that reads the nets of its pins, the drivers of
 * its outputs, the memory, and the checks of set-up and hold time and of the narrowest pulse. The cell says what it does and
 * how long each thing takes; this is where it is run with the delays.
 */

export type Mode = 'ok' | 'off' | 'range';

export interface InstanceOptions {
  /** The memory as the fields of the cell, as saved. The default is a part that has just been powered: all zero. */
  fields?: readonly number[];
  /** Every delay and time of set-up and hold is multiplied by this: 0 is an ideal part, 1 the data sheet. */
  scale?: number;
  /** Without a supply the outputs drive nothing; out of its range, an unknown. */
  mode?: Mode;
}

export interface CellInstance {
  name: string;
  spec: CellSpec;
  /** The net of each pin that the cell has. */
  pins: Readonly<Record<string, NetId>>;
  /** What it remembers now. */
  fields: number[];
  /** What it remembers, as the one number that is saved with the part. */
  state(): number;
  drivers: Readonly<Record<string, DriverId>>;
}

const ps = (nanoseconds: number, scale: number): number => Math.round(nanoseconds * scale * NS);

export function addCell(
  sim: Simulator,
  spec: CellSpec,
  name: string,
  pins: Readonly<Record<string, NetId>>,
  options: InstanceOptions = {},
): CellInstance {
  const scale = options.scale ?? 1;
  const mode = options.mode ?? 'ok';
  const fields = [...(options.fields ?? spec.radix.map(() => 0))];
  while (fields.length < spec.radix.length) fields.push(0);
  const net = (pin: string): NetId | undefined => pins[pin];
  const drivers: Record<string, DriverId> = {};
  for (const pin of spec.outputs) {
    const n = net(pin);
    if (n !== undefined) drivers[pin] = sim.addDriver(n, mode === 'off' ? 'Z' : 'X');
  }
  const inputNets = spec.inputs.map(net).filter((n): n is NetId => n !== undefined);
  const lastEdge: number[] = spec.clocks.map(() => -Infinity);
  const lastRise: number[] = spec.clocks.map(() => -Infinity);
  const lastFall: number[] = spec.clocks.map(() => -Infinity);
  const asyncSet = new Set(spec.async);

  const instance: CellInstance = {
    name,
    spec,
    pins,
    fields,
    state: () => packFields(fields, spec.radix),
    drivers,
  };

  const apply = (ctx: Context): void => {
    const live = (pin: string): Level => {
      const n = net(pin);
      return n === undefined ? 1 : (ctx.read(n) as Level);
    };
    const sampled = (pin: string): Level => {
      const n = net(pin);
      return n === undefined ? 1 : (ctx.sample(n) as Level);
    };
    if (mode === 'off') {
      for (const driver of Object.values(drivers)) ctx.drive(driver, 'Z', 0);
      return;
    }
    if (mode === 'range') {
      for (const driver of Object.values(drivers)) ctx.drive(driver, 'X', 0);
      return;
    }
    let cause = 'input' as Cause;
    if (!ctx.initial) {
      // The checks of the data pins against the clocks: a change soon after an active edge is a hold violation.
      spec.checks?.forEach((check) => {
        for (const pin of check.pins) {
          const n = net(pin);
          if (n === undefined || !ctx.changed(n)) continue;
          const since = ctx.time - lastEdge[check.clock]!;
          const hold = ps(check.hold, scale);
          if (since >= 0 && since < hold && lastEdge[check.clock]! > -Infinity) {
            ctx.violation({
              kind: 'hold',
              process: name,
              pin,
              gap: since,
              limit: hold,
              label: spec.labels[pin] ?? pin,
              detail: `${spec.labels[pin] ?? pin} changed ${(since / NS).toFixed(1)} ns after the clock edge; hold time is ${check.hold} ns`,
            });
            instance.fields.splice(0, fields.length, ...violated(spec, fields));
          }
        }
      });
      spec.clocks.forEach((clock, n) => {
        const cn = net(clock.pin);
        if (cn === undefined) return;
        const e = ctx.edge(cn);
        if (e === undefined) return;
        if (e === 'rise') lastRise[n] = ctx.time;
        else lastFall[n] = ctx.time;
        // The narrowest pulse: the width of the pulse that this edge has just ended.
        const ended = e === 'rise' ? ctx.time - lastFall[n]! : ctx.time - lastRise[n]!;
        const minimum =
          spec.minPulse === undefined
            ? 0
            : ps(e === 'rise' ? spec.minPulse.low : spec.minPulse.high, scale);
        if (Number.isFinite(ended) && ended < minimum && scale > 0) {
          ctx.violation({
            kind: 'pulse',
            process: name,
            pin: clock.pin,
            gap: ended,
            limit: minimum,
            label: spec.labels[clock.pin] ?? clock.pin,
            detail: `${spec.labels[clock.pin] ?? clock.pin} was ${e === 'rise' ? 'low' : 'high'} for ${(ended / NS).toFixed(1)} ns; the least is ${(minimum / NS).toFixed(0)} ns`,
          });
        }
        if (e !== clock.edge) return;
        cause = 'clock';
        lastEdge[n] = ctx.time;
        // The set-up time: the data pins have to have been steady for it before the edge.
        let bad = false;
        for (const check of spec.checks ?? []) {
          if (check.clock !== n) continue;
          for (const pin of check.pins) {
            const dn = net(pin);
            if (dn === undefined) continue;
            const gap = ctx.time - ctx.lastChange(dn);
            const setup = ps(check.setup, scale);
            // A change at this very instant is the data the edge sees as it was only if it is a change of the same edge's own
            // doing; a change before the edge by less than the set-up time is the violation.
            if (gap < setup && ctx.lastChange(dn) > -Infinity && ctx.lastChange(dn) >= 0) {
              ctx.violation({
                kind: 'setup',
                process: name,
                pin,
                gap,
                limit: setup,
                label: spec.labels[pin] ?? pin,
                detail: `${spec.labels[pin] ?? pin} changed ${(gap / NS).toFixed(1)} ns before the clock edge; set-up time is ${check.setup} ns`,
              });
              bad = true;
            }
          }
        }
        const next = bad
          ? violated(spec, fields)
          : (spec.edge?.(fields, sampled, n) ?? [...fields]);
        fields.splice(0, fields.length, ...next);
      });
      if (cause !== 'clock') {
        for (const pin of asyncSet) {
          const an = net(pin);
          if (an !== undefined && ctx.changed(an)) cause = 'async';
        }
      }
    }
    const settled = spec.settle(fields, live);
    fields.splice(0, fields.length, ...settled.fields);
    for (const [pin, driver] of Object.entries(drivers)) {
      const v = settled.out[pin] ?? 'X';
      const d = spec.delay(pin, cause);
      ctx.drive(driver, v, ps(v === 1 ? d.lh : d.hl, scale));
    }
  };

  sim.addProcess({
    name,
    inputs: inputNets,
    run: apply,
  });
  void unpackFields;
  return instance;
}

/** A gate on nets, with the delays of the data sheet for its kind (scaled). */
export function addGate(
  sim: Simulator,
  op: GateKind,
  inputs: readonly NetId[],
  output: NetId,
  options: { name?: string; scale?: number; delay?: { lh: number; hl: number } } = {},
): DriverId {
  const scale = options.scale ?? 1;
  const delay = options.delay ?? GATE_DELAY[op];
  const driver = sim.addDriver(output, 'X');
  sim.addProcess({
    name: options.name ?? `${op}`,
    inputs,
    run: (ctx) => {
      const v = gateOf(
        op,
        inputs.map((n) => ctx.read(n) as Level),
      ) as Logic;
      ctx.drive(driver, v, ps(v === 1 ? delay.lh : delay.hl, scale));
    },
  });
  return driver;
}

/** A level held by a driver for the whole run: a switch, a supply, a tied input. */
export function addConstant(sim: Simulator, net: NetId, level: Logic): DriverId {
  const driver = sim.addDriver(net, level);
  sim.setInitial(driver, level);
  return driver;
}

export { clockSource, patternSource };
export type { Change };

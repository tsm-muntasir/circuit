import { addCell } from './instance.ts';
import type { CellInstance, InstanceOptions } from './instance.ts';
import { NS, Simulator, clockSource, ns, patternSource } from './kernel.ts';
import type { Change, Logic, NetId } from './kernel.ts';
import type { CellSpec } from './cells.ts';

/**
 * A cell on a simulator with its pins driven by constants, patterns or a clock, and its outputs watched: the rig that the tests
 * of the cells and of the timing use. Pins that are not given are tied high, as a 74LS input left open reads.
 */

export type Stimulus =
  | Logic
  | { clock: { periodNs: number; duty?: number; phaseNs?: number } }
  | { pattern: readonly [number, Logic][]; initial?: Logic };

export interface Rig {
  sim: Simulator;
  cell: CellInstance;
  net: Record<string, NetId>;
  /** The levels of the outputs at a time in nanoseconds, by pin. */
  at(pin: string, tNs: number): Logic;
  /** The changes of an output pin, as [time in ns, level]. */
  changes(pin: string): [number, Logic][];
}

export function rig(
  spec: CellSpec,
  stimuli: Readonly<Record<string, Stimulus>>,
  options: InstanceOptions = {},
): Rig {
  const sim = new Simulator();
  const net: Record<string, NetId> = {};
  for (const pin of [...spec.inputs, ...spec.outputs]) net[pin] = sim.addNet(pin, 1);
  for (const pin of spec.inputs) {
    const stimulus = stimuli[pin] ?? 1;
    const driver = sim.addDriver(net[pin]!, 'Z');
    if (typeof stimulus === 'object' && 'clock' in stimulus) {
      clockSource(sim, driver, {
        periodPs: ns(stimulus.clock.periodNs),
        ...(stimulus.clock.duty !== undefined && { duty: stimulus.clock.duty }),
        ...(stimulus.clock.phaseNs !== undefined && { phasePs: ns(stimulus.clock.phaseNs) }),
      });
    } else if (typeof stimulus === 'object' && 'pattern' in stimulus) {
      const changes: Change[] = stimulus.pattern.map(([t, v]) => ({ t: ns(t), v }));
      patternSource(sim, driver, stimulus.initial ?? 1, changes);
    } else sim.setInitial(driver, stimulus);
  }
  const cell = addCell(sim, spec, spec.name, net, options);
  for (const pin of [...spec.outputs, ...spec.inputs]) sim.watch(net[pin]!);
  return {
    sim,
    cell,
    net,
    at: (pin, t) => {
      let level: Logic = 'X';
      for (const c of sim.traceOf(net[pin]!)) {
        if (c.t > ns(t)) break;
        level = c.v;
      }
      return level;
    },
    changes: (pin) => sim.traceOf(net[pin]!).map((c) => [c.t / NS, c.v]),
  };
}

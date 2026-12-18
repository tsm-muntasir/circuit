import {
  connected,
  dmmPanel,
  jackVertex,
  parseSeatLabel,
  psuPanel,
  resolveNets,
  simulate,
} from '@eee/lab-core';
import type { BenchDocument, BenchSolution, NetResolution } from '@eee/lab-core';
import type { Check } from './types.ts';

/**
 * What is true of a student's bench, asked of the bench and nothing else. The nets are read from what is seated
 * (docs/virtual-lab/04): the same function that the Connections tab uses. A name that stands for nothing on the bench
 * yet is not joined to anything.
 */
export interface Context {
  doc: BenchDocument;
  res: NetResolution;
  /** The bench settled. Worked out when first asked for. */
  solution: () => BenchSolution;
}

export function contextOf(doc: BenchDocument, known?: BenchSolution): Context {
  const res = resolveNets(doc);
  let solved = known;
  return {
    doc,
    res,
    solution: () => (solved ??= simulate(doc, res)),
  };
}

export function joined(ctx: Context, a: string, b: string): boolean {
  const x = parseSeatLabel(ctx.doc, a);
  const y = parseSeatLabel(ctx.doc, b);
  return x !== undefined && y !== undefined && connected(ctx.doc, ctx.res, x, y);
}

export function pluggedJack(ctx: Context, instrumentRef: string, jack: string): boolean {
  const instrument = ctx.doc.instruments.find((i) => i.ref === instrumentRef);
  return instrument !== undefined && ctx.res.netOf.has(jackVertex(instrument.id, jack));
}

export function check(ctx: Context, c: Check): boolean {
  const { doc } = ctx;
  switch (c.kind) {
    case 'partPlaced': {
      const part = doc.parts.find((p) => p.ref === c.ref);
      return part !== undefined && (c.on !== 'board' || part.seating !== undefined);
    }
    case 'partValue': {
      const held = doc.parts.find((p) => p.ref === c.ref)?.params[c.key];
      // A setting that is on or off is 1 or 0, so that a switch that is closed is asked for as `within: [1, 1]`.
      const value = typeof held === 'boolean' ? Number(held) : held;
      return typeof value === 'number' && value >= c.within[0] && value <= c.within[1];
    }
    case 'instrumentPlaced':
      return doc.instruments.some((i) => i.ref === c.ref);
    case 'joined':
      return joined(ctx, c.a, c.b);
    case 'notJoined': {
      // Both ends have to exist for them to be kept apart: nothing built yet is not an answer.
      const x = parseSeatLabel(doc, c.a);
      const y = parseSeatLabel(doc, c.b);
      return x !== undefined && y !== undefined && !connected(doc, ctx.res, x, y);
    }
    case 'meterMode': {
      const meter = doc.instruments.find((i) => i.ref === c.instrument);
      return meter !== undefined && dmmPanel(meter).mode === c.mode;
    }
    case 'meterJack':
      return pluggedJack(ctx, c.instrument, c.jack);
    case 'setting': {
      const value = doc.instruments.find((i) => i.ref === c.instrument)?.panel[c.key];
      return typeof value === 'number' && value >= c.within[0] && value <= c.within[1];
    }
    case 'outputEnabled': {
      const supply = doc.instruments.find((i) => i.ref === c.instrument);
      if (supply === undefined) return false;
      const panel = psuPanel(supply);
      return panel.power && panel.output && !panel.tripped;
    }
    case 'recorded':
      return doc.experiment?.records.some((r) => r.task === c.task) === true;
    case 'all':
      return c.checks.every((x) => check(ctx, x));
  }
}

import { jackVertex, resolveNets, terminalVertex } from './connectivity.ts';
import { applyEdit } from './document.ts';
import type { BenchDocument, Seat, WireColour } from './document.ts';

/**
 * Checks made when a wire is about to be put on the bench, before it is, so a slip of the mouse does not short a
 * supply. They read the same net graph as the simulation, applied to the document with the wire added, so what is
 * warned about is what would be connected.
 */

export interface SupplyShort {
  /** The reference of the source whose two terminals the wire would join. */
  ref: string;
  /** The two terminals, positive first. */
  terminals: [string, string];
}

interface Source {
  ref: string;
  pos: string;
  neg: string;
  /** The graph vertices of the positive and negative terminals. */
  pv: string;
  nv: string;
}

/** The sources a bench has, and their positive and negative terminals. */
function sources(doc: BenchDocument): Source[] {
  const out: Source[] = [];
  for (const instrument of doc.instruments) {
    if (instrument.type !== 'psu') continue;
    out.push({
      ref: instrument.ref,
      pos: 'POS',
      neg: 'NEG',
      pv: jackVertex(instrument.id, 'POS'),
      nv: jackVertex(instrument.id, 'NEG'),
    });
  }
  for (const part of doc.parts) {
    if (part.type !== 'battery-9v') continue;
    out.push({
      ref: part.ref,
      pos: '+',
      neg: '-',
      pv: terminalVertex(part.id, '+'),
      nv: terminalVertex(part.id, '-'),
    });
  }
  return out;
}

/**
 * Whether a wire from `a` to `b` would join the positive and negative terminals of one source that are not joined
 * now: a wire straight across a supply. A circuit that already has the two joined is not reported again, and a wire
 * that goes through a part (a resistor, a lamp) joins nothing, because the part is not a connection.
 */
export function wouldShortSupply(
  doc: BenchDocument,
  a: Seat,
  b: Seat,
  colour: WireColour = 'red',
): SupplyShort | undefined {
  const list = sources(doc);
  if (list.length === 0) return undefined;
  const added = applyEdit(doc, { type: 'addWire', a, b, colour });
  if (added.error !== undefined) return undefined;
  const before = resolveNets(doc).netOf;
  const after = resolveNets(added.doc).netOf;
  for (const source of list) {
    const pb = before.get(source.pv);
    const nb = before.get(source.nv);
    const pa = after.get(source.pv);
    const na = after.get(source.nv);
    if (pa === undefined || na === undefined || pa !== na) continue;
    if (pb !== undefined && pb === nb) continue;
    return { ref: source.ref, terminals: [source.pos, source.neg] };
  }
  return undefined;
}

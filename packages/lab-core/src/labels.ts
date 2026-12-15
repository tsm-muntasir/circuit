import { findBreadboardModel, holeLabel, parseHoleLabel } from './breadboard.ts';
import { objectDef } from './catalogue.ts';
import type { BenchDocument, Seat } from './document.ts';

/**
 * How a place on the bench is written and read by a person. A hole is named as on the board (`e12`, `T+5`). When the
 * bench has more than one board the name starts with the board, `b2:e12`. Without a board, `e12` means the first one.
 */

/** The name of a seat: a hole by its printed name, anything else by what it is. A loose end is `·`. */
export function seatLabel(doc: BenchDocument, seat: Seat): string {
  switch (seat.kind) {
    case 'hole': {
      const board = doc.boards.find((b) => b.id === seat.boardId);
      const model = board === undefined ? undefined : findBreadboardModel(board.model);
      const label = model === undefined ? seat.hole : holeLabel(model, seat.hole);
      return doc.boards.length > 1 ? `${seat.boardId}:${label}` : label;
    }
    case 'free':
      return '·';
    case 'terminal': {
      const part = doc.parts.find((p) => p.id === seat.partId);
      return `${part?.ref ?? seat.partId}.${seat.terminal}`;
    }
    case 'jack': {
      const inst = doc.instruments.find((i) => i.id === seat.instrumentId);
      return `${inst?.ref ?? seat.instrumentId}.${seat.jack === 'VOHM' ? 'VΩ' : seat.jack}`;
    }
  }
}

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** What is written on the socket of a multimeter is `VΩ`, and its name in the file is `VOHM`. Both are understood. */
const JACK_ALIAS: Record<string, string> = { vΩ: 'VOHM', vω: 'VOHM' };

/**
 * What a typed name stands for: a hole as printed on the board (`e12`, `T+5`, `b2:e12`), a jack as the reference of
 * the instrument and the name of the socket (`PSU1.POS`, `DMM1.COM`), or a lead of a part (`R1.A`). Undefined when it
 * names none of them on this bench.
 */
export function parseSeatLabel(doc: BenchDocument, text: string): Seat | undefined {
  const trimmed = text.trim();
  const dot = trimmed.lastIndexOf('.');
  if (dot > 0) {
    const ref = trimmed.slice(0, dot).trim();
    const raw = trimmed.slice(dot + 1).trim();
    const name = JACK_ALIAS[raw.toLowerCase()] ?? raw;
    const instrument = doc.instruments.find((i) => same(i.ref, ref));
    const jack = objectDef(instrument?.type ?? '')?.terminals.find((t) => same(t.name, name));
    if (instrument !== undefined && jack !== undefined)
      return { kind: 'jack', instrumentId: instrument.id, jack: jack.name };
    const part = doc.parts.find((p) => same(p.ref, ref));
    const lead = objectDef(part?.type ?? '')?.terminals.find((t) => same(t.name, name));
    if (part !== undefined && lead !== undefined)
      return { kind: 'terminal', partId: part.id, terminal: lead.name };
    return undefined;
  }
  const colon = trimmed.indexOf(':');
  const board =
    colon === -1
      ? doc.boards[0]
      : doc.boards.find((b) => b.id.toLowerCase() === trimmed.slice(0, colon).trim().toLowerCase());
  const model = board === undefined ? undefined : findBreadboardModel(board.model);
  if (board === undefined || model === undefined) return undefined;
  const hole = parseHoleLabel(model, colon === -1 ? trimmed : trimmed.slice(colon + 1));
  return hole === undefined ? undefined : { kind: 'hole', boardId: board.id, hole };
}

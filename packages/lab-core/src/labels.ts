import { findBreadboardModel, holeLabel, parseHoleLabel } from './breadboard.ts';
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
      return `${inst?.ref ?? seat.instrumentId}.${seat.jack}`;
    }
  }
}

/** The hole a typed name stands for, or undefined when it names no hole of the bench. */
export function parseSeatLabel(doc: BenchDocument, text: string): Seat | undefined {
  const trimmed = text.trim();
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

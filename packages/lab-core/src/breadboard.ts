import { PITCH } from './geometry.ts';
import type { Point, Size } from './geometry.ts';

/**
 * Solderless breadboard models and the geometry of their holes (docs/virtual-lab/02).
 *
 * A model is data. The positions of the holes are a function of a hole's id, so the nearest hole to a point is found
 * by arithmetic and a lookup in a few candidates, not by testing eight hundred shapes. Which holes are joined is a
 * separate question, answered from the same model in the connectivity module (Phase 3).
 */

export interface RailModel {
  /** `rp-top`, `rn-top`, `rp-bot`, `rn-bot`. */
  id: string;
  /** The marking printed beside the rail. It says nothing about voltage. */
  polarity: 'positive' | 'negative';
  side: 'top' | 'bottom';
  /** 0 is the rail farthest from the terminal strips, 1 the nearer one. */
  lane: 0 | 1;
  holes: number;
  /** Inclusive ranges of hole numbers (from 1). One range is a continuous rail, two make a split rail. */
  segments: readonly (readonly [number, number])[];
}

export interface BreadboardModel {
  id: string;
  label: string;
  /** Numbered columns in the terminal area. */
  columns: number;
  rowsTop: readonly string[];
  rowsBottom: readonly string[];
  rails: readonly RailModel[];
}

const ROWS_TOP = ['a', 'b', 'c', 'd', 'e'] as const;
const ROWS_BOTTOM = ['f', 'g', 'h', 'i', 'j'] as const;

const fourRails = (holes: number, segments: RailModel['segments']): RailModel[] => [
  { id: 'rp-top', polarity: 'positive', side: 'top', lane: 0, holes, segments },
  { id: 'rn-top', polarity: 'negative', side: 'top', lane: 1, holes, segments },
  { id: 'rn-bot', polarity: 'negative', side: 'bottom', lane: 1, holes, segments },
  { id: 'rp-bot', polarity: 'positive', side: 'bottom', lane: 0, holes, segments },
];

export const BREADBOARD_MODELS: readonly BreadboardModel[] = [
  {
    id: 'bb-830',
    label: 'Full size, 830 tie points',
    columns: 63,
    rowsTop: ROWS_TOP,
    rowsBottom: ROWS_BOTTOM,
    rails: fourRails(50, [[1, 50]]),
  },
  {
    id: 'bb-830-split',
    label: 'Full size, 830 tie points, split rails',
    columns: 63,
    rowsTop: ROWS_TOP,
    rowsBottom: ROWS_BOTTOM,
    rails: fourRails(50, [
      [1, 25],
      [26, 50],
    ]),
  },
  {
    id: 'bb-400',
    label: 'Half size, 400 tie points',
    columns: 30,
    rowsTop: ROWS_TOP,
    rowsBottom: ROWS_BOTTOM,
    rails: fourRails(25, [[1, 25]]),
  },
  {
    id: 'bb-170',
    label: 'Mini, 170 tie points',
    columns: 17,
    rowsTop: ROWS_TOP,
    rowsBottom: ROWS_BOTTOM,
    rails: [],
  },
];

export function findBreadboardModel(id: string): BreadboardModel | undefined {
  return BREADBOARD_MODELS.find((m) => m.id === id);
}

/** The number of tie points: every terminal hole and every rail hole. */
export function tiePoints(model: BreadboardModel): number {
  return (
    model.columns * (model.rowsTop.length + model.rowsBottom.length) +
    model.rails.reduce((sum, r) => sum + r.holes, 0)
  );
}

/** A hole's name within its board: `t/12/e` (terminal area, column 12, row e) or `rp-top/23` (rail hole 23). */
export type HoleId = string;

export interface TerminalHole {
  zone: 'terminal';
  column: number;
  row: string;
}
export interface RailHole {
  zone: 'rail';
  rail: string;
  index: number;
}
export type ParsedHole = TerminalHole | RailHole;

export const terminalHoleId = (column: number, row: string): HoleId => `t/${column}/${row}`;
export const railHoleId = (rail: string, index: number): HoleId => `${rail}/${index}`;

export function parseHoleId(model: BreadboardModel, id: HoleId): ParsedHole | undefined {
  const parts = id.split('/');
  if (parts[0] === 't' && parts.length === 3) {
    const column = Number(parts[1]);
    const row = parts[2]!;
    const known = model.rowsTop.includes(row) || model.rowsBottom.includes(row);
    if (Number.isInteger(column) && column >= 1 && column <= model.columns && known)
      return { zone: 'terminal', column, row };
    return undefined;
  }
  if (parts.length === 2) {
    const rail = model.rails.find((r) => r.id === parts[0]);
    const index = Number(parts[1]);
    if (rail !== undefined && Number.isInteger(index) && index >= 1 && index <= rail.holes)
      return { zone: 'rail', rail: rail.id, index };
  }
  return undefined;
}

/**
 * Where things are, in the board's own frame (millimetres, origin at the top-left corner of the outline).
 * Rows are counted in pitches from the first terminal row. The gap between the middle rows is 3 pitches (0.3 inch),
 * which is what lets a DIP package straddle it.
 */
const OUTLINE_MARGIN = 2 * PITCH;
const RAIL_GAP_TO_TERMINALS = 2.5; // pitches from the nearer rail to the nearest terminal row
const CENTRE_GAP = 3; // pitches between row e and row f

interface Layout {
  /** Distance from the outline's left edge to column 1, and from its top to row a. */
  originX: number;
  originY: number;
  size: Size;
  /** y of each terminal row, from the outline's top. */
  rowY: Record<string, number>;
  /** y of each rail, from the outline's top. */
  railY: Record<string, number>;
  /** x of the first hole of the rails (rails are centred on the terminal area). */
  railX: number;
}

const layouts = new Map<string, Layout>();

function railWidthPitches(holes: number): number {
  // Holes are printed in groups of 5 with one pitch between groups.
  return holes - 1 + Math.floor((holes - 1) / 5);
}

function layoutOf(model: BreadboardModel): Layout {
  const cached = layouts.get(model.id);
  if (cached !== undefined) return cached;

  const hasRails = model.rails.length > 0;
  const topRails = model.rails.filter((r) => r.side === 'top').length;
  const bottomRails = model.rails.filter((r) => r.side === 'bottom').length;
  // Row a sits this far below the outline's top.
  const aboveRows = hasRails ? topRails - 1 + RAIL_GAP_TO_TERMINALS : 0;
  const originY = OUTLINE_MARGIN + aboveRows * PITCH;
  const rowY: Record<string, number> = {};
  model.rowsTop.forEach((r, i) => (rowY[r] = originY + i * PITCH));
  const firstBottom = (model.rowsTop.length - 1 + CENTRE_GAP) * PITCH;
  model.rowsBottom.forEach((r, i) => (rowY[r] = originY + firstBottom + i * PITCH));
  const lastRow = originY + firstBottom + (model.rowsBottom.length - 1) * PITCH;

  const railY: Record<string, number> = {};
  for (const rail of model.rails) {
    if (rail.side === 'top') {
      // lane 0 is the outer one.
      railY[rail.id] = originY - (RAIL_GAP_TO_TERMINALS + (topRails - 1 - rail.lane)) * PITCH;
    } else {
      railY[rail.id] = lastRow + (RAIL_GAP_TO_TERMINALS + (bottomRails - 1 - rail.lane)) * PITCH;
    }
  }

  const terminalWidth = (model.columns - 1) * PITCH;
  const widest = model.rails.reduce((m, r) => Math.max(m, r.holes), 0);
  const railX = hasRails
    ? OUTLINE_MARGIN +
      Math.max(0, Math.floor((terminalWidth - railWidthPitches(widest) * PITCH) / (2 * PITCH))) *
        PITCH
    : 0;
  const bottomEdge =
    lastRow + (hasRails ? bottomRails - 1 + RAIL_GAP_TO_TERMINALS : 0) * PITCH + OUTLINE_MARGIN;
  const width =
    OUTLINE_MARGIN * 2 + Math.max(terminalWidth, hasRails ? railWidthPitches(widest) * PITCH : 0);

  const layout: Layout = {
    originX: OUTLINE_MARGIN,
    originY,
    size: { w: width, h: bottomEdge },
    rowY,
    railY,
    railX,
  };
  layouts.set(model.id, layout);
  return layout;
}

/** The outline of the board in its own frame. */
export function boardSize(model: BreadboardModel): Size {
  return layoutOf(model).size;
}

/** x of rail hole `index` (from 1), counted from the rail's first hole. */
function railHoleOffset(index: number): number {
  const i = index - 1;
  return (i + Math.floor(i / 5)) * PITCH;
}

/** The position of a hole in the board's own frame, or undefined when the id names no hole of this model. */
export function holePosition(model: BreadboardModel, id: HoleId): Point | undefined {
  const hole = parseHoleId(model, id);
  if (hole === undefined) return undefined;
  const layout = layoutOf(model);
  if (hole.zone === 'terminal') {
    return { x: layout.originX + (hole.column - 1) * PITCH, y: layout.rowY[hole.row]! };
  }
  return { x: layout.railX + railHoleOffset(hole.index), y: layout.railY[hole.rail]! };
}

/** Every hole of the model, in a stable order: the terminal area column by column, then each rail. */
export function* allHoles(model: BreadboardModel): Generator<HoleId> {
  const rows = [...model.rowsTop, ...model.rowsBottom];
  for (let column = 1; column <= model.columns; column += 1) {
    for (const row of rows) yield terminalHoleId(column, row);
  }
  for (const rail of model.rails) {
    for (let index = 1; index <= rail.holes; index += 1) yield railHoleId(rail.id, index);
  }
}

function nearestIn(values: readonly number[], target: number): number {
  let best = 0;
  for (let i = 1; i < values.length; i += 1) {
    if (Math.abs(values[i]! - target) < Math.abs(values[best]! - target)) best = i;
  }
  return best;
}

/**
 * The hole nearest to a point in the board's frame, if one lies within `maxDistance`. Works from the grid: it
 * rounds to a column and picks from the few rows and rails near the point, so it takes the same time on every
 * model.
 */
export function nearestHole(
  model: BreadboardModel,
  p: Point,
  maxDistance: number = PITCH / 2,
): { hole: HoleId; position: Point; distance: number } | undefined {
  const layout = layoutOf(model);
  const candidates: HoleId[] = [];

  const rows = [...model.rowsTop, ...model.rowsBottom];
  const column = Math.round((p.x - layout.originX) / PITCH) + 1;
  if (column >= 1 && column <= model.columns) {
    const row =
      rows[
        nearestIn(
          rows.map((r) => layout.rowY[r]!),
          p.y,
        )
      ]!;
    candidates.push(terminalHoleId(column, row));
  }

  for (const rail of model.rails) {
    // Invert `railHoleOffset`: six pitches per group of five holes.
    const along = p.x - layout.railX;
    const group = Math.floor(along / (6 * PITCH));
    const inGroup = Math.round((along - group * 6 * PITCH) / PITCH);
    for (const [g, k] of [
      [group, inGroup],
      // A point just before the next group's first hole rounds to the end of this one.
      [group + 1, 0],
    ] as const) {
      if (k < 0 || k > 4 || g < 0) continue;
      const index = g * 5 + k + 1;
      if (index >= 1 && index <= rail.holes) candidates.push(railHoleId(rail.id, index));
    }
  }

  let best: { hole: HoleId; position: Point; distance: number } | undefined;
  for (const hole of candidates) {
    const position = holePosition(model, hole)!;
    const distance = Math.hypot(position.x - p.x, position.y - p.y);
    if (distance <= maxDistance && (best === undefined || distance < best.distance)) {
      best = { hole, position, distance };
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------------------------
// Strips and labels (docs/virtual-lab/02 section 3)

/**
 * The strip a hole belongs to: the conductor all its neighbours in the strip share. Holes a to e of one column are one
 * strip (`L12`), holes f to j of that column another (`R12`), and the gap between them does not conduct. A rail hole
 * belongs to the segment of its rail that contains it (`rp-top#0`): a continuous rail is one segment, a split rail two.
 * Positions are never consulted.
 */
export type StripKey = string;

export function stripOf(model: BreadboardModel, hole: HoleId): StripKey | undefined {
  const parsed = parseHoleId(model, hole);
  if (parsed === undefined) return undefined;
  if (parsed.zone === 'terminal') {
    return `${model.rowsTop.includes(parsed.row) ? 'L' : 'R'}${parsed.column}`;
  }
  const rail = model.rails.find((r) => r.id === parsed.rail)!;
  const segment = rail.segments.findIndex(
    ([from, to]) => parsed.index >= from && parsed.index <= to,
  );
  // A hole outside every segment is not wired to anything: it is a strip of its own.
  return segment === -1 ? `${rail.id}!${parsed.index}` : `${rail.id}#${segment}`;
}

/** Every hole of a strip, in order. */
export function stripHoles(model: BreadboardModel, strip: StripKey): HoleId[] {
  const terminal = /^([LR])(\d+)$/.exec(strip);
  if (terminal !== null) {
    const column = Number(terminal[2]);
    const rows = terminal[1] === 'L' ? model.rowsTop : model.rowsBottom;
    return column >= 1 && column <= model.columns
      ? rows.map((row) => terminalHoleId(column, row))
      : [];
  }
  const rail = /^(.+)#(\d+)$/.exec(strip);
  if (rail !== null) {
    const model1 = model.rails.find((r) => r.id === rail[1]);
    const segment = model1?.segments[Number(rail[2])];
    if (model1 === undefined || segment === undefined) return [];
    const holes: HoleId[] = [];
    for (let index = segment[0]; index <= segment[1]; index += 1)
      holes.push(railHoleId(model1.id, index));
    return holes;
  }
  const lone = /^(.+)!(\d+)$/.exec(strip);
  return lone === null ? [] : [railHoleId(lone[1]!, Number(lone[2]))];
}

/** The box around a strip in the board's frame, for drawing which strip is meant. */
export function stripBox(
  model: BreadboardModel,
  strip: StripKey,
): { x: number; y: number; w: number; h: number } | undefined {
  const holes = stripHoles(model, strip);
  if (holes.length === 0) return undefined;
  const points = holes.map((h) => holePosition(model, h)!);
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const pad = PITCH * 0.45;
  const x = Math.min(...xs) - pad;
  const y = Math.min(...ys) - pad;
  return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y };
}

const RAIL_LABEL: Record<string, string> = {
  'rp-top': 'T+',
  'rn-top': 'T-',
  'rp-bot': 'B+',
  'rn-bot': 'B-',
};

/**
 * The name a person reads and types for a hole: row and column for the strips (`e12`), and the printed mark of the
 * rail with the hole's number for the rails (`T+23` is the 23rd hole of the top positive rail).
 */
export function holeLabel(model: BreadboardModel, hole: HoleId): string {
  const parsed = parseHoleId(model, hole);
  if (parsed === undefined) return hole;
  if (parsed.zone === 'terminal') return `${parsed.row}${parsed.column}`;
  return `${RAIL_LABEL[parsed.rail] ?? parsed.rail}${parsed.index}`;
}

/** The inverse of `holeLabel`. Case does not matter, and spaces are ignored. */
export function parseHoleLabel(model: BreadboardModel, text: string): HoleId | undefined {
  const clean = text.replace(/\s+/g, '').toLowerCase();
  const terminal = /^([a-j])(\d{1,3})$/.exec(clean);
  if (terminal !== null) {
    const id = terminalHoleId(Number(terminal[2]), terminal[1]!);
    return parseHoleId(model, id) === undefined ? undefined : id;
  }
  const rail = /^([tb])([+-])(\d{1,3})$/.exec(clean);
  if (rail !== null) {
    const key = Object.entries(RAIL_LABEL).find(
      ([, label]) => label.toLowerCase() === `${rail[1]}${rail[2]}`,
    )?.[0];
    if (key === undefined) return undefined;
    const id = railHoleId(key, Number(rail[3]));
    return parseHoleId(model, id) === undefined ? undefined : id;
  }
  return undefined;
}

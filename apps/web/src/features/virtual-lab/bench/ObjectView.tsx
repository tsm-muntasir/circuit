import { findBreadboardModel, boardSize, objectDef } from '@eee/lab-core';
import type {
  InstrumentDisplay,
  NetHighlight,
  PlacedBoard,
  PlacedInstrument,
  PlacedPart,
} from '@eee/lab-core';
import { memo } from 'react';
import { BoardArt } from './art/BoardArt';
import { BoardOverlay } from './BoardOverlay';
import { InstrumentArt } from './art/InstrumentArt';
import { PartArt } from './art/PartArt';

/*
 * One object on the bench, drawn where it is, turned as it is. While it is being dragged the offset is passed in, so
 * only the objects that move are drawn again. The bench's objects are decorative to a screen reader (the Objects list
 * is the way to find them), so they are hidden from the accessibility tree.
 */

interface Offset {
  dx: number;
  dy: number;
}

export const BoardView = memo(function BoardView({
  board,
  selected,
  dx,
  dy,
  occupied,
  highlights,
  hover,
}: {
  board: PlacedBoard;
  selected: boolean;
  occupied: readonly string[];
  highlights: readonly NetHighlight[];
  hover?: string | undefined;
} & Offset) {
  const model = findBreadboardModel(board.model);
  if (model === undefined) return null;
  const size = boardSize(model);
  return (
    <g
      transform={`translate(${board.x + dx} ${board.y + dy}) rotate(${board.rotation})`}
      data-object={`board:${board.id}`}
    >
      <g transform={`translate(${-size.w / 2} ${-size.h / 2})`}>
        <BoardArt model={model} />
        <BoardOverlay model={model} occupied={occupied} highlights={highlights} hover={hover} />
      </g>
      {selected && <Outline w={size.w} h={size.h} />}
    </g>
  );
});

export const PartView = memo(function PartView({
  part,
  selected,
  level,
  segments,
  probe,
  dx,
  dy,
}: {
  part: PlacedPart;
  selected: boolean;
  level?: number | undefined;
  /** The current in each segment of a display. */
  segments?: Record<string, number> | undefined;
  /** What a logic probe shows. */
  probe?: string | undefined;
} & Offset) {
  const def = objectDef(part.type);
  if (def === undefined) return null;
  return (
    <g
      transform={`translate(${part.x + dx} ${part.y + dy}) rotate(${part.rotation})`}
      data-object={`part:${part.id}`}
    >
      <PartArt
        type={part.type}
        params={part.params}
        level={level ?? 0}
        {...(segments === undefined ? {} : { segments })}
        {...(probe === undefined ? {} : { probe })}
      />
      {selected && <Outline w={def.size.w} h={def.size.h} />}
    </g>
  );
});

export const InstrumentView = memo(function InstrumentView({
  instrument,
  selected,
  display,
  dx,
  dy,
}: {
  instrument: PlacedInstrument;
  selected: boolean;
  display?: InstrumentDisplay | undefined;
} & Offset) {
  const def = objectDef(instrument.type);
  if (def === undefined) return null;
  return (
    <g
      transform={`translate(${instrument.x + dx} ${instrument.y + dy}) rotate(${instrument.rotation})`}
      data-object={`instrument:${instrument.id}`}
    >
      <InstrumentArt type={instrument.type} display={display} instrument={instrument} />
      {selected && <Outline w={def.size.w} h={def.size.h} />}
    </g>
  );
});

/** The reference written beside a part, upright whatever the part's rotation. */
export const RefLabel = memo(function RefLabel({
  text,
  x,
  y,
  size,
}: {
  text: string;
  x: number;
  y: number;
  size: number;
}) {
  return (
    <text x={x} y={y} fontSize={size} textAnchor="middle" className="vlab-ref">
      {text}
    </text>
  );
});

function Outline({ w, h }: { w: number; h: number }) {
  const pad = 1.2;
  return (
    <rect
      className="vlab-selection"
      x={-w / 2 - pad}
      y={-h / 2 - pad}
      width={w + pad * 2}
      height={h + pad * 2}
      rx={1}
      fill="none"
      vectorEffect="non-scaling-stroke"
    />
  );
}

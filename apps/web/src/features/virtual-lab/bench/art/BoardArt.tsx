import { PITCH, allHoles, boardSize, holePosition } from '@eee/lab-core';
import type { BreadboardModel } from '@eee/lab-core';
import { memo, useMemo } from 'react';

/*
 * The drawing of a breadboard. Everything here is a printed marking, not text for the interface, so this file is
 * not in the i18n ratchet: column numbers, row letters and the "+" and "-" marks read the same in every language.
 *
 * The holes are one path, not eight hundred elements, so the board costs the browser one shape to paint.
 */

const HOLE = 0.9; // the square of a hole, in millimetres
const RAIL_COLOUR = { positive: '#c0392b', negative: '#2f6db5' } as const;

function holePath(model: BreadboardModel): string {
  const parts: string[] = [];
  for (const id of allHoles(model)) {
    const p = holePosition(model, id)!;
    parts.push(
      `M${(p.x - HOLE / 2).toFixed(2)} ${(p.y - HOLE / 2).toFixed(2)}h${HOLE}v${HOLE}h${-HOLE}z`,
    );
  }
  return parts.join('');
}

function BoardArtBase({ model }: { model: BreadboardModel }) {
  const size = boardSize(model);
  const holes = useMemo(() => holePath(model), [model]);
  const rows = [...model.rowsTop, ...model.rowsBottom];

  // Column numbers every fifth column, above row a and below row j.
  const numberedColumns: number[] = [];
  for (let c = 5; c <= model.columns; c += 5) numberedColumns.push(c);
  const first = holePosition(model, `t/1/${model.rowsTop[0]}`)!;
  const last = holePosition(model, `t/1/${model.rowsBottom[model.rowsBottom.length - 1]}`)!;

  return (
    <g>
      <rect
        width={size.w}
        height={size.h}
        rx={1.5}
        fill="#ece7d9"
        stroke="#b8b09a"
        strokeWidth={0.4}
      />
      {/* The centre channel. */}
      {(() => {
        const e = holePosition(model, `t/1/${model.rowsTop[model.rowsTop.length - 1]}`)!;
        const f = holePosition(model, `t/1/${model.rowsBottom[0]}`)!;
        return (
          <rect
            x={1.5}
            y={e.y + (f.y - e.y) / 2 - 1.1}
            width={size.w - 3}
            height={2.2}
            fill="#d8d2bf"
            stroke="#c4bda6"
            strokeWidth={0.2}
          />
        );
      })()}
      {model.rails.map((rail) => {
        const a = holePosition(model, `${rail.id}/1`)!;
        const b = holePosition(model, `${rail.id}/${rail.holes}`)!;
        const y = a.y + (rail.side === 'top' ? -1.9 : 1.9);
        return (
          <line
            key={rail.id}
            x1={a.x - 1}
            x2={b.x + 1}
            y1={y}
            y2={y}
            stroke={RAIL_COLOUR[rail.polarity]}
            strokeWidth={0.45}
          />
        );
      })}
      <path d={holes} fill="#3b3a36" />
      {model.rails.map((rail) => {
        const a = holePosition(model, `${rail.id}/1`)!;
        return (
          <text
            key={rail.id}
            x={a.x - 2.4}
            y={a.y + 0.7}
            fontSize={2}
            textAnchor="middle"
            fill={RAIL_COLOUR[rail.polarity]}
            fontFamily="monospace"
          >
            {rail.polarity === 'positive' ? '+' : '−'}
          </text>
        );
      })}
      {numberedColumns.map((c) => {
        const x = holePosition(model, `t/${c}/a`)!.x;
        return (
          <g key={c} fontSize={1.7} fill="#6b6657" fontFamily="monospace" textAnchor="middle">
            <text x={x} y={first.y - 2}>
              {c}
            </text>
            <text x={x} y={last.y + 3.2}>
              {c}
            </text>
          </g>
        );
      })}
      {rows.map((row) => {
        const p = holePosition(model, `t/1/${row}`)!;
        return (
          <text
            key={row}
            x={p.x - PITCH * 1.1}
            y={p.y + 0.6}
            fontSize={1.7}
            fill="#6b6657"
            fontFamily="monospace"
            textAnchor="middle"
          >
            {row}
          </text>
        );
      })}
    </g>
  );
}

export const BoardArt = memo(BoardArtBase);

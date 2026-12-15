import { holePosition, stripBox } from '@eee/lab-core';
import type { BreadboardModel, NetHighlight } from '@eee/lab-core';
import { memo } from 'react';

/*
 * What is on top of a breadboard's drawing: the strips of the nets that are being shown, and a dot in every hole that
 * has a lead or a wire's pin in it. Drawn in the board's own frame, millimetres from the corner of its outline.
 * Pictures only: the connections are read from the seatings, never from these shapes.
 */
export const BoardOverlay = memo(function BoardOverlay({
  model,
  occupied,
  highlights,
  hover,
}: {
  model: BreadboardModel;
  /** The holes with something in them. */
  occupied: readonly string[];
  highlights: readonly NetHighlight[];
  /** The hole a wire would go into, if one is being drawn. */
  hover?: string | undefined;
}) {
  const hoverAt = hover === undefined ? undefined : holePosition(model, hover);
  return (
    <g pointerEvents="none">
      {highlights.map((h) => {
        const box = stripBox(model, h.strip);
        return box === undefined ? null : (
          <rect
            key={`${h.strip}:${h.group}`}
            className={`vlab-net vlab-net-${h.group % 4}`}
            x={box.x}
            y={box.y}
            width={box.w}
            height={box.h}
            rx={0.8}
          />
        );
      })}
      {occupied.map((hole) => {
        const p = holePosition(model, hole);
        return p === undefined ? null : (
          <circle key={hole} className="vlab-lead-dot" cx={p.x} cy={p.y} r={0.75} />
        );
      })}
      {hoverAt !== undefined && (
        <circle className="vlab-hole-hover" cx={hoverAt.x} cy={hoverAt.y} r={1.6} />
      )}
    </g>
  );
});

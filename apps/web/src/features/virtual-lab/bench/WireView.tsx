import type { Point, Wire, WireColour } from '@eee/lab-core';
import { memo } from 'react';

/*
 * A jumper wire: its coloured insulation, the pins at its ends, and when it is selected, handles to move the ends.
 * The line is the one lab-core measures and hit-tests, so what is drawn is what can be clicked.
 */

export const WIRE_COLOUR_HEX: Record<WireColour, { body: string; edge: string }> = {
  red: { body: '#d63b3b', edge: '#7d1d1d' },
  black: { body: '#2a2a2a', edge: '#000000' },
  yellow: { body: '#e8c21a', edge: '#8a7208' },
  green: { body: '#2f9e5a', edge: '#175230' },
  blue: { body: '#2f6fd1', edge: '#173a73' },
  white: { body: '#f4f4f4', edge: '#8c8c8c' },
};

const d = (points: readonly Point[]): string =>
  points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join('');

export const WireView = memo(function WireView({
  wire,
  points,
  selected,
}: {
  wire: Wire;
  points: readonly Point[];
  selected: boolean;
}) {
  if (points.length < 2) return null;
  const c = WIRE_COLOUR_HEX[wire.colour];
  const first = points[0]!;
  const last = points[points.length - 1]!;
  return (
    <g data-object={`wire:${wire.id}`}>
      <path
        d={d(points)}
        fill="none"
        stroke={c.edge}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={d(points)}
        fill="none"
        stroke={c.body}
        strokeWidth={1.05}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {[
        [first, wire.a.kind],
        [last, wire.b.kind],
      ].map(([p, kind], i) => (
        <circle
          key={i}
          cx={(p as Point).x}
          cy={(p as Point).y}
          r={0.7}
          className={kind === 'free' ? 'vlab-wire-free' : 'vlab-wire-pin'}
        />
      ))}
      {selected && (
        <>
          <path
            d={d(points)}
            fill="none"
            className="vlab-selection"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
          {[first, last].map((p, i) => (
            <circle
              key={i}
              className="vlab-wire-handle"
              cx={p.x}
              cy={p.y}
              r={1.8}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </>
      )}
    </g>
  );
});

/** The wire being drawn: its bends so far, and the end following the pointer. */
export function WirePreview({ points, colour }: { points: readonly Point[]; colour: WireColour }) {
  if (points.length < 2) return null;
  return (
    <path
      d={d(points)}
      fill="none"
      stroke={WIRE_COLOUR_HEX[colour].body}
      strokeWidth={1.05}
      strokeDasharray="2 1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      opacity={0.85}
      pointerEvents="none"
    />
  );
}

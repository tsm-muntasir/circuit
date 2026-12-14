import type { Point } from '@eee/circuit-engine';
import type { LaneState } from '../logic/playback';

/** Strength below which a wire is drawn as at rest. */
const REST = 0.01;

/** Midpoint of the longest segment of a polyline, and the direction of that segment in degrees. */
function arrowSpot(points: readonly Point[]): { x: number; y: number; angle: number } | undefined {
  let best: { x: number; y: number; angle: number; length: number } | undefined;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (best === undefined || length > best.length) {
      best = {
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
        length,
      };
    }
  }
  return best;
}

/**
 * Current flow drawn over the wires. With motion, small marks travel along each wire with the charge that has
 * passed it (see `buildFlowModel`). Without motion (the reduced-motion setting, or animation turned off in the
 * Lab) each wire with current gets a static arrow that points the way the current flows and fades with its size.
 */
export function FlowLayer({ lanes, animate }: { lanes: readonly LaneState[]; animate: boolean }) {
  return (
    <g className="flow" aria-hidden="true">
      {lanes.map((lane) => {
        if (lane.strength < REST) return null;
        const points = lane.points.map((p) => `${p.x},${p.y}`).join(' ');
        if (animate) {
          return (
            <polyline
              key={lane.wireId}
              className="flow__marks"
              points={points}
              strokeDasharray="0.1 14"
              strokeDashoffset={-lane.travel}
              strokeOpacity={0.35 + 0.65 * lane.strength}
            />
          );
        }
        const spot = arrowSpot(lane.points);
        if (spot === undefined) return null;
        const angle = lane.current >= 0 ? spot.angle : spot.angle + 180;
        return (
          <path
            key={lane.wireId}
            className="flow__arrow"
            d="M-6,-5 L5,0 L-6,5 Z"
            transform={`translate(${spot.x} ${spot.y}) rotate(${angle})`}
            opacity={0.35 + 0.65 * lane.strength}
          />
        );
      })}
    </g>
  );
}

import { SCOPE_MODEL, samplesPath, tracePath } from '@eee/lab-core';
import type { ScopeDisplay, ScopePanel } from '@eee/lab-core';
import { useT } from '../../../i18n';
import { formatValue } from '@eee/circuit-engine';

/*
 * The screen of the oscilloscope, in divisions: 10 across and 8 up, as the instrument draws it. The traces are the
 * solved voltages (lab-core `tracePath`), and the numbers beside it are text, so nothing on the screen is only a picture.
 */

export const TRACE_COLOUR = ['#e6d62a', '#35c0e6'] as const;

const GRID_X = Array.from({ length: SCOPE_MODEL.horizontalDivisions + 1 }, (_, i) => i);
const GRID_Y = Array.from({ length: SCOPE_MODEL.verticalDivisions + 1 }, (_, i) => i);

/** The traces, the trigger marks and the cursors, drawn in a box of divisions. The bench instrument uses this too. */
export function ScopeLayers({ display, panel }: { display: ScopeDisplay; panel: ScopePanel }) {
  const half = SCOPE_MODEL.verticalDivisions / 2;
  const trigger = panel.channels[panel.trigSource === 'ch1' ? 0 : 1];
  const levelY = half - (panel.trigLevel / trigger.scale + trigger.position);
  const across = SCOPE_MODEL.horizontalDivisions;
  const ghosts = display.ghosts ?? [];
  return (
    <>
      {ghosts.map((ghost, g) =>
        ([0, 1] as const).map((index) => {
          const samples = ghost.channels[index];
          if (samples === null || !panel.channels[index].on) return null;
          return (
            <path
              key={`ghost${g}-${index}`}
              d={samplesPath(samples, panel.channels[index])}
              fill="none"
              stroke={TRACE_COLOUR[index]}
              strokeWidth={1.2}
              strokeOpacity={0.15 + (0.35 * (g + 1)) / (ghosts.length + 1)}
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              data-ghost=""
            />
          );
        }),
      )}
      {([0, 1] as const).map((index) => {
        const d = tracePath(display, index, panel);
        return d === '' ? null : (
          <path
            key={index}
            d={d}
            fill="none"
            stroke={TRACE_COLOUR[index]}
            strokeWidth={1.4}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
      {([0, 1] as const).map((index) =>
        panel.channels[index].on ? (
          <path
            key={`zero${index}`}
            d={`M0 ${half - panel.channels[index].position - 0.12} L0.2 ${half - panel.channels[index].position} L0 ${half - panel.channels[index].position + 0.12} Z`}
            fill={TRACE_COLOUR[index]}
          />
        ) : null,
      )}
      <path
        d={`M${across} ${levelY - 0.12} L${across - 0.2} ${levelY} L${across} ${levelY + 0.12} Z`}
        fill="#e8edf2"
      />
      {display.triggered && (
        <path
          d={`M${across / 2 + panel.hPosition - 0.12} 0 L${across / 2 + panel.hPosition + 0.12} 0 L${across / 2 + panel.hPosition} 0.2 Z`}
          fill="#e8edf2"
        />
      )}
      {panel.cursors &&
        [panel.cursorA, panel.cursorB].map((x, i) => (
          <line
            key={i}
            x1={x}
            x2={x}
            y1={0}
            y2={SCOPE_MODEL.verticalDivisions}
            stroke="#e8edf2"
            strokeWidth={1}
            strokeDasharray="4 3"
            vectorEffect="non-scaling-stroke"
          />
        ))}
    </>
  );
}

export function ScopeScreen({
  display,
  panel,
}: {
  display: ScopeDisplay | undefined;
  panel: ScopePanel;
}) {
  const t = useT();
  const across = SCOPE_MODEL.horizontalDivisions;
  const up = SCOPE_MODEL.verticalDivisions;
  return (
    <svg
      className="vlab-scope-screen w-100 mb-2"
      viewBox={`0 0 ${across} ${up}`}
      role="img"
      aria-label={t('vlab.scope.screen', { time: formatValue(panel.timeDiv, 's', { digits: 3 }) })}
      data-testid="scope-screen"
    >
      <rect x={0} y={0} width={across} height={up} fill="#0a1510" />
      {GRID_X.map((x) => (
        <line
          key={`x${x}`}
          x1={x}
          x2={x}
          y1={0}
          y2={up}
          stroke={x === across / 2 ? '#2e5a43' : '#1f3a2b'}
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {GRID_Y.map((y) => (
        <line
          key={`y${y}`}
          x1={0}
          x2={across}
          y1={y}
          y2={y}
          stroke={y === up / 2 ? '#2e5a43' : '#1f3a2b'}
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {display !== undefined && <ScopeLayers display={display} panel={panel} />}
    </svg>
  );
}

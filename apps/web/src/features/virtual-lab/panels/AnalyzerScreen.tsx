import { levelPath } from '@eee/lab-core';
import type { AnalyzerDisplay } from '@eee/lab-core';
import { formatValue } from '@eee/circuit-engine';
import { useT } from '../../../i18n';

/*
 * The screen of the logic analyzer: one lane for each input that is connected, drawn from the levels the solve gave
 * (lab-core `levelPath`). The lane is high at the top and low at the bottom, and a level between the thresholds is a
 * dashed line in the middle. The numbers beside it are text, so nothing on the screen is only a picture.
 */

export const LANE = 14;
const LABEL = 44;
const WIDTH = 1000;

/** The lanes of a display in a box of its own, for an svg of any size. `labels` puts the name of the input at the left. */
export function AnalyzerLanes({
  display,
  labels,
  lane = LANE,
}: {
  display: AnalyzerDisplay;
  labels: boolean;
  lane?: number;
}) {
  const left = labels ? LABEL : 0;
  return (
    <>
      {Array.from({ length: 11 }, (_, i) => (
        <line
          key={`g${i}`}
          x1={left + (i * WIDTH) / 10}
          x2={left + (i * WIDTH) / 10}
          y1={0}
          y2={lane * 8}
          stroke={i === 5 ? '#2e5a43' : '#1f3a2b'}
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {display.channels.map((channel) => {
        if (!channel.connected || channel.levels === '') return null;
        const { path, unknown } = levelPath(channel.levels);
        const y = (7 - channel.index) * lane;
        return (
          <g key={channel.index} data-lane={channel.index}>
            {labels && (
              <text
                x={0}
                y={y + lane * 0.7}
                fontSize={lane * 0.7}
                fill="#9fd1b3"
                fontFamily="monospace"
              >
                {channel.index}
              </text>
            )}
            <svg
              x={left}
              y={y + lane * 0.15}
              width={WIDTH}
              height={lane * 0.7}
              viewBox={`0 0 ${channel.levels.length - 1} 1`}
              preserveAspectRatio="none"
            >
              <path
                d={path}
                fill="none"
                stroke="#5fd37c"
                strokeWidth={1.4}
                vectorEffect="non-scaling-stroke"
              />
              {unknown !== '' && (
                <path
                  d={unknown}
                  fill="none"
                  stroke="#d9a441"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                  vectorEffect="non-scaling-stroke"
                />
              )}
            </svg>
          </g>
        );
      })}
    </>
  );
}

export function AnalyzerScreen({ display }: { display: AnalyzerDisplay | undefined }) {
  const t = useT();
  const lane = LANE;
  return (
    <svg
      className="vlab-scope-screen w-100 mb-2"
      viewBox={`0 0 ${LABEL + WIDTH} ${lane * 8}`}
      role="img"
      aria-label={t('vlab.la.screen', {
        time: formatValue(display?.screen.timeDiv ?? 1e-3, 's', { digits: 3 }),
      })}
      data-testid="analyzer-screen"
    >
      <rect x={0} y={0} width={LABEL + WIDTH} height={lane * 8} fill="#0a1510" />
      {display !== undefined && display.mode === 'timing' && (
        <AnalyzerLanes display={display} labels lane={lane} />
      )}
    </svg>
  );
}

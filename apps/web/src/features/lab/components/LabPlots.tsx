import { useMemo } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useT } from '../../../i18n';
import type { MessageKey } from '../../../i18n';
import { compactNumber, timeTick } from '../../analysis/components/plotFormat';
import { decimateSeries } from '../../../utils/decimate';
import type { Signal, SignalUnit } from '../logic/playback';

const COLOURS = ['#2b6cb0', '#c05621', '#2f855a', '#6b46c1', '#b83280', '#2c7a7b', '#975a16'];
const TITLES: Record<SignalUnit, MessageKey> = {
  V: 'lab.plot.V',
  A: 'lab.plot.A',
  W: 'lab.plot.W',
};
const AXIS: Record<SignalUnit, string> = { V: 'V', A: 'A', W: 'W' };

interface LabPlotsProps {
  time: readonly number[];
  /** Every signal in the run, so colours stay with a curve when others are added or removed. */
  all: readonly Signal[];
  shown: readonly Signal[];
  cursor: number;
  onSeek: (time: number) => void;
}

/**
 * One plot for each unit that has a curve selected. Every plot has the same cursor, which is the moment on the
 * schematic. Clicking a plot moves it.
 */
export function LabPlots({ time, all, shown, cursor, onSeek }: LabPlotsProps) {
  const t = useT();
  const units = (['V', 'A', 'W'] as const).filter((u) => shown.some((s) => s.unit === u));
  // One set of drawn samples for every plot, so the plots stay lined up.
  const indices = useMemo(
    () =>
      decimateSeries(
        time,
        shown.map((s) => s.values),
      ),
    [time, shown],
  );
  const rows = useMemo(
    () =>
      indices.map((k) => {
        const row: Record<string, number> = { t: time[k]! };
        for (const s of shown) row[s.id] = s.values[k]!;
        return row;
      }),
    [indices, time, shown],
  );

  if (units.length === 0) {
    return <p className="small text-secondary">{t('lab.plotNone')}</p>;
  }
  return (
    <div className="lab__plots">
      {units.map((unit) => (
        <figure key={unit} className="plot mb-2">
          <figcaption className="small fw-semibold">
            {t('lab.plot.against', { quantity: t(TITLES[unit]) })}
          </figcaption>
          <div
            role="img"
            aria-label={t('lab.plot.cursor', { quantity: t(TITLES[unit]), time: timeTick(cursor) })}
          >
            <ResponsiveContainer width="100%" height={170}>
              <LineChart
                data={rows}
                margin={{ top: 6, right: 16, bottom: 6, left: 8 }}
                onClick={(state) => {
                  const label = (state as { activeLabel?: unknown } | null)?.activeLabel;
                  if (typeof label === 'number') onSeek(label);
                }}
              >
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis
                  dataKey="t"
                  type="number"
                  domain={[time[0] ?? 0, time[time.length - 1] ?? 1]}
                  tickFormatter={timeTick}
                />
                <YAxis
                  tickFormatter={compactNumber}
                  label={{ value: AXIS[unit], angle: -90, position: 'insideLeft' }}
                />
                <Tooltip
                  formatter={(value) => compactNumber(Number(value))}
                  labelFormatter={(label) => timeTick(Number(label))}
                />
                <Legend />
                <ReferenceLine
                  x={cursor}
                  stroke="currentColor"
                  strokeWidth={1.5}
                  ifOverflow="visible"
                />
                {shown
                  .filter((s) => s.unit === unit)
                  .map((s) => (
                    <Line
                      key={s.id}
                      type="linear"
                      dataKey={s.id}
                      name={s.label}
                      stroke={COLOURS[all.findIndex((a) => a.id === s.id) % COLOURS.length]}
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                  ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </figure>
      ))}
    </div>
  );
}

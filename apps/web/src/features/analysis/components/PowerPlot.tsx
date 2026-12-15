import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { useT } from '../../../i18n';

interface PowerPlotProps {
  title: string;
  xLabel: string;
  yLabel: string;
  points: { x: number; y: number }[];
}

const compact = (value: number): string =>
  value === 0
    ? '0'
    : Math.abs(value) >= 1000 || Math.abs(value) < 0.01
      ? value.toExponential(1)
      : String(Number(value.toPrecision(3)));

/** A line graph with a logarithmic x axis, used for power against load resistance. */
export function PowerPlot({ title, xLabel, yLabel, points }: PowerPlotProps) {
  const t = useT();
  return (
    <figure
      className="plot"
      aria-label={t('analysis.power.label', { title, y: yLabel, x: xLabel })}
    >
      <figcaption className="small fw-semibold">{title}</figcaption>
      <ResponsiveContainer width="100%" height={220}>
        <LineChart data={points} margin={{ top: 8, right: 16, bottom: 20, left: 8 }}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis
            dataKey="x"
            type="number"
            scale="log"
            domain={['dataMin', 'dataMax']}
            tickFormatter={compact}
            label={{ value: xLabel, position: 'insideBottom', offset: -10 }}
          />
          <YAxis
            tickFormatter={compact}
            label={{ value: yLabel, angle: -90, position: 'insideLeft' }}
          />
          <Tooltip
            formatter={(value) => compact(Number(value))}
            labelFormatter={(label) => `${xLabel}: ${compact(Number(label))}`}
          />
          <Line
            type="monotone"
            dataKey="y"
            stroke="var(--q-power)"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </figure>
  );
}

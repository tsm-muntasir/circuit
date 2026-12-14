import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { BodeData } from '../logic/run';
import { compactNumber, frequencyTick } from './plotFormat';

interface BodePlotProps {
  data: BodeData;
}

interface PanelProps {
  title: string;
  dataKey: 'magnitudeDb' | 'phaseDeg';
  yLabel: string;
  color: string;
  data: BodeData;
  showAxisLabel: boolean;
}

function Panel({ title, dataKey, yLabel, color, data, showAxisLabel }: PanelProps) {
  return (
    <div role="img" aria-label={`${title} against frequency`}>
      <ResponsiveContainer width="100%" height={showAxisLabel ? 190 : 170}>
        <LineChart
          data={data.points}
          syncId="bode"
          margin={{ top: 8, right: 16, bottom: showAxisLabel ? 20 : 4, left: 8 }}
        >
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis
            dataKey="frequencyHz"
            type="number"
            scale="log"
            domain={['dataMin', 'dataMax']}
            tickFormatter={frequencyTick}
            label={
              showAxisLabel
                ? { value: 'Frequency', position: 'insideBottom', offset: -10 }
                : undefined
            }
          />
          <YAxis
            tickFormatter={compactNumber}
            label={{ value: yLabel, angle: -90, position: 'insideLeft' }}
          />
          <Tooltip
            formatter={(value) => [compactNumber(Number(value)), yLabel]}
            labelFormatter={(label) => frequencyTick(Number(label))}
          />
          {data.cutoffs.map((f) => (
            <ReferenceLine key={f} x={f} stroke="var(--bs-secondary)" strokeDasharray="4 4" />
          ))}
          <Line
            type="monotone"
            dataKey={dataKey}
            stroke={color}
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Gain in decibels and phase in degrees against frequency, on a logarithmic frequency axis. */
export function BodePlot({ data }: BodePlotProps) {
  return (
    <figure className="plot">
      <figcaption className="small fw-semibold">Frequency response ({data.unit})</figcaption>
      <Panel
        title="Gain"
        dataKey="magnitudeDb"
        yLabel="Gain (dB)"
        color="var(--q-voltage)"
        data={data}
        showAxisLabel={false}
      />
      <Panel
        title="Phase"
        dataKey="phaseDeg"
        yLabel="Phase (°)"
        color="var(--q-current)"
        data={data}
        showAxisLabel
      />
      {data.cutoffs.length > 0 && (
        <p className="form-text mb-0">Dashed lines mark the −3 dB frequencies.</p>
      )}
    </figure>
  );
}

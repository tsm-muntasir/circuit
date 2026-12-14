import { useId, useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { decimateSeries } from '../../../utils/decimate';
import type { SeriesData } from '../logic/run';
import { compactNumber, timeTick } from './plotFormat';

interface TimePlotProps {
  data: SeriesData;
}

const COLOURS = ['#2b6cb0', '#c05621', '#2f855a', '#6b46c1', '#b83280', '#2c7a7b', '#975a16'];

/** Signals shown when the plot first appears: the node voltages, up to three. */
export function defaultSignals(data: SeriesData): string[] {
  const voltages = data.signals.filter((s) => s.unit === 'V').map((s) => s.id);
  const chosen = voltages.length > 0 ? voltages : data.signals.map((s) => s.id);
  return chosen.slice(0, 3);
}

/** Voltages and currents against time. Voltages use the left axis and currents the right. */
export function TimePlot({ data }: TimePlotProps) {
  const baseId = useId();
  const [selected, setSelected] = useState<string[]>(() => defaultSignals(data));
  const shown = data.signals.filter((s) => selected.includes(s.id));
  const hasVoltage = shown.some((s) => s.unit === 'V');
  const hasCurrent = shown.some((s) => s.unit === 'A');

  // Long runs are decimated to the samples that shape each shown curve (NFR-5). Only computed samples are drawn.
  const indices = useMemo(
    () =>
      decimateSeries(
        data.time,
        data.signals.filter((s) => selected.includes(s.id)).map((s) => s.values),
      ),
    [data, selected],
  );
  const rows = useMemo(
    () =>
      indices.map((index) => {
        const row: Record<string, number> = { t: data.time[index]! };
        for (const signal of data.signals) {
          if (selected.includes(signal.id)) row[signal.id] = signal.values[index]!;
        }
        return row;
      }),
    [data, selected, indices],
  );
  const decimated = shown.length > 0 && indices.length < data.time.length;

  const toggle = (id: string): void =>
    setSelected((current) =>
      current.includes(id) ? current.filter((s) => s !== id) : [...current, id],
    );

  return (
    <figure className="plot">
      <figcaption className="small fw-semibold">Response against time</figcaption>
      <fieldset className="plot__signals small">
        <legend className="visually-hidden">Signals to plot</legend>
        {data.signals.map((signal) => (
          <div className="form-check form-check-inline" key={signal.id}>
            <input
              className="form-check-input"
              type="checkbox"
              id={`${baseId}-${signal.id}`}
              checked={selected.includes(signal.id)}
              onChange={() => toggle(signal.id)}
            />
            <label className="form-check-label mono" htmlFor={`${baseId}-${signal.id}`}>
              {signal.label}
            </label>
          </div>
        ))}
      </fieldset>
      {shown.length === 0 ? (
        <p className="small text-secondary">Choose at least one signal to plot.</p>
      ) : (
        <div role="img" aria-label="Voltages and currents against time">
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={rows} margin={{ top: 8, right: 16, bottom: 20, left: 8 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis
                dataKey="t"
                type="number"
                domain={['dataMin', 'dataMax']}
                tickFormatter={timeTick}
                label={{ value: 'Time', position: 'insideBottom', offset: -10 }}
              />
              {hasVoltage && (
                <YAxis
                  yAxisId="V"
                  tickFormatter={compactNumber}
                  label={{ value: 'Volts', angle: -90, position: 'insideLeft' }}
                />
              )}
              {hasCurrent && (
                <YAxis
                  yAxisId="A"
                  orientation="right"
                  tickFormatter={compactNumber}
                  label={{ value: 'Amperes', angle: 90, position: 'insideRight' }}
                />
              )}
              <Tooltip
                formatter={(value) => compactNumber(Number(value))}
                labelFormatter={(label) => timeTick(Number(label))}
              />
              <Legend />
              {shown.map((signal) => (
                <Line
                  key={signal.id}
                  yAxisId={signal.unit}
                  type="monotone"
                  dataKey={signal.id}
                  name={signal.label}
                  stroke={COLOURS[data.signals.indexOf(signal) % COLOURS.length]}
                  strokeWidth={2}
                  strokeDasharray={signal.unit === 'A' ? '6 3' : undefined}
                  dot={false}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      {decimated && (
        <p className="small text-secondary mb-0">
          Drawing {indices.length.toLocaleString('en')} of {data.time.length.toLocaleString('en')}{' '}
          samples: the ones that keep each curve's peaks, troughs and edges.
        </p>
      )}
    </figure>
  );
}

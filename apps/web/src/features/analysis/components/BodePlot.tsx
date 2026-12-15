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
import { useT } from '../../../i18n';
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
  const t = useT();
  return (
    <div role="img" aria-label={t('analysis.bode.against', { title })}>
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
                ? { value: t('analysis.bode.frequency'), position: 'insideBottom', offset: -10 }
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
  const t = useT();
  return (
    <figure className="plot">
      <figcaption className="small fw-semibold">
        {t('analysis.bode.title', { unit: data.unit })}
      </figcaption>
      <Panel
        title={t('analysis.bode.gain')}
        dataKey="magnitudeDb"
        yLabel={t('analysis.bode.gainDb')}
        color="var(--q-voltage)"
        data={data}
        showAxisLabel={false}
      />
      <Panel
        title={t('analysis.bode.phase')}
        dataKey="phaseDeg"
        yLabel={t('analysis.bode.phaseDeg')}
        color="var(--q-current)"
        data={data}
        showAxisLabel
      />
      {data.cutoffs.length > 0 && <p className="form-text mb-0">{t('analysis.bode.cutoffs')}</p>}
    </figure>
  );
}

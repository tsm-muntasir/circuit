import { formatValue } from '@eee/circuit-engine';
import type { TransientSolved } from '@eee/circuit-engine';
import { useT, useTranslator } from '../../../i18n';
import type { LabFrame } from '../logic/playback';

/**
 * What every part is doing at the cursor, as a real table. A negative power means the part delivers power.
 * The checkboxes choose which parts are plotted.
 */
export function LabReadout({
  result,
  frame,
  probed,
  onToggle,
}: {
  result: TransientSolved;
  frame: LabFrame;
  probed: ReadonlySet<string>;
  onToggle: (ref: string) => void;
}) {
  const t = useT();
  const { number } = useTranslator();
  const refs = Object.keys(frame.elements).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );
  return (
    <div className="table-responsive">
      <table className="table table-sm small mb-1">
        <caption className="visually-hidden">
          {t('lab.table.caption', { time: formatValue(frame.time, 's') })}
        </caption>
        <thead>
          <tr>
            <th scope="col">{t('lab.table.plot')}</th>
            <th scope="col">{t('lab.table.part')}</th>
            <th scope="col" className="text-end">
              {t('lab.table.voltage')}
            </th>
            <th scope="col" className="text-end">
              {t('lab.table.current')}
            </th>
            <th scope="col" className="text-end">
              {t('lab.table.power')}
            </th>
          </tr>
        </thead>
        <tbody>
          {refs.map((ref) => {
            const s = frame.elements[ref]!;
            return (
              <tr key={ref}>
                <td>
                  <input
                    type="checkbox"
                    className="form-check-input"
                    aria-label={t('lab.table.plotPart', { part: ref })}
                    checked={probed.has(ref)}
                    onChange={() => onToggle(ref)}
                  />
                </td>
                <th scope="row">{ref}</th>
                <td className="text-end mono">{formatValue(s.voltage, 'V')}</td>
                <td className="text-end mono">{formatValue(s.current, 'A')}</td>
                <td className="text-end mono">{formatValue(s.power, 'W')}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={4}>
              {t('lab.table.stored')}
            </th>
            <td className="text-end mono">{formatValue(frame.storedEnergy, 'J')}</td>
          </tr>
          <tr>
            <th scope="row" colSpan={4}>
              {t('lab.table.balance')}
            </th>
            <td className="text-end mono">
              {formatValue(frame.delivered, 'W')} / {formatValue(frame.absorbed, 'W')}
            </td>
          </tr>
        </tfoot>
      </table>
      <p className="small text-secondary mb-0">
        {t('lab.error', {
          voltage: `${number(result.estimatedError.voltage * 100, { maximumSignificantDigits: 2 })} %`,
          current: `${number(result.estimatedError.current * 100, { maximumSignificantDigits: 2 })} %`,
        })}
      </p>
    </div>
  );
}

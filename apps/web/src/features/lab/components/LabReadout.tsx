import { formatValue } from '@eee/circuit-engine';
import type { TransientSolved } from '@eee/circuit-engine';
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
  const refs = Object.keys(frame.elements).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );
  return (
    <div className="table-responsive">
      <table className="table table-sm small mb-1">
        <caption className="visually-hidden">
          Voltage, current and power of each part at {formatValue(frame.time, 's')}
        </caption>
        <thead>
          <tr>
            <th scope="col">Plot</th>
            <th scope="col">Part</th>
            <th scope="col" className="text-end">
              Voltage
            </th>
            <th scope="col" className="text-end">
              Current
            </th>
            <th scope="col" className="text-end">
              Power absorbed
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
                    aria-label={`Plot ${ref}`}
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
              Stored in capacitors and inductors
            </th>
            <td className="text-end mono">{formatValue(frame.storedEnergy, 'J')}</td>
          </tr>
          <tr>
            <th scope="row" colSpan={4}>
              Delivered by sources, and absorbed by the rest
            </th>
            <td className="text-end mono">
              {formatValue(frame.delivered, 'W')} / {formatValue(frame.absorbed, 'W')}
            </td>
          </tr>
        </tfoot>
      </table>
      <p className="small text-secondary mb-0">
        Estimated error {(result.estimatedError.voltage * 100).toPrecision(2)} % of the peak
        voltage, {(result.estimatedError.current * 100).toPrecision(2)} % of the peak current.
      </p>
    </div>
  );
}

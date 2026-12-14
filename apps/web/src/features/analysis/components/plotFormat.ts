import { formatValue } from '@eee/circuit-engine';

/** A short tick label: engineering notation for the unit, or three significant digits without one. */
export function compactNumber(value: number): string {
  return value === 0
    ? '0'
    : Math.abs(value) >= 1000 || Math.abs(value) < 0.01
      ? value.toExponential(1)
      : String(Number(value.toPrecision(3)));
}

export const frequencyTick = (hz: number): string => formatValue(hz, 'Hz', { digits: 3 });
export const timeTick = (seconds: number): string => formatValue(seconds, 's', { digits: 3 });

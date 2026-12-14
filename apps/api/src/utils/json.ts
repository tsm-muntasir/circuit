/**
 * JSON cannot hold Infinity or NaN, and `JSON.stringify` would silently turn them into `null`,
 * which a client would read as "no value". They are sent as the strings "Infinity", "-Infinity"
 * and "NaN" instead, so for example an open circuit's infinite resistance is not lost.
 */
export function jsonReplacer(_key: string, value: unknown): unknown {
  return typeof value === 'number' && !Number.isFinite(value) ? String(value) : value;
}

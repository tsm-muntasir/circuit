import { parseValue } from '@eee/circuit-engine';
import type { CircuitTemplate, ProblemRequest } from '@eee/circuit-engine';

export interface FormError {
  field: string;
  message: string;
}

/** The values a template's form starts with, as text. */
export function defaultTexts(template: CircuitTemplate): Record<string, string> {
  return Object.fromEntries(template.params.map((p) => [p.key, String(p.defaultValue)]));
}

/**
 * Turns what was typed in a template's form into a request. A value may use engineering notation, with or without
 * its unit (`4.7k`, `4.7 kΩ`). Nothing is sent until every field reads as a number.
 */
export function buildProblemRequest(
  template: CircuitTemplate,
  unknown: string,
  texts: Readonly<Record<string, string>>,
): { ok: true; request: ProblemRequest } | { ok: false; errors: FormError[] } {
  const errors: FormError[] = [];
  const values: Record<string, number> = {};
  for (const param of template.params) {
    const text = (texts[param.key] ?? '').trim();
    if (text === '') {
      errors.push({ field: param.key, message: `Enter ${param.label}.` });
      continue;
    }
    const parsed = parseValue(text, param.unit === '' ? {} : { unit: param.unit });
    if (!parsed.ok) {
      errors.push({ field: param.key, message: `${param.label}: ${parsed.error}.` });
      continue;
    }
    values[param.key] = parsed.value;
  }
  if (unknown === '') errors.push({ field: 'unknown', message: 'Choose what to find.' });
  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, request: { template: template.id, unknown, values } };
}

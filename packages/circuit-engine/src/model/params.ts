import { parseValue } from '../units/parse.ts';
import type { ParamDef, ParamValue } from './elements.ts';

export type ParamResult = { ok: true; value: ParamValue } | { ok: false; error: string };

/**
 * Check one parameter value against its definition and return the normalised value.
 * Text for numeric parameters is parsed ("4.7k" becomes 4700), so the property editor
 * and imported files go through the same rules.
 */
export function validateParam(def: ParamDef, raw: unknown): ParamResult {
  switch (def.kind) {
    case 'number': {
      let value: number;
      if (typeof raw === 'number') {
        value = raw;
      } else if (typeof raw === 'string') {
        const parsed = parseValue(raw, def.unit === '' ? {} : { unit: def.unit });
        if (!parsed.ok) return { ok: false, error: `${def.label}: ${parsed.error}` };
        value = parsed.value;
      } else {
        return { ok: false, error: `${def.label} must be a number` };
      }
      if (!Number.isFinite(value))
        return { ok: false, error: `${def.label} must be a finite number` };
      if (def.min !== undefined) {
        const tooSmall = def.minExclusive === true ? value <= def.min : value < def.min;
        if (tooSmall) {
          const relation = def.minExclusive === true ? 'greater than' : 'at least';
          return { ok: false, error: `${def.label} must be ${relation} ${def.min}` };
        }
      }
      if (def.max !== undefined && value > def.max) {
        return { ok: false, error: `${def.label} must be at most ${def.max}` };
      }
      return { ok: true, value };
    }
    case 'boolean':
      return typeof raw === 'boolean'
        ? { ok: true, value: raw }
        : { ok: false, error: `${def.label} must be true or false` };
    case 'enum':
      return typeof raw === 'string' && (def.choices ?? []).includes(raw)
        ? { ok: true, value: raw }
        : { ok: false, error: `${def.label} must be one of: ${(def.choices ?? []).join(', ')}` };
    case 'string':
      return typeof raw === 'string' && raw.trim() !== ''
        ? { ok: true, value: raw.trim() }
        : { ok: false, error: `${def.label} must not be empty` };
  }
}

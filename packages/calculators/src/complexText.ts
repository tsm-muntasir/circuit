import { abs, arg, fromPolar, parseValue } from '@eee/circuit-engine';
import type { Complex } from '@eee/circuit-engine';
import { plainNumber } from './core.ts';

export type ParsedComplex = { ok: true; value: Complex } | { ok: false; error: string };

const DEG = Math.PI / 180;

function number(text: string): { ok: true; value: number } | { ok: false; error: string } {
  const t = text.trim();
  if (t === '' || t === '+') return { ok: true, value: 1 };
  if (t === '-') return { ok: true, value: -1 };
  return parseValue(t);
}

/**
 * Reads a complex number typed as `3+4j`, `3 - 4i`, `-2.5j`, `j4`, `5∠53.13°`, `5<30` or `5@-45`.
 * Parts may use engineering prefixes (`2k+500j`). A lone number is real.
 */
export function parseComplex(input: string): ParsedComplex {
  const s = input.replace(/\s+/g, '').replace(/[iI]/g, 'j').replace(/°/g, '');
  if (s === '') return { ok: false, error: 'is empty' };

  const polar = /[∠<@]/.exec(s);
  if (polar !== null) {
    const mText = s.slice(0, polar.index);
    const aText = s.slice(polar.index + 1);
    if (mText === '') return { ok: false, error: 'has no magnitude before the angle sign' };
    if (aText === '') return { ok: false, error: 'has no angle after the angle sign' };
    const m = number(mText);
    const a = number(aText);
    if (!m.ok) return { ok: false, error: `the magnitude ${m.error}` };
    if (!a.ok) return { ok: false, error: `the angle ${a.error}` };
    return { ok: true, value: fromPolar(m.value, a.value * DEG) };
  }

  if (!s.includes('j')) {
    const re = parseValue(s);
    return re.ok ? { ok: true, value: { re: re.value, im: 0 } } : { ok: false, error: re.error };
  }

  const j = s.lastIndexOf('j');
  let reText = '';
  let imText = '';
  if (j === s.length - 1) {
    // "3+4j", "4j", "-j": the imaginary part runs from the last sign (not one in an exponent) to the j.
    let split = -1;
    for (let k = s.length - 2; k > 0; k -= 1) {
      if ((s[k] === '+' || s[k] === '-') && !/[eE]/.test(s[k - 1] ?? '')) {
        split = k;
        break;
      }
    }
    reText = split > 0 ? s.slice(0, split) : '';
    imText = split > 0 ? s.slice(split, j) : s.slice(0, j);
  } else {
    // "j4" or "3+j4": the number follows the j.
    const before = s.slice(0, j);
    const sign = before.endsWith('-') ? '-' : before.endsWith('+') ? '+' : '';
    reText = sign === '' ? before : before.slice(0, -1);
    imText = sign + s.slice(j + 1);
  }
  if (reText.includes('j') || imText.includes('j'))
    return { ok: false, error: 'has more than one j' };
  const re = reText === '' ? { ok: true as const, value: 0 } : parseValue(reText);
  const im = number(imText);
  if (!re.ok) return { ok: false, error: `the real part ${re.error}` };
  if (!im.ok) return { ok: false, error: `the imaginary part ${im.error}` };
  return { ok: true, value: { re: re.value, im: im.value } };
}

export function formatRectangular(z: Complex): string {
  const im = Math.abs(z.im);
  return `${plainNumber(z.re)} ${z.im < 0 ? '−' : '+'} j${plainNumber(im)}`;
}

export function formatPolar(z: Complex): string {
  const magnitude = abs(z);
  if (magnitude === 0) return '0';
  const degrees = (arg(z) * 180) / Math.PI;
  return `${plainNumber(magnitude)} ∠ ${plainNumber(Math.abs(degrees) < 1e-9 ? 0 : degrees)}°`;
}

export function degrees(z: Complex): number {
  const d = (arg(z) * 180) / Math.PI;
  return Math.abs(d) < 1e-9 ? 0 : d;
}

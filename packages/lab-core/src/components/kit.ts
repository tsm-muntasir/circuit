import { PITCH } from '../geometry.ts';
import type { ParamDef, TerminalDef } from '../catalogue.ts';

/** The small helpers the definitions of the parts are written with. */

export const t = (name: string, x: number, y: number): TerminalDef => ({ name, at: { x, y } });

export const number = (
  key: string,
  unit: string,
  def: number,
  min: number,
  max: number,
): ParamDef => ({ key, kind: 'number', unit, default: def, min, max });

export const bool = (key: string, def: boolean): ParamDef => ({
  key,
  kind: 'boolean',
  default: def,
});

export const choice = (key: string, def: string, choices: readonly string[]): ParamDef => ({
  key,
  kind: 'choice',
  default: def,
  choices,
});

/**
 * The pins of a dual in-line package with the notch to the left: pin 1 bottom left, numbers along the bottom, then back
 * along the top. The rows are 0.3 inch apart, so the package straddles the centre gap of a breadboard.
 */
export function dipPins(pins: number): TerminalDef[] {
  const perRow = pins / 2;
  const out: TerminalDef[] = [];
  for (let i = 0; i < perRow; i += 1)
    out.push(t(String(i + 1), (i - (perRow - 1) / 2) * PITCH, 1.5 * PITCH));
  for (let i = 0; i < perRow; i += 1)
    out.push(t(String(perRow + i + 1), ((perRow - 1) / 2 - i) * PITCH, -1.5 * PITCH));
  return out;
}

export { PITCH };

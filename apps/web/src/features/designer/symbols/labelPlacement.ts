import { COMPONENT_DEFS, componentBounds, terminalPosition } from '@eee/circuit-engine';
import type { Point, SchematicComponent } from '@eee/circuit-engine';

export interface LabelSpot {
  at: Point;
  anchor: 'start' | 'middle';
}

export interface LabelPlacement {
  ref: LabelSpot;
  value: LabelSpot;
  /** Where a solved current goes, below the value. */
  current: LabelSpot;
  /** Where a power reading goes, below the current. */
  power: LabelSpot;
  /** The arrow for "from the first terminal to the second", in the direction the part is drawn. */
  arrow: '→' | '←' | '↓' | '↑';
}

/**
 * Where a part's text goes. A horizontal part has its reference above and its value below, centred. A vertical
 * part has them to its right, so the wires running into its ends never cross the text.
 */
export function labelPlacement(component: SchematicComponent, grid: number): LabelPlacement {
  const bounds = componentBounds(component, grid);
  const centreX = bounds.x + bounds.width / 2;
  const centreY = bounds.y + bounds.height / 2;
  const vertical = component.rotation === 90 || component.rotation === 270;

  const [first, second] = COMPONENT_DEFS[component.type].terminals;
  const a = first === undefined ? undefined : terminalPosition(component, first, grid);
  const b = second === undefined ? undefined : terminalPosition(component, second, grid);
  const dx = a !== undefined && b !== undefined ? b.x - a.x : 1;
  const dy = a !== undefined && b !== undefined ? b.y - a.y : 0;
  const arrow = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? '→' : '←') : dy >= 0 ? '↓' : '↑';

  if (vertical) {
    const x = bounds.x + bounds.width + 8;
    return {
      ref: { at: { x, y: centreY - 14 }, anchor: 'start' },
      value: { at: { x, y: centreY + 4 }, anchor: 'start' },
      current: { at: { x, y: centreY + 22 }, anchor: 'start' },
      power: { at: { x, y: centreY + 40 }, anchor: 'start' },
      arrow,
    };
  }
  return {
    ref: { at: { x: centreX, y: bounds.y - 8 }, anchor: 'middle' },
    value: { at: { x: centreX, y: bounds.y + bounds.height + 14 }, anchor: 'middle' },
    current: { at: { x: centreX, y: bounds.y + bounds.height + grid * 1.9 }, anchor: 'middle' },
    power: { at: { x: centreX, y: bounds.y + bounds.height + grid * 1.9 + 18 }, anchor: 'middle' },
    arrow,
  };
}

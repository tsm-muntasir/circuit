import { COMPONENT_DEFS, formatValue, terminalPosition } from '@eee/circuit-engine';
import type { SchematicDocument } from '@eee/circuit-engine';
import type { Annotation } from '../../analysis/logic/annotations';
import { labelPlacement } from '../../designer/symbols/labelPlacement';
import type { LabFrame } from './playback';

/**
 * Labels drawn on the schematic at one instant of a run: each node's voltage (once, at its first terminal in
 * reading order), and each part's current with an arrow along the way it is drawn, and the power it absorbs.
 */
export function labAnnotations(
  doc: SchematicDocument,
  terminalNodes: Readonly<Record<string, string>>,
  frame: LabFrame,
): Annotation[] {
  const grid = doc.settings.gridSize;
  const out: Annotation[] = [];
  const labelled = new Set<string>(['0']);
  const parts = Object.values(doc.components).sort((a, b) =>
    a.ref.localeCompare(b.ref, undefined, { numeric: true }),
  );
  for (const part of parts) {
    for (const terminal of COMPONENT_DEFS[part.type].terminals) {
      const node = terminalNodes[`${part.id}.${terminal}`];
      if (node === undefined || labelled.has(node) || frame.nodeVoltages[node] === undefined)
        continue;
      const at = terminalPosition(part, terminal, grid);
      if (at === undefined) continue;
      labelled.add(node);
      out.push({
        id: `v:${node}`,
        kind: 'voltage',
        position: { x: at.x + 4, y: at.y - 8 },
        anchor: 'start',
        text: formatValue(frame.nodeVoltages[node]!, 'V'),
      });
    }
  }
  for (const part of parts) {
    const state = frame.elements[part.ref];
    if (state === undefined || part.type === 'ground' || part.type === 'open') continue;
    const place = labelPlacement(part, grid);
    out.push({
      id: `i:${part.ref}`,
      kind: 'current',
      position: place.current.at,
      anchor: place.current.anchor,
      text: `${formatValue(state.current, 'A')} ${place.arrow}`,
    });
    out.push({
      id: `p:${part.ref}`,
      kind: 'power',
      position: place.power.at,
      anchor: place.power.anchor,
      text: formatValue(state.power, 'W'),
    });
  }
  return out;
}

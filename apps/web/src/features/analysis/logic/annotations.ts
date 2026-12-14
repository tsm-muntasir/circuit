import { COMPONENT_DEFS, formatValue, terminalPosition } from '@eee/circuit-engine';
import type { DCSolved, Point, SchematicDocument } from '@eee/circuit-engine';
import { labelPlacement } from '../../designer/symbols/labelPlacement';

export interface Annotation {
  id: string;
  kind: 'voltage' | 'current' | 'power';
  position: Point;
  anchor: 'start' | 'middle';
  text: string;
}

/**
 * Labels to draw on the schematic after a DC solution: the voltage of each node (once, at the
 * first terminal in reading order) and the current in each part that has two terminals, in the
 * direction from its first terminal to its second, with an arrow pointing that way as the part is drawn.
 * `terminalNodes` comes from `compile()`.
 */
export function buildAnnotations(
  doc: SchematicDocument,
  terminalNodes: Readonly<Record<string, string>>,
  solved: DCSolved,
): Annotation[] {
  const grid = doc.settings.gridSize;
  const annotations: Annotation[] = [];
  const labelled = new Set<string>(['0']);

  const parts = Object.values(doc.components).sort((a, b) =>
    a.ref.localeCompare(b.ref, undefined, { numeric: true }),
  );
  for (const part of parts) {
    for (const terminal of COMPONENT_DEFS[part.type].terminals) {
      const node = terminalNodes[`${part.id}.${terminal}`];
      if (node === undefined || labelled.has(node) || solved.nodeVoltages[node] === undefined)
        continue;
      const at = terminalPosition(part, terminal, grid);
      if (at === undefined) continue;
      labelled.add(node);
      annotations.push({
        id: `v:${node}`,
        kind: 'voltage',
        position: { x: at.x + 4, y: at.y - 8 },
        anchor: 'start',
        text: `${formatValue(solved.nodeVoltages[node], 'V')}`,
      });
    }
  }

  for (const part of parts) {
    const element = solved.elements[part.ref];
    if (element === undefined || part.type === 'ground' || part.type === 'open') continue;
    const place = labelPlacement(part, grid);
    annotations.push({
      id: `i:${part.ref}`,
      kind: 'current',
      position: place.current.at,
      anchor: place.current.anchor,
      text: `${formatValue(element.current, 'A')} ${place.arrow}`,
    });
  }
  return annotations;
}

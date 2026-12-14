import {
  COMPONENT_DEFS,
  componentBounds,
  formatValue,
  terminalPosition,
} from '@eee/circuit-engine';
import type { DCSolved, Point, SchematicDocument } from '@eee/circuit-engine';

export interface Annotation {
  id: string;
  kind: 'voltage' | 'current';
  position: Point;
  text: string;
}

/**
 * Labels to draw on the schematic after a DC solution: the voltage of each node (once, at the
 * first terminal in reading order) and the current in each part that has two terminals, in the
 * direction from its first terminal to its second. `terminalNodes` comes from `compile()`.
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
        text: `${formatValue(solved.nodeVoltages[node], 'V')}`,
      });
    }
  }

  for (const part of parts) {
    const element = solved.elements[part.ref];
    if (element === undefined || part.type === 'ground' || part.type === 'open') continue;
    const bounds = componentBounds(part, grid);
    annotations.push({
      id: `i:${part.ref}`,
      kind: 'current',
      position: { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height + grid * 1.9 },
      text: `${formatValue(element.current, 'A')} →`,
    });
  }
  return annotations;
}

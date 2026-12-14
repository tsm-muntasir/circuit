import { COMPONENT_DEFS, endpointKey, terminalPosition, wirePolyline } from '@eee/circuit-engine';
import type { Severity, SchematicDocument, SelectionSet } from '@eee/circuit-engine';
import { memo, useMemo } from 'react';
import type { Annotation } from '../../analysis/logic/annotations';
import { labelPlacement } from '../symbols/labelPlacement';
import { valueLabel } from '../symbols/valueLabel';
import { ComponentSymbol } from './ComponentSymbol';

export interface Flags {
  components: ReadonlyMap<string, Severity>;
  wires: ReadonlyMap<string, Severity>;
  junctions: ReadonlyMap<string, Severity>;
}

export const NO_FLAGS: Flags = { components: new Map(), wires: new Map(), junctions: new Map() };

interface SchematicLayerProps {
  doc: SchematicDocument;
  selection?: SelectionSet;
  flags?: Flags;
  /** Component ids to draw with an emphasis ring, for example the ones a solution step is about. */
  highlight?: ReadonlySet<string>;
  /** Result labels (node voltages, branch currents) to draw over the schematic. */
  annotations?: readonly Annotation[];
}

const GRID_BASE = 20;

function severityClass(severity: Severity | undefined): string {
  return severity === undefined ? '' : ` is-${severity}`;
}

/**
 * Draws the document: wires, junctions, parts, labels. Purely presentational, with no
 * hooks that touch the DOM, so the same component serves the canvas and the SVG export
 * (through renderToStaticMarkup).
 */
export const SchematicLayer = memo(function SchematicLayer({
  doc,
  selection,
  flags = NO_FLAGS,
  highlight,
  annotations,
}: SchematicLayerProps) {
  const grid = doc.settings.gridSize;
  const selected = useMemo(
    () => ({
      components: new Set(selection?.componentIds ?? []),
      wires: new Set(selection?.wireIds ?? []),
      junctions: new Set(selection?.junctionIds ?? []),
      labels: new Set(selection?.netLabelIds ?? []),
    }),
    [selection],
  );

  // Terminals with a wire or label on them are drawn plain. The others get a ring.
  const attached = useMemo(() => {
    const keys = new Set<string>();
    for (const wire of Object.values(doc.wires)) {
      keys.add(endpointKey(wire.from));
      keys.add(endpointKey(wire.to));
    }
    for (const label of Object.values(doc.netLabels)) keys.add(endpointKey(label.attachedTo));
    return keys;
  }, [doc.wires, doc.netLabels]);

  return (
    <g className="schematic">
      <g className="schematic__wires">
        {Object.values(doc.wires).map((wire) => {
          const polyline = wirePolyline(doc, wire);
          if (polyline === undefined) return null;
          const className =
            'wire' +
            (selected.wires.has(wire.id) ? ' is-selected' : '') +
            severityClass(flags.wires.get(wire.id));
          return (
            <polyline
              key={wire.id}
              className={className}
              data-wire-id={wire.id}
              points={polyline.map((p) => `${p.x},${p.y}`).join(' ')}
            />
          );
        })}
      </g>

      <g className="schematic__junctions">
        {Object.values(doc.junctions).map((junction) => (
          <circle
            key={junction.id}
            className={
              'junction' +
              (selected.junctions.has(junction.id) ? ' is-selected' : '') +
              severityClass(flags.junctions.get(junction.id))
            }
            data-junction-id={junction.id}
            cx={junction.position.x}
            cy={junction.position.y}
            r={4}
          />
        ))}
      </g>

      <g className="schematic__components">
        {Object.values(doc.components).map((component) => {
          const def = COMPONENT_DEFS[component.type];
          const { x, y } = component.position;
          const flipX = component.flip.h ? -1 : 1;
          const flipY = component.flip.v ? -1 : 1;
          const place = labelPlacement(component, grid);
          const value = doc.settings.showValues ? valueLabel(component) : '';
          const className =
            'designer-component' +
            (selected.components.has(component.id) ? ' is-selected' : '') +
            (highlight?.has(component.id) === true ? ' is-highlight' : '') +
            severityClass(flags.components.get(component.id));
          return (
            <g key={component.id} className={className} data-component-id={component.id}>
              <g
                transform={`translate(${x} ${y}) rotate(${component.rotation}) scale(${flipX} ${flipY}) scale(${grid / GRID_BASE})`}
              >
                <ComponentSymbol
                  type={component.type}
                  standard={doc.settings.symbolStandard}
                  params={component.params}
                />
              </g>
              {doc.settings.showLabels && component.type !== 'ground' && (
                <text
                  className="sym-label"
                  x={place.ref.at.x}
                  y={place.ref.at.y}
                  textAnchor={place.ref.anchor}
                >
                  {component.ref}
                </text>
              )}
              {value !== '' && (
                <text
                  className="sym-value"
                  x={place.value.at.x}
                  y={place.value.at.y}
                  textAnchor={place.value.anchor}
                >
                  {value}
                </text>
              )}
              {def.terminals.map((terminal) => {
                const at = terminalPosition(component, terminal, grid);
                if (at === undefined) return null;
                const key = endpointKey({ kind: 'terminal', componentId: component.id, terminal });
                const connected = attached.has(key) || component.type === 'open';
                return (
                  <circle
                    key={terminal}
                    className={connected ? 'terminal' : 'terminal terminal--free'}
                    data-terminal={`${component.id}.${terminal}`}
                    cx={at.x}
                    cy={at.y}
                    r={connected ? 2 : 4}
                  >
                    <title>{`${component.ref}.${terminal}`}</title>
                  </circle>
                );
              })}
            </g>
          );
        })}
      </g>

      {annotations !== undefined && annotations.length > 0 && (
        <g className="schematic__annotations" aria-hidden="true">
          {annotations.map((a) => (
            <text
              key={a.id}
              className={`annotation annotation--${a.kind}`}
              x={a.position.x}
              y={a.position.y}
              textAnchor={a.anchor}
            >
              {a.text}
            </text>
          ))}
        </g>
      )}

      <g className="schematic__labels">
        {Object.values(doc.netLabels).map((label) => (
          <text
            key={label.id}
            className={'net-label' + (selected.labels.has(label.id) ? ' is-selected' : '')}
            x={label.position.x}
            y={label.position.y}
          >
            {label.name}
          </text>
        ))}
      </g>
    </g>
  );
});

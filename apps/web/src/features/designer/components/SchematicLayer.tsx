import { COMPONENT_DEFS, endpointKey, terminalPosition, wirePolyline } from '@eee/circuit-engine';
import type {
  SchematicComponent,
  SchematicDocument,
  SelectionSet,
  Severity,
  SymbolStandard,
} from '@eee/circuit-engine';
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

interface WireViewProps {
  id: string;
  points: string;
  selected: boolean;
  severity: Severity | undefined;
}

/** One wire. A string of points and two flags, so an edit elsewhere in the drawing does not redraw it. */
const WireView = memo(function WireView({ id, points, selected, severity }: WireViewProps) {
  return (
    <polyline
      className={'wire' + (selected ? ' is-selected' : '') + severityClass(severity)}
      data-wire-id={id}
      points={points}
    />
  );
});

interface PartViewProps {
  component: SchematicComponent;
  standard: SymbolStandard;
  grid: number;
  showLabels: boolean;
  showValues: boolean;
  selected: boolean;
  highlighted: boolean;
  severity: Severity | undefined;
  /** The terminals that have a wire or label on them, as `A,B`. Those are drawn plain; the others get a ring. */
  connected: string;
}

/**
 * One part with its label, value and terminals. Every prop is a value that stays equal while the part is untouched
 * (an editing command replaces only the parts it changes), so changing one part redraws that part alone, not the
 * five hundred around it (NFR-4).
 */
const PartView = memo(function PartView({
  component,
  standard,
  grid,
  showLabels,
  showValues,
  selected,
  highlighted,
  severity,
  connected,
}: PartViewProps) {
  const def = COMPONENT_DEFS[component.type];
  const { x, y } = component.position;
  const flipX = component.flip.h ? -1 : 1;
  const flipY = component.flip.v ? -1 : 1;
  const place = labelPlacement(component, grid);
  const value = showValues ? valueLabel(component) : '';
  const wired = connected === '' ? [] : connected.split(',');
  const className =
    'designer-component' +
    (selected ? ' is-selected' : '') +
    (highlighted ? ' is-highlight' : '') +
    severityClass(severity);
  return (
    <g className={className} data-component-id={component.id}>
      <g
        transform={`translate(${x} ${y}) rotate(${component.rotation}) scale(${flipX} ${flipY}) scale(${grid / GRID_BASE})`}
      >
        <ComponentSymbol type={component.type} standard={standard} params={component.params} />
      </g>
      {showLabels && component.type !== 'ground' && (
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
        const isConnected = wired.includes(terminal) || component.type === 'open';
        return (
          <circle
            key={terminal}
            className={isConnected ? 'terminal' : 'terminal terminal--free'}
            data-terminal={`${component.id}.${terminal}`}
            cx={at.x}
            cy={at.y}
            r={isConnected ? 2 : 4}
          >
            {/* The terminal's name, such as R1.A. It is an identifier, not a sentence. */}
            <title>{[component.ref, terminal].join('.')}</title>
          </circle>
        );
      })}
    </g>
  );
});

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
          return (
            <WireView
              key={wire.id}
              id={wire.id}
              points={polyline.map((p) => `${p.x},${p.y}`).join(' ')}
              selected={selected.wires.has(wire.id)}
              severity={flags.wires.get(wire.id)}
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
        {Object.values(doc.components).map((component) => (
          <PartView
            key={component.id}
            component={component}
            standard={doc.settings.symbolStandard}
            grid={grid}
            showLabels={doc.settings.showLabels}
            showValues={doc.settings.showValues}
            selected={selected.components.has(component.id)}
            highlighted={highlight?.has(component.id) === true}
            severity={flags.components.get(component.id)}
            connected={COMPONENT_DEFS[component.type].terminals
              .filter((terminal) =>
                attached.has(
                  endpointKey({ kind: 'terminal', componentId: component.id, terminal }),
                ),
              )
              .join(',')}
          />
        ))}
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

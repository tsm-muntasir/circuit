import { COMPONENT_DEFS, documentBounds, hitTest } from '@eee/circuit-engine';
import type { SchematicDocument } from '@eee/circuit-engine';
import { useMemo, useRef } from 'react';
import type { Annotation } from '../../analysis/logic/annotations';
import '../../analysis/components/analysis.css';
import '../../designer/components/designer.css';
import { SchematicLayer } from '../../designer/components/SchematicLayer';
import { useT } from '../../../i18n';
import type { LaneState } from '../logic/playback';
import { FlowLayer } from './FlowLayer';

interface LabCanvasProps {
  doc: SchematicDocument;
  annotations: readonly Annotation[];
  lanes: readonly LaneState[];
  animate: boolean;
  /** Parts whose curves are plotted, drawn with an emphasis ring. */
  probed: ReadonlySet<string>;
  /** A click on a part, for choosing what to plot. */
  onProbe: (componentId: string) => void;
}

const MARGIN = 100;

/**
 * The drawing during a run. It cannot be edited here: it only shows the circuit, its results and the current
 * flow, and a click on a part chooses it for plotting (the table below does the same without a pointer).
 */
export function LabCanvas({ doc, annotations, lanes, animate, probed, onProbe }: LabCanvasProps) {
  const t = useT();
  const svg = useRef<SVGSVGElement>(null);
  const bounds = useMemo(
    () => documentBounds(doc, MARGIN) ?? { x: 0, y: 0, width: 400, height: 300 },
    [doc],
  );
  const parts = Object.values(doc.components).filter(
    (c) => COMPONENT_DEFS[c.type].terminals.length > 0,
  );

  const click = (event: React.MouseEvent<SVGSVGElement>): void => {
    const element = svg.current;
    const matrix = element?.getScreenCTM();
    if (element === null || matrix === null || matrix === undefined) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const hit = hitTest(doc, { x: point.x, y: point.y });
    if (hit?.kind === 'component') onProbe(hit.id);
  };

  return (
    <svg
      ref={svg}
      className="lab__canvas"
      viewBox={`${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`}
      role="img"
      aria-label={t('lab.canvas', { name: doc.meta.name, count: parts.length })}
      onClick={click}
    >
      <SchematicLayer doc={doc} highlight={probed} annotations={annotations} />
      <FlowLayer lanes={lanes} animate={animate} />
    </svg>
  );
}

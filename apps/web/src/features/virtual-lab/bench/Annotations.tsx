import { boundsOfRef, holeRadius, leadWorld, seatAt, seatLabel } from '@eee/lab-core';
import type {
  BenchDocument,
  Finding,
  ObjectRef,
  PlacedPart,
  Point,
  SimFinding,
} from '@eee/lab-core';
import { memo, useMemo } from 'react';
import { useT } from '../../../i18n';
import { useBenchStore } from '../state/benchStore';

/*
 * Things drawn over the bench that explain it: the names of the leads of each part, a label for the hole or lead under
 * the pointer, and a badge on every object that something is wrong with. All are read from the document, the nets and
 * the findings, and none of them takes part in hit testing.
 */

/** The name of each lead, written beside the lead, upright whatever the part's rotation. */
export const PinLabels = memo(function PinLabels({
  parts,
  offset,
}: {
  parts: readonly PlacedPart[];
  offset: (ref: ObjectRef) => { dx: number; dy: number };
}) {
  return (
    <g pointerEvents="none">
      {parts.map((part) => {
        const d = offset({ kind: 'part', id: part.id });
        return Object.entries(leadWorld(part)).map(([name, at]) => (
          <text
            key={`${part.id}.${name}`}
            className="vlab-pin"
            x={at.x + d.dx}
            y={at.y + d.dy + 4.4}
            fontSize={2}
            textAnchor="middle"
          >
            {name}
          </text>
        ));
      })}
    </g>
  );
});

/** The label of the hole, lead or jack the pointer is over, and what the wire tool would join. */
export function SeatTip({ doc, zoom }: { doc: BenchDocument; zoom: number }) {
  const pointer = useBenchStore((s) => s.ui.pointer);
  const mode = useBenchStore((s) => s.ui.mode);
  if (pointer === null || mode.kind === 'dragging' || mode.kind === 'panning') return null;
  const hit = seatAt(doc, pointer, holeRadius(zoom));
  if (hit === undefined) return null;
  const text = seatLabel(doc, hit.seat);
  const size = 11 / zoom;
  const width = (text.length * 0.62 + 1.2) * size;
  return (
    <g
      transform={`translate(${hit.point.x + 6 / zoom} ${hit.point.y - 8 / zoom})`}
      pointerEvents="none"
      data-seat-tip={text}
    >
      <rect
        className="vlab-tip"
        x={0}
        y={-size * 1.1}
        width={width}
        height={size * 1.5}
        rx={size * 0.25}
      />
      <text className="vlab-tip__text" x={size * 0.6} y={0} fontSize={size}>
        {text}
      </text>
    </g>
  );
}

/** A badge at the corner of each object that has a warning against it. */
export const FindingBadges = memo(function FindingBadges({
  doc,
  findings,
  zoom,
}: {
  doc: BenchDocument;
  findings: readonly (Finding | SimFinding)[];
  zoom: number;
}) {
  const t = useT();
  const badges = useMemo(() => {
    const seen = new Map<string, { at: Point; codes: string[] }>();
    for (const f of findings) {
      if (f.severity !== 'warning') continue;
      for (const ref of f.objects) {
        const box = boundsOfRef(doc, ref);
        if (box === undefined) continue;
        const key = `${ref.kind}:${ref.id}`;
        const at =
          ref.kind === 'wire'
            ? { x: box.x + box.w / 2, y: box.y + box.h / 2 }
            : { x: box.x + box.w, y: box.y };
        const entry = seen.get(key);
        if (entry === undefined) seen.set(key, { at, codes: [f.code] });
        else entry.codes.push(f.code);
      }
    }
    return [...seen.entries()];
  }, [doc, findings]);
  const radius = Math.max(2.2, 8 / zoom);
  return (
    <g>
      {badges.map(([key, badge]) => (
        <g
          key={key}
          transform={`translate(${badge.at.x} ${badge.at.y})`}
          data-badge={key}
          data-finding={badge.codes.join(' ')}
        >
          <title>{t('vlab.status.badge', { count: badge.codes.length })}</title>
          <circle className="vlab-badge" r={radius} />
          <text
            className="vlab-badge__mark"
            y={radius * 0.38}
            fontSize={radius * 1.3}
            textAnchor="middle"
          >
            !
          </text>
        </g>
      ))}
    </g>
  );
});

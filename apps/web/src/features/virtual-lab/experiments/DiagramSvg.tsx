import { formatValue, terminalPosition, wirePolyline } from '@eee/circuit-engine';
import type { Point, SchematicComponent, SchematicDocument } from '@eee/circuit-engine';

/*
 * The circuit of an experiment as a picture, drawn from the same document that the expected values are solved from.
 * Everything is drawn with presentation attributes and `currentColor`, so the same markup is right on the page in
 * either theme and, as a string, inside a report that has no stylesheet of ours.
 */

const unit = (a: Point, b: Point): Point => {
  const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
};

function valueText(component: SchematicComponent): string {
  const p = component.params;
  if (component.type === 'resistor')
    return formatValue(Number(p['resistance']), 'Ω', { digits: 3 });
  if (component.type === 'dc_voltage') return formatValue(Number(p['voltage']), 'V', { digits: 3 });
  if (component.type === 'zener')
    return formatValue(Number(p['breakdownVoltage']), 'V', { digits: 3 });
  return '';
}

const DIODES: ReadonlySet<string> = new Set(['diode', 'zener', 'led']);

/*
 * A bipolar transistor stands on its three terminals: the base bar sits halfway between the base and the point the
 * collector and emitter lie round, and the arrow on the emitter points out of an NPN and into a PNP.
 */
function Transistor({ component, doc }: { component: SchematicComponent; doc: SchematicDocument }) {
  const grid = doc.settings.gridSize;
  const base = terminalPosition(component, 'B', grid);
  const collector = terminalPosition(component, 'C', grid);
  const emitter = terminalPosition(component, 'E', grid);
  if (base === undefined || collector === undefined || emitter === undefined) return null;
  const middle = { x: (collector.x + emitter.x) / 2, y: (collector.y + emitter.y) / 2 };
  const bar = { x: (base.x + middle.x) / 2, y: (base.y + middle.y) / 2 };
  const along = unit(base, middle);
  const half = Math.hypot(collector.x - emitter.x, collector.y - emitter.y) / 4;
  const across = unit(emitter, collector);
  const top = { x: bar.x + across.x * half, y: bar.y + across.y * half };
  const bottom = { x: bar.x - across.x * half, y: bar.y - across.y * half };
  // The arrow lies on the emitter lead, three quarters of the way out, and points with or against the current.
  const out = component.type === 'bjt_npn';
  const lead = unit(bottom, emitter);
  const tip = {
    x: bottom.x + (emitter.x - bottom.x) * 0.7,
    y: bottom.y + (emitter.y - bottom.y) * 0.7,
  };
  const dir = out ? lead : { x: -lead.x, y: -lead.y };
  const head = [
    tip,
    { x: tip.x - dir.x * 9 + dir.y * 4.5, y: tip.y - dir.y * 9 - dir.x * 4.5 },
    { x: tip.x - dir.x * 9 - dir.y * 4.5, y: tip.y - dir.y * 9 + dir.x * 4.5 },
  ];
  const label = { x: middle.x + along.x * 14, y: middle.y };
  return (
    <g stroke="currentColor" strokeWidth={2} fill="none">
      <line x1={base.x} y1={base.y} x2={bar.x} y2={bar.y} />
      <line x1={top.x} y1={top.y} x2={bottom.x} y2={bottom.y} strokeWidth={4} />
      <line x1={top.x} y1={top.y} x2={collector.x} y2={collector.y} />
      <line x1={bottom.x} y1={bottom.y} x2={emitter.x} y2={emitter.y} />
      <polygon points={head.map((q) => `${q.x},${q.y}`).join(' ')} fill="currentColor" />
      <text x={label.x} y={label.y + 4} fontSize={13} fill="currentColor" stroke="none">
        {component.ref}
      </text>
    </g>
  );
}

/** An ideal op-amp: a triangle with its inputs, marked + and −, on the side of the base and its output at the apex. */
function OpAmp({ component, doc }: { component: SchematicComponent; doc: SchematicDocument }) {
  const grid = doc.settings.gridSize;
  const inp = terminalPosition(component, 'INP', grid);
  const inn = terminalPosition(component, 'INN', grid);
  const out = terminalPosition(component, 'OUT', grid);
  if (inp === undefined || inn === undefined || out === undefined) return null;
  const middle = { x: (inp.x + inn.x) / 2, y: (inp.y + inn.y) / 2 };
  const along = unit(middle, out);
  const across = unit(inn, inp);
  const half = Math.hypot(inp.x - inn.x, inp.y - inn.y) / 2 + grid * 0.5;
  const base = { x: middle.x + along.x * grid, y: middle.y + along.y * grid };
  const a = { x: base.x + across.x * half, y: base.y + across.y * half };
  const b = { x: base.x - across.x * half, y: base.y - across.y * half };
  // Each input lead runs to the base along the direction of the output, and the mark sits inside the triangle beside it.
  const reach = (p: { x: number; y: number }) => ({
    x: p.x + along.x * grid,
    y: p.y + along.y * grid,
  });
  const plus = reach(inp);
  const minus = reach(inn);
  const label = { x: middle.x + along.x * grid * 2, y: Math.min(a.y, b.y) - 8 };
  return (
    <g stroke="currentColor" strokeWidth={2} fill="none">
      <line x1={inp.x} y1={inp.y} x2={plus.x} y2={plus.y} />
      <line x1={inn.x} y1={inn.y} x2={minus.x} y2={minus.y} />
      <polygon points={`${a.x},${a.y} ${b.x},${b.y} ${out.x},${out.y}`} strokeLinejoin="round" />
      <text x={plus.x + 4} y={plus.y + 4} fontSize={12} fill="currentColor" stroke="none">
        +
      </text>
      <text x={minus.x + 4} y={minus.y + 4} fontSize={12} fill="currentColor" stroke="none">
        −
      </text>
      <text
        x={label.x}
        y={label.y}
        fontSize={13}
        textAnchor="middle"
        fill="currentColor"
        stroke="none"
      >
        {component.ref}
      </text>
    </g>
  );
}

function Part({ component, doc }: { component: SchematicComponent; doc: SchematicDocument }) {
  const grid = doc.settings.gridSize;
  if (component.type === 'ground') {
    const at = component.position;
    return (
      <g stroke="currentColor" strokeWidth={2} fill="none">
        <line x1={at.x} y1={at.y} x2={at.x} y2={at.y + 8} />
        <line x1={at.x - 14} y1={at.y + 8} x2={at.x + 14} y2={at.y + 8} />
        <line x1={at.x - 9} y1={at.y + 14} x2={at.x + 9} y2={at.y + 14} />
        <line x1={at.x - 4} y1={at.y + 20} x2={at.x + 4} y2={at.y + 20} />
      </g>
    );
  }
  if (component.type === 'bjt_npn' || component.type === 'bjt_pnp')
    return <Transistor component={component} doc={doc} />;
  if (component.type === 'opamp_ideal') return <OpAmp component={component} doc={doc} />;
  const diode = DIODES.has(component.type);
  const names = diode
    ? (['A', 'K'] as const)
    : component.type === 'dc_voltage'
      ? (['P', 'N'] as const)
      : (['A', 'B'] as const);
  const a = terminalPosition(component, names[0], grid);
  const b = terminalPosition(component, names[1], grid);
  if (a === undefined || b === undefined) return null;
  const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const u = unit(a, b);
  const angle = (Math.atan2(u.y, u.x) * 180) / Math.PI;
  const half = diode ? 10 : component.type === 'dc_voltage' ? 16 : 18;
  // The label goes above a part that lies flat and beside one that stands, so it never sits on a wire.
  const standing = Math.abs(u.y) > 0.5;
  const label = standing ? { x: c.x + 26, y: c.y } : { x: c.x, y: c.y - 24 };
  const anchor = standing ? 'start' : 'middle';
  return (
    <g stroke="currentColor" strokeWidth={2} fill="none">
      <line x1={a.x} y1={a.y} x2={c.x - u.x * half} y2={c.y - u.y * half} />
      <line x1={b.x} y1={b.y} x2={c.x + u.x * half} y2={c.y + u.y * half} />
      {component.type === 'resistor' && (
        <rect
          x={-half}
          y={-7}
          width={half * 2}
          height={14}
          transform={`translate(${c.x} ${c.y}) rotate(${angle})`}
        />
      )}
      {diode && (
        // The triangle points from the anode to the cathode, and the bar is the cathode.
        <g transform={`translate(${c.x} ${c.y}) rotate(${angle})`}>
          <polygon points="-8,-9 -8,9 8,0" />
          <line x1={8} y1={-9} x2={8} y2={9} />
        </g>
      )}
      {component.type === 'dc_voltage' && (
        <>
          <circle cx={c.x} cy={c.y} r={half} />
          <text
            x={c.x - u.x * 7}
            y={c.y - u.y * 7 + 4}
            fontSize={12}
            textAnchor="middle"
            fill="currentColor"
            stroke="none"
          >
            +
          </text>
          <text
            x={c.x + u.x * 7}
            y={c.y + u.y * 7 + 4}
            fontSize={12}
            textAnchor="middle"
            fill="currentColor"
            stroke="none"
          >
            −
          </text>
        </>
      )}
      <text
        x={label.x}
        y={label.y - 4}
        fontSize={13}
        textAnchor={anchor}
        fill="currentColor"
        stroke="none"
      >
        {component.ref}
      </text>
      <text
        x={label.x}
        y={label.y + 11}
        fontSize={11}
        textAnchor={anchor}
        fill="currentColor"
        stroke="none"
      >
        {valueText(component)}
      </text>
    </g>
  );
}

export function DiagramSvg({ doc, title }: { doc: SchematicDocument; title: string }) {
  const parts = Object.values(doc.components);
  const lines = Object.values(doc.wires)
    .map((w) => wirePolyline(doc, w))
    .filter((p): p is Point[] => p !== undefined);
  const points = [
    ...lines.flat(),
    ...Object.values(doc.junctions).map((j) => j.position),
    ...parts.map((c) => c.position),
  ];
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs) - 60;
  const y = Math.min(...ys) - 40;
  const w = Math.max(...xs) - x + 80;
  const h = Math.max(...ys) - y + 60;
  return (
    <svg
      role="img"
      aria-label={title}
      viewBox={`${x} ${y} ${w} ${h}`}
      width="100%"
      style={{ maxWidth: `${Math.round(w * 1.1)}px`, color: 'currentColor' }}
    >
      <g stroke="currentColor" strokeWidth={2} fill="none" strokeLinejoin="round">
        {lines.map((line, i) => (
          <polyline key={i} points={line.map((p) => `${p.x},${p.y}`).join(' ')} />
        ))}
      </g>
      {Object.values(doc.junctions).map((j) => (
        <circle key={j.id} cx={j.position.x} cy={j.position.y} r={4} fill="currentColor" />
      ))}
      {parts.map((c) => (
        <Part key={c.id} component={c} doc={doc} />
      ))}
    </svg>
  );
}

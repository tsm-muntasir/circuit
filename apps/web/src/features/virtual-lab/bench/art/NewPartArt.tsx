import { PITCH, objectDef } from '@eee/lab-core';
import type { ParamValue } from '@eee/lab-core';

/*
 * The drawings of the parts of the component library, in millimetres, centred on the part's origin like the older ones in
 * PartArt.tsx. They are pictures of components, not interface text: what is printed on a package is part of the picture,
 * so this file is not in the i18n ratchet. Parts that show a state (a relay's armature, a display's segments, a probe's
 * lamp) draw it from what the solved bench says, the way the LED does.
 */

const LEAD = '#b9bcc2';
const lead = (x: number, y1: number, y2: number, key?: string) => (
  <line
    key={key}
    x1={x}
    x2={x}
    y1={y1}
    y2={y2}
    stroke={LEAD}
    strokeWidth={0.5}
    strokeLinecap="round"
  />
);
const BODY = '#222';
const EDGE = '#000';

export function Rheostat() {
  return (
    <g>
      {[-PITCH / 2, PITCH / 2].map((x) => lead(x, 2, 5, String(x)))}
      <rect
        x={-4.75}
        y={-5}
        width={9.5}
        height={7.6}
        rx={0.6}
        fill="#c0392b"
        stroke="#7d1d1d"
        strokeWidth={0.2}
      />
      <circle cx={0} cy={-1.2} r={2.6} fill="#d0d3d8" stroke="#8a8d91" strokeWidth={0.2} />
      <line x1={-1.6} x2={1.6} y1={-1.2} y2={-1.2} stroke="#555" strokeWidth={0.5} />
    </g>
  );
}

export function Transformer() {
  return (
    <g>
      {[-PITCH, PITCH].flatMap((x) =>
        [-1.5 * PITCH, 1.5 * PITCH].map((y) => (
          <rect key={`${x}${y}`} x={x - 0.3} y={y - 0.8} width={0.6} height={1.6} fill={LEAD} />
        )),
      )}
      <rect
        x={-8}
        y={-6.5}
        width={16}
        height={13}
        rx={0.8}
        fill="#2c3e50"
        stroke={EDGE}
        strokeWidth={0.2}
      />
      {/* The two windings and the core between them. */}
      <path
        d="M-4 -3.2 q1 -1.4 2 0 q1 -1.4 2 0 q1 -1.4 2 0 q1 -1.4 2 0"
        fill="none"
        stroke="#d8b46a"
        strokeWidth={0.5}
      />
      <path
        d="M-4 3.2 q1 1.4 2 0 q1 1.4 2 0 q1 1.4 2 0 q1 1.4 2 0"
        fill="none"
        stroke="#d8b46a"
        strokeWidth={0.5}
      />
      <line x1={-4.5} x2={4.5} y1={-0.4} y2={-0.4} stroke="#aab" strokeWidth={0.4} />
      <line x1={-4.5} x2={4.5} y1={0.4} y2={0.4} stroke="#aab" strokeWidth={0.4} />
      <circle cx={-6.3} cy={-4.8} r={0.5} fill="#eee" />
      <circle cx={-6.3} cy={4.8} r={0.5} fill="#eee" />
    </g>
  );
}

/** The transformer with a centre tap: one primary above, two halves of the secondary below, and the third lead of the bottom row. */
export function TransformerCt() {
  return (
    <g>
      {[-PITCH, PITCH].map((x) => (
        <rect
          key={`p${x}`}
          x={x - 0.3}
          y={-1.5 * PITCH - 0.8}
          width={0.6}
          height={1.6}
          fill={LEAD}
        />
      ))}
      {[-PITCH, 0, PITCH].map((x) => (
        <rect
          key={`s${x}`}
          x={x - 0.3}
          y={1.5 * PITCH - 0.8}
          width={0.6}
          height={1.6}
          fill={LEAD}
        />
      ))}
      <rect
        x={-9}
        y={-6.5}
        width={18}
        height={13}
        rx={0.8}
        fill="#2c3e50"
        stroke={EDGE}
        strokeWidth={0.2}
      />
      <path
        d="M-4 -3.2 q1 -1.4 2 0 q1 -1.4 2 0 q1 -1.4 2 0 q1 -1.4 2 0"
        fill="none"
        stroke="#d8b46a"
        strokeWidth={0.5}
      />
      <path
        d="M-5 3.2 q1 1.4 2 0 q1 1.4 2 0 q1 1.4 2 0 q1 1.4 2 0 q1 1.4 2 0"
        fill="none"
        stroke="#d8b46a"
        strokeWidth={0.5}
      />
      <line x1={-4.5} x2={4.5} y1={-0.4} y2={-0.4} stroke="#aab" strokeWidth={0.4} />
      <line x1={-4.5} x2={4.5} y1={0.4} y2={0.4} stroke="#aab" strokeWidth={0.4} />
      <circle cx={-7.3} cy={-4.8} r={0.5} fill="#eee" />
      <circle cx={-7.3} cy={4.8} r={0.5} fill="#eee" />
    </g>
  );
}

export function Fuse() {
  return (
    <g>
      <line
        x1={-2 * PITCH}
        x2={2 * PITCH}
        y1={0}
        y2={0}
        stroke={LEAD}
        strokeWidth={0.5}
        strokeLinecap="round"
      />
      <rect
        x={-5}
        y={-1.8}
        width={10}
        height={3.6}
        rx={1.2}
        fill="#e9eef2"
        fillOpacity={0.8}
        stroke="#7a8691"
        strokeWidth={0.25}
      />
      <rect x={-5.6} y={-1.9} width={1.4} height={3.8} fill="#b9bcc2" />
      <rect x={4.2} y={-1.9} width={1.4} height={3.8} fill="#b9bcc2" />
      <path
        d="M-3.6 0 q1.2 -1.4 2.4 0 t2.4 0 t2.4 0"
        fill="none"
        stroke="#555"
        strokeWidth={0.25}
      />
    </g>
  );
}

export function Relay({ params }: { params: Record<string, ParamValue> }) {
  const pulled = params['state'] === 1;
  return (
    <g>
      {objectDef('relay')!.terminals.map((t) => (
        <rect
          key={t.name}
          x={t.at.x - 0.3}
          y={t.at.y > 0 ? 3.2 : -4.8}
          width={0.6}
          height={1.6}
          fill={LEAD}
        />
      ))}
      <rect
        x={-9.5}
        y={-7.75}
        width={19}
        height={15.5}
        rx={0.8}
        fill="#2b6cb0"
        stroke="#173e69"
        strokeWidth={0.25}
      />
      <rect
        x={-8}
        y={-1}
        width={6}
        height={4.5}
        fill="#1b4a7c"
        stroke="#0e2d4d"
        strokeWidth={0.2}
      />
      <text x={5} y={2} fontSize={1.5} textAnchor="middle" fill="#dbe9f6">
        {String(params['coil'] ?? '5V')}
      </text>
      {/* The armature, drawn where it is. */}
      <line
        x1={-5.08}
        x2={pulled ? 0 : 5.08}
        y1={-4.2}
        y2={-4.2}
        stroke="#f0c419"
        strokeWidth={0.6}
      />
      <circle cx={pulled ? 0 : 5.08} cy={-4.2} r={0.8} fill={pulled ? '#3fb950' : '#8a8d91'} />
    </g>
  );
}

export function Photodiode() {
  return (
    <g>
      {lead(-PITCH / 2, 0.5, 3.5, 'a')}
      {lead(PITCH / 2, 0.5, 3.5, 'k')}
      <rect
        x={-2.7}
        y={-3.5}
        width={5.4}
        height={4}
        rx={0.4}
        fill="#222d3a"
        stroke="#000"
        strokeWidth={0.2}
      />
      <rect
        x={-1.7}
        y={-2.6}
        width={3.4}
        height={2.2}
        fill="#7aa0c8"
        stroke="#40526a"
        strokeWidth={0.2}
      />
      <path
        d="M-4.4 -4.4 l1.6 1.6 m-0.6 -0.4 l0.6 0.8"
        stroke="#f0c419"
        strokeWidth={0.3}
        fill="none"
      />
    </g>
  );
}

export function Bridge() {
  return (
    <g>
      {[-1.5, -0.5, 0.5, 1.5].map((n) => lead(n * PITCH, 0, 1.6, String(n)))}
      <rect
        x={-6}
        y={-4.5}
        width={12}
        height={5}
        rx={0.5}
        fill={BODY}
        stroke={EDGE}
        strokeWidth={0.2}
      />
      <g fontSize={1.8} textAnchor="middle" fill="#ddd">
        <text x={-1.5 * PITCH} y={-1.4}>
          ~
        </text>
        <text x={-0.5 * PITCH} y={-1.4}>
          +
        </text>
        <text x={0.5 * PITCH} y={-1.4}>
          ~
        </text>
        <text x={1.5 * PITCH} y={-1.4}>
          -
        </text>
      </g>
    </g>
  );
}

/** A three-lead small-signal package with a label: the 2N5060 thyristor and the BS250. */
export function LabelledTransistor({ label }: { label: string }) {
  return (
    <g>
      {[-PITCH, 0, PITCH].map((x) => lead(x, 0, 3, String(x)))}
      <path
        d="M-2.6 0.6 V-1.6 A2.6 2.6 0 0 1 2.6 -1.6 V0.6 Z"
        transform="translate(0 -1.4)"
        fill="#262626"
        stroke={EDGE}
        strokeWidth={0.2}
      />
      <text x={0} y={-1.6} fontSize={1.3} textAnchor="middle" fill="#ddd">
        {label}
      </text>
    </g>
  );
}

/** A TO-220 package with a label: the TRIAC and the negative regulators. */
export function To220({ label }: { label: string }) {
  return (
    <g>
      {[-PITCH, 0, PITCH].map((x) => lead(x, 0, 3, String(x)))}
      <rect
        x={-3.2}
        y={-6.2}
        width={6.4}
        height={2}
        fill="#9a9a9a"
        stroke={EDGE}
        strokeWidth={0.2}
      />
      <rect
        x={-3.2}
        y={-4.2}
        width={6.4}
        height={4.6}
        fill={BODY}
        stroke={EDGE}
        strokeWidth={0.2}
      />
      <text x={0} y={-1.6} fontSize={1.5} textAnchor="middle" fill="#ddd">
        {label}
      </text>
    </g>
  );
}

/** The packages with many pins: a DIP with its notch and the pins at the terminals the catalogue gives. */
export function Package({ type, label }: { type: string; label: string }) {
  const def = objectDef(type)!;
  return (
    <g>
      <rect
        x={-def.size.w / 2 + 0.2}
        y={-3.2}
        width={def.size.w - 0.4}
        height={6.4}
        rx={0.4}
        fill={BODY}
        stroke={EDGE}
        strokeWidth={0.2}
      />
      <path
        d={`M${-def.size.w / 2 + 0.2} -0.9 A0.9 0.9 0 0 1 ${-def.size.w / 2 + 0.2} 0.9`}
        fill="#555"
      />
      <circle cx={-def.size.w / 2 + 1.5} cy={2} r={0.4} fill="#777" />
      <text x={1} y={0.7} fontSize={2} textAnchor="middle" fill="#ddd">
        {label}
      </text>
      {def.terminals.map((t) => (
        <rect
          key={t.name}
          x={t.at.x - 0.3}
          y={t.at.y > 0 ? 2.9 : -4.4}
          width={0.6}
          height={1.5}
          fill={LEAD}
        />
      ))}
    </g>
  );
}

export function SlideSwitch({ params }: { params: Record<string, ParamValue> }) {
  const onB = params['throw'] === 'B';
  return (
    <g>
      {[-PITCH, 0, PITCH].map((x) => lead(x, 3, 4, String(x)))}
      <rect
        x={-6}
        y={-3}
        width={12}
        height={6.4}
        rx={0.6}
        fill="#2b2b2b"
        stroke={EDGE}
        strokeWidth={0.2}
      />
      <rect
        x={onB ? 1.2 : -4.2}
        y={-5.6}
        width={3}
        height={3.2}
        rx={0.5}
        fill="#c8ccd2"
        stroke="#666"
        strokeWidth={0.2}
      />
    </g>
  );
}

const SEGMENT_SHAPES: Record<string, string> = {
  A: 'M-2.6 -6.6 H2.6 L1.8 -5.6 H-1.8 Z',
  B: 'M2.9 -6.3 L3.4 -5.8 V-1.2 L2.6 -0.6 L2 -1.2 V-5.3 Z',
  C: 'M2.9 6.3 L3.4 5.8 V1.2 L2.6 0.6 L2 1.2 V5.3 Z',
  D: 'M-2.6 6.6 H2.6 L1.8 5.6 H-1.8 Z',
  E: 'M-2.9 6.3 L-3.4 5.8 V1.2 L-2.6 0.6 L-2 1.2 V5.3 Z',
  F: 'M-2.9 -6.3 L-3.4 -5.8 V-1.2 L-2.6 -0.6 L-2 -1.2 V-5.3 Z',
  G: 'M-2.4 0 L-1.6 -0.8 H1.6 L2.4 0 L1.6 0.8 H-1.6 Z',
};

const SEGMENT_COLOUR: Record<string, string> = {
  red: '#ff3b30',
  green: '#3fe35d',
  yellow: '#ffd60a',
};

export function SevenSegment({
  params,
  segments,
}: {
  params: Record<string, ParamValue>;
  segments: Record<string, number>;
}) {
  const def = objectDef('seven-segment')!;
  const colour = SEGMENT_COLOUR[String(params['colour'])] ?? SEGMENT_COLOUR['red']!;
  // A segment is lit from its current against about 10 mA, which is bright enough.
  const lit = (name: string): number => Math.min(1, Math.max(0, (segments[name] ?? 0) / 0.01));
  return (
    <g>
      {def.terminals.map((t) => (
        <rect
          key={t.name}
          x={t.at.x - 0.3}
          y={t.at.y > 0 ? 7.6 : -9.4}
          width={0.6}
          height={1.8}
          fill={LEAD}
        />
      ))}
      <rect
        x={-6.35}
        y={-9.5}
        width={12.7}
        height={19}
        rx={0.8}
        fill="#1a1a1a"
        stroke={EDGE}
        strokeWidth={0.25}
      />
      {Object.entries(SEGMENT_SHAPES).map(([name, d]) => (
        <path
          key={name}
          d={d}
          fill={lit(name) > 0.02 ? colour : '#4a2323'}
          fillOpacity={lit(name) > 0.02 ? 0.35 + 0.65 * lit(name) : 1}
          data-segment={name}
        />
      ))}
      <circle
        cx={4.4}
        cy={6.4}
        r={0.7}
        fill={lit('DP') > 0.02 ? colour : '#4a2323'}
        fillOpacity={lit('DP') > 0.02 ? 0.35 + 0.65 * lit('DP') : 1}
        data-segment="DP"
      />
    </g>
  );
}

const PROBE_LAMP: Record<string, string> = {
  high: '#ff3b30',
  low: '#3fe35d',
  undefined: '#ffd60a',
  open: '#6b7075',
  off: '#2a2d31',
};

export function LogicProbe({ state }: { state: string }) {
  return (
    <g>
      {[-PITCH, 0, PITCH].map((x) => lead(x, 0, 3, String(x)))}
      <path d="M-2.5 -7 L2.5 -7 L1.4 0.6 H-1.4 Z" fill="#d8dce0" stroke="#666" strokeWidth={0.2} />
      <rect
        x={-4}
        y={-14}
        width={8}
        height={7}
        rx={1}
        fill="#2d3748"
        stroke={EDGE}
        strokeWidth={0.2}
      />
      <circle
        cx={0}
        cy={-10.5}
        r={2.2}
        fill={PROBE_LAMP[state] ?? PROBE_LAMP['off']!}
        stroke="#000"
        strokeWidth={0.2}
        data-probe={state}
      />
    </g>
  );
}

export function ClockSource({ params }: { params: Record<string, ParamValue> }) {
  const high = params['level'] === true;
  return (
    <g>
      {[-PITCH / 2, PITCH / 2].map((x) => lead(x, 1, 3, String(x)))}
      <rect
        x={-6}
        y={-4}
        width={12}
        height={5.4}
        rx={0.6}
        fill="#274b6d"
        stroke="#14283b"
        strokeWidth={0.2}
      />
      <path
        d="M-4.5 -0.4 V-2.6 H-2.5 V-0.4 H-0.5 V-2.6 H1.5 V-0.4 H3.5 V-2.6 H4.5"
        fill="none"
        stroke="#7fe3f5"
        strokeWidth={0.35}
      />
      <circle cx={4.6} cy={0.4} r={0.6} fill={high ? '#3fe35d' : '#4a5560'} />
    </g>
  );
}

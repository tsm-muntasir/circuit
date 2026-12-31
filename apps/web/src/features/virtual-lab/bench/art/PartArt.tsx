import { PITCH, objectDef, resistorBands } from '@eee/lab-core';
import type { BandColour, ParamValue } from '@eee/lab-core';
import { memo } from 'react';
import {
  Bridge,
  ClockSource,
  Fuse,
  LabelledTransistor,
  LogicProbe,
  Package,
  Photodiode,
  Relay,
  Rheostat,
  SevenSegment,
  SlideSwitch,
  To220,
  Transformer,
  TransformerCt,
} from './NewPartArt';

/*
 * The drawings of the parts, in millimetres, centred on the part's origin and drawn from its values: a resistor's
 * bands follow its resistance, an LED takes its colour. These are pictures of components, not interface text, so this
 * file is not in the i18n ratchet.
 */

const BAND: Record<BandColour, string> = {
  black: '#1b1b1b',
  brown: '#7b4a24',
  red: '#c0392b',
  orange: '#e67e22',
  yellow: '#f1c40f',
  green: '#2e8b57',
  blue: '#2c6fbb',
  violet: '#7d3c98',
  grey: '#8a8d91',
  white: '#f2f2f2',
  gold: '#c9a227',
  silver: '#b8bcc2',
};

const LED_COLOUR: Record<string, string> = {
  red: '#e03b3b',
  green: '#3fb950',
  yellow: '#f0c419',
  blue: '#3b82f6',
  white: '#f1f5f9',
};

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

function Resistor({ params }: { params: Record<string, ParamValue> }) {
  const bands = resistorBands(Number(params['resistance']), Number(params['tolerance']));
  const xs =
    bands.length === 5
      ? [-2.3, -1.45, -0.6, 0.7, 2.1]
      : bands.length === 4
        ? [-2.2, -1.2, -0.2, 2.1]
        : [-2.2, -1.2, -0.2];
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
        x={-3.15}
        y={-1.2}
        width={6.3}
        height={2.4}
        rx={1}
        fill="#d8c9a3"
        stroke="#a89972"
        strokeWidth={0.15}
      />
      {bands.map((c, i) => (
        <rect key={i} x={xs[i]! - 0.28} y={-1.2} width={0.56} height={2.4} fill={BAND[c]} />
      ))}
    </g>
  );
}

function Potentiometer() {
  return (
    <g>
      {[-PITCH, 0, PITCH].map((x) => lead(x, 2, 5, String(x)))}
      <rect
        x={-4.75}
        y={-5}
        width={9.5}
        height={7.6}
        rx={0.6}
        fill="#2c6fbb"
        stroke="#1d4a80"
        strokeWidth={0.2}
      />
      <circle cx={0} cy={-1.2} r={2.6} fill="#d0d3d8" stroke="#8a8d91" strokeWidth={0.2} />
      <line x1={-1.6} x2={1.6} y1={-1.2} y2={-1.2} stroke="#555" strokeWidth={0.5} />
    </g>
  );
}

function Capacitor() {
  return (
    <g>
      {lead(-PITCH / 2, 0.5, 3.5, 'a')}
      {lead(PITCH / 2, 0.5, 3.5, 'b')}
      <circle cx={0} cy={-0.8} r={2.7} fill="#e3a72f" stroke="#a97812" strokeWidth={0.2} />
    </g>
  );
}

function Electrolytic() {
  return (
    <g>
      {lead(-PITCH / 2, 2, 5.5, 'a')}
      {lead(PITCH / 2, 2, 5.5, 'b')}
      <rect
        x={-3.15}
        y={-6.2}
        width={6.3}
        height={9.6}
        rx={0.8}
        fill="#23405f"
        stroke="#12263a"
        strokeWidth={0.2}
      />
      <rect x={-3.15} y={-6.2} width={1.4} height={9.6} fill="#c6ced6" />
      <ellipse cx={0} cy={-6.2} rx={3.15} ry={0.7} fill="#3a5f86" />
    </g>
  );
}

function Inductor() {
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
        x={-4.5}
        y={-2.2}
        width={9}
        height={4.4}
        rx={1.8}
        fill="#7a5a3a"
        stroke="#4d3822"
        strokeWidth={0.2}
      />
      {[-2.6, -1.3, 0, 1.3, 2.6].map((x) => (
        <line key={x} x1={x} x2={x} y1={-2.2} y2={2.2} stroke="#b88a5a" strokeWidth={0.35} />
      ))}
    </g>
  );
}

function Led({ params, level }: { params: Record<string, ParamValue>; level: number }) {
  const colour = LED_COLOUR[String(params['colour'])] ?? LED_COLOUR['red']!;
  return (
    <g>
      {lead(-PITCH / 2, 1, 4, 'a')}
      {lead(PITCH / 2, 1, 3.4, 'k')}
      <path
        d="M-2.9 1.6 V-1.6 A2.9 2.9 0 0 1 2.9 -1.6 V1.6 Z"
        transform="translate(0 -1.9)"
        fill={colour}
        fillOpacity={0.78}
        stroke="#444"
        strokeWidth={0.2}
      />
      {level > 0.02 && (
        // The light: a halo whose strength follows the current against the rated current.
        <circle
          cx={0}
          cy={-3}
          r={4.2 + 2 * level}
          fill={colour}
          fillOpacity={0.5 * Math.min(1, level)}
        />
      )}
      <rect
        x={-3.4}
        y={-0.4}
        width={6.8}
        height={0.8}
        fill={colour}
        fillOpacity={0.9}
        stroke="#444"
        strokeWidth={0.2}
      />
    </g>
  );
}

/** A diode: a body with a band at the cathode. A Zener has a glass body. */
function Diode({ zener }: { zener: boolean }) {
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
        x={-3.2}
        y={-1.35}
        width={6.4}
        height={2.7}
        rx={0.6}
        fill={zener ? '#c98f4a' : '#222'}
        stroke="#000"
        strokeWidth={0.2}
      />
      <rect x={1.6} y={-1.35} width={0.9} height={2.7} fill="#d8dce0" />
    </g>
  );
}

function Transistor() {
  return (
    <g>
      {[-PITCH, 0, PITCH].map((x) => lead(x, 0, 3, String(x)))}
      <path
        d="M-2.6 0.6 V-1.6 A2.6 2.6 0 0 1 2.6 -1.6 V0.6 Z"
        transform="translate(0 -1.4)"
        fill="#262626"
        stroke="#000"
        strokeWidth={0.2}
      />
    </g>
  );
}

/** A regulator in a TO-220 package: the black body with its metal tab, and the part number printed on it. */
function Regulator({ model }: { model: string }) {
  return (
    <g>
      {[-PITCH, 0, PITCH].map((x) => lead(x, 0, 3, String(x)))}
      <rect
        x={-3.2}
        y={-6.2}
        width={6.4}
        height={2}
        fill="#9a9a9a"
        stroke="#000"
        strokeWidth={0.2}
      />
      <rect
        x={-3.2}
        y={-4.2}
        width={6.4}
        height={4.6}
        fill="#222"
        stroke="#000"
        strokeWidth={0.2}
      />
      <text x={0} y={-1.6} fontSize={1.5} textAnchor="middle" fill="#ddd">
        {model}
      </text>
    </g>
  );
}

function Dip({ type, device }: { type: string; device: string }) {
  const def = objectDef(type)!;
  return (
    <g>
      <rect
        x={-def.size.w / 2 + 0.2}
        y={-3.2}
        width={def.size.w - 0.4}
        height={6.4}
        rx={0.4}
        fill="#222"
        stroke="#000"
        strokeWidth={0.2}
      />
      <path
        d={`M${-def.size.w / 2 + 0.2} -0.9 A0.9 0.9 0 0 1 ${-def.size.w / 2 + 0.2} 0.9`}
        fill="#555"
      />
      <circle cx={-def.size.w / 2 + 1.5} cy={2} r={0.4} fill="#777" />
      {device !== 'generic' && (
        // What is printed on the package: the part number, as it is written on the chip.
        <text x={1} y={0.7} fontSize={2} textAnchor="middle" fill="#ddd">
          {device}
        </text>
      )}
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

function Switch() {
  return (
    <g>
      {lead(-PITCH, 3, 4, 'a')}
      {lead(PITCH, 3, 4, 'b')}
      <rect
        x={-6}
        y={-5}
        width={12}
        height={8.4}
        rx={0.6}
        fill="#2b2b2b"
        stroke="#000"
        strokeWidth={0.2}
      />
      <rect x={-1.2} y={-8.2} width={2.4} height={4} rx={0.6} fill="#c8ccd2" />
    </g>
  );
}

function PushButton() {
  return (
    <g>
      {[-PITCH, PITCH].flatMap((x) =>
        [-1.5 * PITCH, 1.5 * PITCH].map((y) => (
          <rect key={`${x}${y}`} x={x - 0.3} y={y - 0.6} width={0.6} height={1.2} fill={LEAD} />
        )),
      )}
      <rect
        x={-3.2}
        y={-3.2}
        width={6.4}
        height={6.4}
        rx={0.6}
        fill="#3a3d42"
        stroke="#000"
        strokeWidth={0.2}
      />
      <circle cx={0} cy={0} r={1.8} fill="#9aa0a8" stroke="#555" strokeWidth={0.2} />
    </g>
  );
}

function Battery() {
  return (
    <g>
      <rect
        x={-13.25}
        y={-24.25}
        width={26.5}
        height={48.5}
        rx={1.5}
        fill="#1f1f1f"
        stroke="#000"
        strokeWidth={0.3}
      />
      <rect x={-13.25} y={-8} width={26.5} height={20} fill="#c9a227" />
      <circle cx={-6.35} cy={-24.25} r={2.2} fill="#b9bcc2" stroke="#666" strokeWidth={0.2} />
      <path
        d="M3.5 -26.4 h5.7 l1 2.2 -1 2.2 h-5.7 l-1 -2.2 z"
        fill="#b9bcc2"
        stroke="#666"
        strokeWidth={0.2}
      />
    </g>
  );
}

const NONE: Record<string, number> = {};

function PartArtBase({
  type,
  params,
  level = 0,
  segments = NONE,
  probe = 'off',
}: {
  type: string;
  params: Record<string, ParamValue>;
  /** How hard an LED is lit, from 0 to 1 and more: its current against the one it is rated for. */
  level?: number;
  /** The current in each segment of a display, by segment. */
  segments?: Record<string, number>;
  /** What a logic probe shows. */
  probe?: string;
}) {
  switch (type) {
    case 'resistor':
      return <Resistor params={params} />;
    case 'potentiometer':
      return <Potentiometer />;
    case 'capacitor':
      return <Capacitor />;
    case 'capacitor-electrolytic':
      return <Electrolytic />;
    case 'inductor':
      return <Inductor />;
    case 'diode':
      return <Diode zener={false} />;
    case 'zener':
      return <Diode zener />;
    case 'led':
      return <Led params={params} level={level} />;
    case 'transistor-npn':
    case 'transistor-pnp':
    case 'mosfet-n':
      return <Transistor />;
    case 'regulator':
      return <Regulator model={String(params['model'] ?? '7805')} />;
    case 'ic-dip8':
    case 'ic-dip14':
      return <Dip type={type} device={String(params['device'] ?? 'generic')} />;
    case 'switch':
      return <Switch />;
    case 'push-button':
      return <PushButton />;
    case 'battery-9v':
      return <Battery />;
    case 'rheostat':
      return <Rheostat />;
    case 'transformer':
      return <Transformer />;
    case 'transformer-ct':
      return <TransformerCt />;
    case 'fuse':
      return <Fuse />;
    case 'relay':
      return <Relay params={params} />;
    case 'photodiode':
      return <Photodiode />;
    case 'bridge-rectifier':
      return <Bridge />;
    case 'mosfet-p':
      return <LabelledTransistor label={String(params['model'] ?? 'BS250')} />;
    case 'scr':
      return <LabelledTransistor label={String(params['model'] ?? '2N5060')} />;
    case 'triac':
      return <To220 label={String(params['model'] ?? 'BT136')} />;
    case 'regulator-neg':
      return <To220 label={String(params['model'] ?? '7905')} />;
    case 'regulator-adj':
      return <To220 label="LM317" />;
    case 'optocoupler':
      return <Package type={type} label="PC817" />;
    case 'ic-dip16':
      return (
        <Package
          type={type}
          label={
            String(params['device'] ?? 'generic') === 'generic' ? '' : String(params['device'])
          }
        />
      );
    case 'switch-spdt':
      return <SlideSwitch params={params} />;
    case 'seven-segment':
      return <SevenSegment params={params} segments={segments} />;
    case 'logic-probe':
      return <LogicProbe state={probe} />;
    case 'logic-indicator':
      return <Led params={params} level={level} />;
    case 'clock-source':
      return <ClockSource params={params} />;
    default:
      return null;
  }
}

export const PartArt = memo(PartArtBase);

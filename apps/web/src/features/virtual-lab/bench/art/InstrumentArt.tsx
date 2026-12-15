import { objectDef } from '@eee/lab-core';
import { memo } from 'react';
import type { ReactNode } from 'react';

/*
 * Front panels of the bench instruments, drawn to scale (millimetres, centred). In this release the instruments are
 * mock-ups: they show no reading, because no number is shown that the circuit solver did not produce. Silkscreen
 * markings such as COM, V and CH1 are printed on a real instrument in every country, so this file is not in the
 * i18n ratchet. Jack positions come from the catalogue, where the simulation will find them in Phase 4.
 */

const PANEL = '#2b2f36';
const BEZEL = '#14171b';
const MARK = '#cfd5dc';
const LCD = '#a8b79a';
const LCD_INK = '#2d3a2b';

function Jack({ x, y, colour, label }: { x: number; y: number; colour: string; label: string }) {
  return (
    <g>
      <circle cx={x} cy={y} r={4.2} fill={BEZEL} stroke="#777" strokeWidth={0.4} />
      <circle cx={x} cy={y} r={2.6} fill={colour} />
      <circle cx={x} cy={y} r={1} fill={BEZEL} />
      <text x={x} y={y + 9} fontSize={4} fill={MARK} textAnchor="middle" fontFamily="sans-serif">
        {label}
      </text>
    </g>
  );
}

function Knob({ x, y, r = 7 }: { x: number; y: number; r?: number }) {
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill="#3b4048" stroke="#0e1013" strokeWidth={0.6} />
      <circle cx={x} cy={y} r={r * 0.78} fill="#4a5059" />
      <line
        x1={x}
        y1={y}
        x2={x}
        y2={y - r * 0.8}
        stroke="#e8edf2"
        strokeWidth={0.9}
        strokeLinecap="round"
      />
    </g>
  );
}

function Frame({ w, h, children }: { w: number; h: number; children: ReactNode }) {
  return (
    <g>
      <rect
        x={-w / 2}
        y={-h / 2}
        width={w}
        height={h}
        rx={4}
        fill={PANEL}
        stroke="#000"
        strokeWidth={0.8}
      />
      <rect
        x={-w / 2 + 2}
        y={-h / 2 + 2}
        width={w - 4}
        height={h - 4}
        rx={3}
        fill="none"
        stroke="#3d434c"
        strokeWidth={0.5}
      />
      {children}
    </g>
  );
}

function Segments({
  x,
  y,
  w,
  h,
  text,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
}) {
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={1.5}
        fill="#0b0f0c"
        stroke="#000"
        strokeWidth={0.4}
      />
      <text
        x={x + w - 3}
        y={y + h * 0.72}
        fontSize={h * 0.7}
        textAnchor="end"
        fill="#2c5a36"
        fontFamily="monospace"
      >
        {text}
      </text>
    </g>
  );
}

function PowerSupply() {
  const def = objectDef('psu')!;
  const t = (n: string) => def.terminals.find((x) => x.name === n)!.at;
  return (
    <Frame w={def.size.w} h={def.size.h}>
      <text x={-104} y={-38} fontSize={5} fill={MARK} fontFamily="sans-serif">
        DC POWER SUPPLY 0-30 V 0-3 A
      </text>
      <Segments x={-104} y={-32} w={62} h={22} text="--.--" />
      <Segments x={-36} y={-32} w={62} h={22} text="-.---" />
      <text x={-104} y={-6} fontSize={4} fill={MARK} fontFamily="sans-serif">
        V
      </text>
      <text x={-36} y={-6} fontSize={4} fill={MARK} fontFamily="sans-serif">
        A
      </text>
      <Knob x={-84} y={22} />
      <Knob x={-50} y={22} />
      <text x={-84} y={38} fontSize={3.6} fill={MARK} textAnchor="middle" fontFamily="sans-serif">
        VOLTAGE
      </text>
      <text x={-50} y={38} fontSize={3.6} fill={MARK} textAnchor="middle" fontFamily="sans-serif">
        CURRENT LIMIT
      </text>
      <rect
        x={-22}
        y={14}
        width={18}
        height={9}
        rx={1.5}
        fill="#6b2a2a"
        stroke="#000"
        strokeWidth={0.4}
      />
      <text x={-13} y={20.4} fontSize={3.6} fill={MARK} textAnchor="middle" fontFamily="sans-serif">
        OUTPUT
      </text>
      <circle cx={6} cy={18} r={1.8} fill="#264d2b" />
      <circle cx={13} cy={18} r={1.8} fill="#4d3a26" />
      <Jack x={t('EARTH').x} y={t('EARTH').y} colour="#3f8f4f" label="GND" />
      <Jack x={t('POS').x} y={t('POS').y} colour="#c0392b" label="+" />
      <Jack x={t('NEG').x} y={t('NEG').y} colour="#202020" label="−" />
    </Frame>
  );
}

function Multimeter() {
  const def = objectDef('dmm')!;
  const t = (n: string) => def.terminals.find((x) => x.name === n)!.at;
  return (
    <g>
      <rect
        x={-def.size.w / 2}
        y={-def.size.h / 2}
        width={def.size.w}
        height={def.size.h}
        rx={9}
        fill="#e0a812"
        stroke="#000"
        strokeWidth={0.8}
      />
      <rect
        x={-def.size.w / 2 + 5}
        y={-def.size.h / 2 + 5}
        width={def.size.w - 10}
        height={def.size.h - 10}
        rx={6}
        fill="#2a2d33"
      />
      <rect
        x={-34}
        y={-76}
        width={68}
        height={30}
        rx={2}
        fill={LCD}
        stroke="#000"
        strokeWidth={0.6}
      />
      <text x={30} y={-54} fontSize={16} textAnchor="end" fill={LCD_INK} fontFamily="monospace">
        ----
      </text>
      <circle cx={0} cy={-8} r={25} fill="#1b1e22" stroke="#000" strokeWidth={0.6} />
      <circle cx={0} cy={-8} r={13} fill="#444a52" stroke="#000" strokeWidth={0.5} />
      <line
        x1={0}
        y1={-8}
        x2={0}
        y2={-31}
        stroke="#e8edf2"
        strokeWidth={1.4}
        strokeLinecap="round"
      />
      {['V', 'V~', 'Ω', 'A', 'mA', '—'].map((label, i) => {
        const a = (-120 + i * 48) * (Math.PI / 180);
        return (
          <text
            key={label + i}
            x={Math.cos(a) * 34}
            y={-8 + Math.sin(a) * 34 + 1.4}
            fontSize={4.4}
            textAnchor="middle"
            fill={MARK}
            fontFamily="sans-serif"
          >
            {label}
          </text>
        );
      })}
      <Jack x={t('COM').x} y={t('COM').y} colour="#222" label="COM" />
      <Jack x={t('VOHM').x} y={t('VOHM').y} colour="#c0392b" label="VΩ" />
      <Jack x={t('MA').x} y={t('MA').y} colour="#c0392b" label="mA" />
      <Jack x={t('10A').x} y={t('10A').y} colour="#c0392b" label="10A" />
    </g>
  );
}

function Oscilloscope() {
  const def = objectDef('scope')!;
  const t = (n: string) => def.terminals.find((x) => x.name === n)!.at;
  const sx = -134;
  const sy = -66;
  const cell = 12;
  return (
    <Frame w={def.size.w} h={def.size.h}>
      <rect
        x={sx}
        y={sy}
        width={cell * 10}
        height={cell * 8}
        fill="#0a1510"
        stroke="#000"
        strokeWidth={0.8}
      />
      {Array.from({ length: 11 }, (_, i) => (
        <line
          key={`v${i}`}
          x1={sx + i * cell}
          x2={sx + i * cell}
          y1={sy}
          y2={sy + cell * 8}
          stroke="#1f3a2b"
          strokeWidth={0.3}
        />
      ))}
      {Array.from({ length: 9 }, (_, i) => (
        <line
          key={`h${i}`}
          x1={sx}
          x2={sx + cell * 10}
          y1={sy + i * cell}
          y2={sy + i * cell}
          stroke="#1f3a2b"
          strokeWidth={0.3}
        />
      ))}
      <line
        x1={sx}
        x2={sx + cell * 10}
        y1={sy + cell * 4}
        y2={sy + cell * 4}
        stroke="#2e5a43"
        strokeWidth={0.5}
      />
      <Knob x={52} y={-44} r={9} />
      <Knob x={86} y={-44} r={9} />
      <Knob x={120} y={-44} r={9} />
      <Knob x={52} y={-12} r={7} />
      <Knob x={86} y={-12} r={7} />
      <Jack x={t('EXT').x} y={t('EXT').y} colour="#9aa0a8" label="EXT" />
      <Jack x={t('CH1').x} y={t('CH1').y} colour="#e6d62a" label="CH1" />
      <Jack x={t('CH2').x} y={t('CH2').y} colour="#35c0e6" label="CH2" />
    </Frame>
  );
}

function FunctionGenerator() {
  const def = objectDef('fgen')!;
  const t = (n: string) => def.terminals.find((x) => x.name === n)!.at;
  return (
    <Frame w={def.size.w} h={def.size.h}>
      <Segments x={-114} y={-40} w={96} h={24} text="------" />
      {['~', '⊓', '△', '◿', '⊔'].map((glyph, i) => (
        <g key={glyph}>
          <rect
            x={-114 + i * 19}
            y={-8}
            width={16}
            height={9}
            rx={1.5}
            fill="#3a3f47"
            stroke="#000"
            strokeWidth={0.4}
          />
          <text
            x={-106 + i * 19}
            y={-1.4}
            fontSize={5}
            textAnchor="middle"
            fill={MARK}
            fontFamily="sans-serif"
          >
            {glyph}
          </text>
        </g>
      ))}
      <Knob x={-70} y={30} r={9} />
      <Knob x={-30} y={30} r={7} />
      <Knob x={0} y={30} r={7} />
      <Jack x={t('SYNC').x} y={t('SYNC').y} colour="#9aa0a8" label="SYNC" />
      <Jack x={t('OUT').x} y={t('OUT').y} colour="#e6d62a" label="OUT" />
    </Frame>
  );
}

function InstrumentArtBase({ type }: { type: string }) {
  switch (type) {
    case 'psu':
      return <PowerSupply />;
    case 'dmm':
      return <Multimeter />;
    case 'scope':
      return <Oscilloscope />;
    case 'fgen':
      return <FunctionGenerator />;
    default:
      return null;
  }
}

export const InstrumentArt = memo(InstrumentArtBase);

import { ANALOG_MODEL, DMM_MODES, analogScale, objectDef, scopePanel } from '@eee/lab-core';
import type {
  AnalogDisplay,
  AnalyzerDisplay,
  LcrDisplay,
  DmmDisplay,
  FgenDisplay,
  InstrumentDisplay,
  MainsDisplay,
  PlacedInstrument,
  PsuDisplay,
  ScopeDisplay,
} from '@eee/lab-core';
import { memo, useId } from 'react';
import type { ReactNode } from 'react';
import { AnalyzerLanes } from '../../panels/AnalyzerScreen';
import { ScopeLayers } from '../../panels/ScopeScreen';

/*
 * Front panels of the bench instruments, drawn to scale (millimetres, centred). The supply and the multimeter show
 * what the circuit solver produced for them: a number is on a display only if it came from a solution. The scope draws
 * the solved traces, and the generator shows its settings. Silkscreen markings such as COM, V and CH1 are printed on a
 * real instrument in every country, so this file is not in the i18n ratchet. Jack positions come from the catalogue.
 */

const PANEL = '#2b2f36';
const BEZEL = '#14171b';
const MARK = '#cfd5dc';
const LCD = '#a8b79a';
const LCD_INK = '#2d3a2b';

function Jack({
  x,
  y,
  colour,
  label,
  name,
}: {
  x: number;
  y: number;
  colour: string;
  label: string;
  /** The name of the socket in the file, which a test can find it by. */
  name: string;
}) {
  return (
    <g data-jack={name}>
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
  dim = false,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  /** Shown but not live: the supply is on with its output off, and these are only the settings. */
  dim?: boolean;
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
        fill={dim ? '#1d3a24' : '#5fd37c'}
        fontFamily="monospace"
      >
        {text}
      </text>
    </g>
  );
}

/** The mark on a display whose number did not pass the solver's own checks (docs/virtual-lab/04 section 8.1). */
function Unverified({ x, y }: { x: number; y: number }) {
  return (
    <text x={x} y={y} fontSize={6} fontWeight="bold" fill="#e5534b" fontFamily="sans-serif">
      !
    </text>
  );
}

function PowerSupply({ display }: { display?: PsuDisplay | undefined }) {
  const def = objectDef('psu')!;
  const lit = display?.powered === true;
  const dim = display !== undefined && !lit;
  const t = (n: string) => def.terminals.find((x) => x.name === n)!.at;
  return (
    <Frame w={def.size.w} h={def.size.h}>
      <text x={-104} y={-38} fontSize={5} fill={MARK} fontFamily="sans-serif">
        DC POWER SUPPLY 0-30 V 0-3 A
      </text>
      <Segments
        x={-104}
        y={-32}
        w={62}
        h={22}
        text={display === undefined ? '--.--' : display.voltsText}
        dim={dim || display?.preset === true}
      />
      <Segments
        x={-36}
        y={-32}
        w={62}
        h={22}
        text={display === undefined ? '-.---' : display.ampsText}
        dim={dim || display?.preset === true}
      />
      {display?.unverified === true && <Unverified x={-98} y={-28} />}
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
        fill={display?.outputOn === true ? '#c0392b' : '#6b2a2a'}
        stroke="#000"
        strokeWidth={0.4}
      />
      <text x={-13} y={20.4} fontSize={3.6} fill={MARK} textAnchor="middle" fontFamily="sans-serif">
        OUTPUT
      </text>
      <circle cx={6} cy={18} r={1.8} fill={display?.mode === 'CV' ? '#3fb950' : '#264d2b'} />
      <circle cx={13} cy={18} r={1.8} fill={display?.mode === 'CC' ? '#e5534b' : '#4d3a26'} />
      <text x={6} y={25} fontSize={3} textAnchor="middle" fill={MARK} fontFamily="sans-serif">
        CV
      </text>
      <text x={13} y={25} fontSize={3} textAnchor="middle" fill={MARK} fontFamily="sans-serif">
        CC
      </text>
      <Jack name="EARTH" x={t('EARTH').x} y={t('EARTH').y} colour="#3f8f4f" label="GND" />
      <Jack name="POS" x={t('POS').x} y={t('POS').y} colour="#c0392b" label="+" />
      <Jack name="NEG" x={t('NEG').x} y={t('NEG').y} colour="#202020" label="−" />
    </Frame>
  );
}

function Multimeter({ display }: { display?: DmmDisplay | undefined }) {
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
        {display === undefined ? '----' : display.text}
      </text>
      {display !== undefined && display.unit !== '' && (
        <text x={-30} y={-50} fontSize={5.5} fill={LCD_INK} fontFamily="monospace">
          {display.unit}
        </text>
      )}
      {display?.auto === true && display.state === 'ok' && (
        <text x={-30} y={-70} fontSize={4} fill={LCD_INK} fontFamily="monospace">
          AUTO
        </text>
      )}
      {display?.beep === true && (
        <text x={30} y={-70} fontSize={5} textAnchor="end" fill={LCD_INK} fontFamily="monospace">
          •))
        </text>
      )}
      {display?.unverified === true && <Unverified x={26} y={-47} />}
      {(display?.fuseMa === 'blown' || display?.fuseA === 'blown') && (
        <text x={-30} y={-60} fontSize={4} fill="#8a1c14" fontFamily="monospace">
          FUSE
        </text>
      )}
      <circle cx={0} cy={-8} r={25} fill="#1b1e22" stroke="#000" strokeWidth={0.6} />
      <circle cx={0} cy={-8} r={13} fill="#444a52" stroke="#000" strokeWidth={0.5} />
      {(() => {
        const index = Math.max(0, DMM_MODES.indexOf(display?.mode ?? 'vdc'));
        const a = (-120 + index * (240 / (DMM_MODES.length - 1))) * (Math.PI / 180);
        return (
          <line
            x1={0}
            y1={-8}
            x2={Math.cos(a) * 23}
            y2={-8 + Math.sin(a) * 23}
            stroke="#e8edf2"
            strokeWidth={1.4}
            strokeLinecap="round"
          />
        );
      })()}
      {['OFF', 'V', 'V~', 'mA', 'mA~', 'A', 'A~', 'Ω', '•))', '▷|'].map((label, i) => {
        const a = (-120 + i * (240 / (DMM_MODES.length - 1))) * (Math.PI / 180);
        return (
          <text
            key={label + i}
            x={Math.cos(a) * 34}
            y={-8 + Math.sin(a) * 34 + 1.4}
            fontSize={3.8}
            textAnchor="middle"
            fill={MARK}
            fontFamily="sans-serif"
          >
            {label}
          </text>
        );
      })}
      <Jack name="COM" x={t('COM').x} y={t('COM').y} colour="#222" label="COM" />
      <Jack name="VOHM" x={t('VOHM').x} y={t('VOHM').y} colour="#c0392b" label="VΩ" />
      <Jack name="MA" x={t('MA').x} y={t('MA').y} colour="#c0392b" label="mA" />
      <Jack name="10A" x={t('10A').x} y={t('10A').y} colour="#c0392b" label="10A" />
    </g>
  );
}

function Oscilloscope({
  display,
  instrument,
}: {
  display?: ScopeDisplay | undefined;
  instrument?: PlacedInstrument | undefined;
}) {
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
      {display !== undefined && instrument !== undefined && (
        // A box of ten by eight divisions, which clips what runs off the screen.
        <svg x={sx} y={sy} width={cell * 10} height={cell * 8} viewBox="0 0 10 8">
          <ScopeLayers display={display} panel={scopePanel(instrument)} />
        </svg>
      )}
      <Knob x={52} y={-44} r={9} />
      <Knob x={86} y={-44} r={9} />
      <Knob x={120} y={-44} r={9} />
      <Knob x={52} y={-12} r={7} />
      <Knob x={86} y={-12} r={7} />
      <Jack name="CH1" x={t('CH1').x} y={t('CH1').y} colour="#e6d62a" label="CH1" />
      <Jack name="CH1G" x={t('CH1G').x} y={t('CH1G').y} colour="#3f8f4f" label="GND" />
      <Jack name="CH2" x={t('CH2').x} y={t('CH2').y} colour="#35c0e6" label="CH2" />
      <Jack name="CH2G" x={t('CH2G').x} y={t('CH2G').y} colour="#3f8f4f" label="GND" />
    </Frame>
  );
}

const SHAPE_GLYPH = ['sine', 'square', 'triangle', 'sawtooth', 'pulse'] as const;

function FunctionGenerator({ display }: { display?: FgenDisplay | undefined }) {
  const def = objectDef('fgen')!;
  const t = (n: string) => def.terminals.find((x) => x.name === n)!.at;
  const hz = display === undefined ? undefined : display.frequency;
  const text =
    hz === undefined
      ? '------'
      : hz >= 1e6
        ? `${(hz / 1e6).toFixed(3)}M`
        : hz >= 1e3
          ? `${(hz / 1e3).toFixed(3)}k`
          : hz.toFixed(2);
  return (
    <Frame w={def.size.w} h={def.size.h}>
      <Segments x={-114} y={-40} w={96} h={24} text={text} dim={display?.output !== true} />
      {['~', '⊓', '△', '◿', '⊔'].map((glyph, i) => (
        <g key={glyph}>
          <rect
            x={-114 + i * 19}
            y={-8}
            width={16}
            height={9}
            rx={1.5}
            fill={display?.shape === SHAPE_GLYPH[i] ? '#5a6572' : '#3a3f47'}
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
      <circle
        cx={-14}
        cy={-3.5}
        r={2}
        fill={display?.output === true ? '#3fb950' : '#264d2b'}
        stroke="#000"
        strokeWidth={0.3}
      />
      <Knob x={-70} y={30} r={9} />
      <Knob x={-30} y={30} r={7} />
      <Knob x={0} y={30} r={7} />
      <Jack name="GND" x={t('GND').x} y={t('GND').y} colour="#3f8f4f" label="GND" />
      <Jack name="OUT" x={t('OUT').x} y={t('OUT').y} colour="#e6d62a" label="OUT" />
    </Frame>
  );
}

/** The angle of the pointer from straight up, in degrees, for a fraction of the scale: the scale spans 100 degrees. */
const SCALE_SPAN = 100;
const angleOf = (fraction: number): number => -SCALE_SPAN / 2 + fraction * SCALE_SPAN;

/** A moving-coil meter: a scale of 50 divisions, a pointer, and the unit and class printed on the face. */
function AnalogMeter({
  kind,
  display,
}: {
  kind: 'avm' | 'aam';
  display?: AnalogDisplay | undefined;
}) {
  const def = objectDef(kind)!;
  const t = (n: string) => def.terminals.find((x) => x.name === n)!.at;
  const clip = useId().replace(/:/g, '');
  const quantity = kind === 'avm' ? 'voltage' : 'current';
  const range = display?.range ?? (kind === 'avm' ? 10 : 0.1);
  const { factor, unit } = analogScale(quantity, range);
  const pivot = { x: 0, y: 28 };
  const radius = 50;
  const point = (fraction: number, r: number) => {
    const a = (angleOf(fraction) * Math.PI) / 180;
    return { x: pivot.x + r * Math.sin(a), y: pivot.y - r * Math.cos(a) };
  };
  const divisions = ANALOG_MODEL.divisions;
  const pointer = display?.pointer ?? 0;
  return (
    <Frame w={def.size.w} h={def.size.h}>
      <clipPath id={clip}>
        <rect x={-60} y={-50} width={120} height={66} rx={2} />
      </clipPath>
      <rect
        x={-60}
        y={-50}
        width={120}
        height={66}
        rx={2}
        fill="#e9e4d0"
        stroke="#000"
        strokeWidth={0.6}
      />
      <g clipPath={`url(#${clip})`}>
        {Array.from({ length: divisions + 1 }, (_, i) => {
          const major = i % 5 === 0;
          const a = point(i / divisions, radius);
          const b = point(i / divisions, radius - (major ? 6 : 3));
          return (
            <line
              key={i}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke="#222"
              strokeWidth={major ? 0.7 : 0.4}
            />
          );
        })}
        {Array.from({ length: 11 }, (_, i) => {
          const p = point(i / 10, radius - 12);
          return (
            <text
              key={i}
              x={p.x}
              y={p.y}
              fontSize={5}
              textAnchor="middle"
              fill="#222"
              fontFamily="sans-serif"
            >
              {String(Number(((range * i * factor) / 10).toPrecision(3)))}
            </text>
          );
        })}
        <text x={0} y={-2} fontSize={7} textAnchor="middle" fill="#222" fontFamily="sans-serif">
          {unit}
        </text>
        <text x={-54} y={11} fontSize={4} fill="#444" fontFamily="sans-serif">
          {`CL ${ANALOG_MODEL.classPercent}`}
        </text>
        <g
          data-pointer={pointer.toFixed(4)}
          transform={`rotate(${angleOf(pointer)} ${pivot.x} ${pivot.y})`}
        >
          <line
            x1={pivot.x}
            y1={pivot.y}
            x2={pivot.x}
            y2={pivot.y - radius + 2}
            stroke="#8a1c1c"
            strokeWidth={0.9}
          />
        </g>
        <circle cx={pivot.x} cy={pivot.y} r={3} fill="#222" />
      </g>
      <Jack name="+" x={t('+').x} y={t('+').y} colour="#d64545" label="+" />
      <Jack name="-" x={t('-').x} y={t('-').y} colour="#222" label="−" />
    </Frame>
  );
}

/** The LCR meter: a display with the value, the impedance under it, and the two terminals of the test signal. */
function LcrMeter({ display }: { display?: LcrDisplay | undefined }) {
  const def = objectDef('lcr')!;
  const t = (n: string) => def.terminals.find((x) => x.name === n)!.at;
  const text =
    display === undefined || display.state === 'idle'
      ? '----'
      : display.state === 'ok' || display.state === 'short'
        ? display.text
        : display.state === 'open'
          ? 'OL'
          : 'Err';
  const second =
    display?.state === 'ok'
      ? `|Z| ${(display.impedance ?? 0).toPrecision(4)}  θ ${(display.phase ?? 0).toFixed(1)}`
      : '';
  return (
    <Frame w={def.size.w} h={def.size.h}>
      <Segments x={-76} y={-40} w={152} h={26} text={text} dim={display?.state !== 'ok'} />
      <text x={-72} y={-4} fontSize={5} fill={MARK} fontFamily="monospace">
        {second}
      </text>
      {['L', 'C', 'R'].map((glyph, i) => (
        <g key={glyph}>
          <rect
            x={-76 + i * 22}
            y={4}
            width={18}
            height={9}
            rx={1.5}
            fill={display?.function === glyph ? '#5a6572' : '#3a3f47'}
            stroke="#000"
            strokeWidth={0.4}
          />
          <text
            x={-67 + i * 22}
            y={10.6}
            fontSize={5.5}
            textAnchor="middle"
            fill={MARK}
            fontFamily="sans-serif"
          >
            {glyph}
          </text>
        </g>
      ))}
      <Jack name="HI" x={t('HI').x} y={t('HI').y} colour="#d64545" label="HI" />
      <Jack name="LO" x={t('LO').x} y={t('LO').y} colour="#222" label="LO" />
    </Frame>
  );
}

/** The logic analyzer: its lanes, or the word of the state mode, and the eight inputs and the ground clip. */
function LogicAnalyzer({ display }: { display?: AnalyzerDisplay | undefined }) {
  const def = objectDef('la')!;
  const t = (n: string) => def.terminals.find((x) => x.name === n)!.at;
  const timing = display?.mode !== 'state';
  return (
    <Frame w={def.size.w} h={def.size.h}>
      <rect
        x={-118}
        y={-48}
        width={236}
        height={72}
        rx={2}
        fill="#0a1510"
        stroke="#000"
        strokeWidth={0.6}
      />
      {display !== undefined && timing && (
        <svg x={-116} y={-46} width={232} height={68} viewBox="0 0 1000 112">
          <AnalyzerLanes display={display} labels={false} lane={14} />
        </svg>
      )}
      {display !== undefined && !timing && (
        <text x={0} y={-14} fontSize={16} textAnchor="middle" fill="#5fd37c" fontFamily="monospace">
          {display.word}
        </text>
      )}
      {Array.from({ length: 8 }, (_, i) => (
        <Jack
          key={i}
          name={`CH${i}`}
          x={t(`CH${i}`).x}
          y={t(`CH${i}`).y}
          colour="#e6d62a"
          label={`${i}`}
        />
      ))}
      <Jack name="GND" x={t('GND').x} y={t('GND').y} colour="#3f8f4f" label="GND" />
    </Frame>
  );
}

/** The mains supply: a switch lamp, the voltage and frequency printed on it, and the live and neutral sockets. */
function MainsSupply({ display }: { display?: MainsDisplay | undefined }) {
  const def = objectDef('mains')!;
  const t = (n: string) => def.terminals.find((x) => x.name === n)!.at;
  return (
    <Frame w={def.size.w} h={def.size.h}>
      <Segments
        x={-80}
        y={-40}
        w={160}
        h={26}
        text={display === undefined ? '---' : `${display.volts} V ${display.frequency} Hz`}
        dim={display?.output !== true}
      />
      <circle
        cx={-80}
        cy={0}
        r={3}
        fill={display?.output === true ? '#e04b3a' : '#4a2420'}
        stroke="#000"
        strokeWidth={0.3}
      />
      <text x={-72} y={2} fontSize={5} fill={MARK} fontFamily="sans-serif">
        AC
      </text>
      <Jack name="L" x={t('L').x} y={t('L').y} colour="#8b5a2b" label="L" />
      <Jack name="N" x={t('N').x} y={t('N').y} colour="#2b4f8b" label="N" />
    </Frame>
  );
}

function InstrumentArtBase({
  type,
  display,
  instrument,
}: {
  type: string;
  display?: InstrumentDisplay | undefined;
  /** The instrument itself, for the settings that tell how to draw its traces. */
  instrument?: PlacedInstrument | undefined;
}) {
  switch (type) {
    case 'psu':
      return <PowerSupply display={display?.kind === 'psu' ? display : undefined} />;
    case 'dmm':
      return <Multimeter display={display?.kind === 'dmm' ? display : undefined} />;
    case 'scope':
      return (
        <Oscilloscope
          display={display?.kind === 'scope' ? display : undefined}
          instrument={instrument}
        />
      );
    case 'fgen':
      return <FunctionGenerator display={display?.kind === 'fgen' ? display : undefined} />;
    case 'avm':
    case 'aam':
      return <AnalogMeter kind={type} display={display?.kind === 'analog' ? display : undefined} />;
    case 'lcr':
      return <LcrMeter display={display?.kind === 'lcr' ? display : undefined} />;
    case 'mains':
      return <MainsSupply display={display?.kind === 'mains' ? display : undefined} />;
    case 'la':
      return <LogicAnalyzer display={display?.kind === 'analyzer' ? display : undefined} />;
    default:
      return null;
  }
}

export const InstrumentArt = memo(InstrumentArtBase);

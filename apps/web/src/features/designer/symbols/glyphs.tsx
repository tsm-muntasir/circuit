import type { ReactNode } from 'react';
import type { ComponentType, ParamValue, SymbolStandard } from '@eee/circuit-engine';

/**
 * Schematic symbols. Each glyph is drawn in the part's own coordinates for a 20 px grid,
 * unrotated and unflipped, with its origin at the centre. Terminals sit where
 * TERMINAL_LAYOUT in the engine puts them (cells x 20 px), so wires meet the leads exactly.
 * The tests in glyphs.test.tsx check that every part has a glyph.
 */

export interface GlyphContext {
  standard: SymbolStandard;
  params: Readonly<Record<string, ParamValue>>;
}

type Glyph = (context: GlyphContext) => ReactNode;

/** Lead lines from the two terminals (at +/-40) in to +/-inner. */
function leads(inner: number, outer = 40): ReactNode {
  return <path d={`M${-outer} 0H${-inner}M${inner} 0H${outer}`} />;
}

function circleSource(inner: ReactNode): ReactNode {
  return (
    <>
      {leads(14)}
      <circle cx="0" cy="0" r="14" />
      {inner}
    </>
  );
}

const diodeBody = (
  <>
    {leads(10)}
    <path d="M-10 -10V10L10 0Z" />
  </>
);

const triangle = <path d="M-36 -36V36L36 0Z" />;

const coil = (x: number, sweep: 0 | 1): string =>
  `M${x} -30a7.5 7.5 0 0 ${sweep} 0 15a7.5 7.5 0 0 ${sweep} 0 15a7.5 7.5 0 0 ${sweep} 0 15a7.5 7.5 0 0 ${sweep} 0 15`;

const dependentDiamond = <path d="M0 -20L20 0L0 20L-20 0Z" />;

export const GLYPHS: Readonly<Record<ComponentType, Glyph>> = {
  resistor: ({ standard }) =>
    standard === 'ANSI' ? (
      <>
        {leads(24)}
        <path d="M-24 0L-20 -8L-12 8L-4 -8L4 8L12 -8L20 8L24 0" />
      </>
    ) : (
      <>
        {leads(24)}
        <rect x="-24" y="-8" width="48" height="16" />
      </>
    ),
  capacitor: () => (
    <>
      {leads(6)}
      <path d="M-6 -14V14M6 -14V14" />
    </>
  ),
  inductor: () => (
    <>
      {leads(24)}
      <path d="M-24 0a6 6 0 0 1 12 0a6 6 0 0 1 12 0a6 6 0 0 1 12 0a6 6 0 0 1 12 0" />
    </>
  ),
  dc_voltage: () => (
    <>
      {leads(6)}
      <path d="M-6 -14V14M6 -7V7" />
      <path className="sym-sign" d="M-18 -8H-12M-15 -11V-5M12 -8H18" />
    </>
  ),
  dc_current: () => circleSource(<path d="M-8 0H8M2 -5L8 0L2 5" />),
  ac_voltage: () => circleSource(<path d="M-8 0q4 -10 8 0t8 0" />),
  ac_current: () =>
    circleSource(
      <>
        <path d="M-8 -3q4 -8 8 0t8 0" />
        <path d="M-6 8H6M2 5L6 8L2 11" />
      </>,
    ),
  ground: () => <path d="M0 0V10M-12 10H12M-8 15H8M-4 20H4" />,
  open: () => (
    <>
      {leads(8)}
      <circle cx="-8" cy="0" r="3" />
      <circle cx="8" cy="0" r="3" />
    </>
  ),
  short: () => <path className="sym-thick" d="M-40 0H40" />,
  switch: ({ params }) => (
    <>
      <path d="M-40 0H-20M20 0H40" />
      <circle cx="-20" cy="0" r="2.5" />
      <circle cx="20" cy="0" r="2.5" />
      <path d={params['closed'] === true ? 'M-20 0L20 0' : 'M-20 0L16 -16'} />
    </>
  ),
  vcvs: () => (
    <>
      <path d="M0 -40V-20M0 20V40M-60 -20L-12 -8M-60 20L-12 8" />
      {dependentDiamond}
      <path className="sym-sign" d="M-6 -8H-2M-4 -10V-6M-6 8H-2" />
    </>
  ),
  vccs: () => (
    <>
      <path d="M0 -40V-20M0 20V40M-60 -20L-12 -8M-60 20L-12 8" />
      {dependentDiamond}
      <path d="M0 8V-8M-4 -4L0 -8L4 -4" />
    </>
  ),
  ccvs: () => (
    <>
      <path d="M0 -40V-20M0 20V40" />
      {dependentDiamond}
      <path className="sym-sign" d="M-6 -8H-2M-4 -10V-6M-6 8H-2" />
    </>
  ),
  cccs: () => (
    <>
      {leads(20)}
      {dependentDiamond}
      <path d="M-8 0H8M2 -5L8 0L2 5" />
    </>
  ),
  opamp_ideal: () => (
    <>
      <path d="M-60 -20H-36M-60 20H-36M36 0H60" />
      {triangle}
      <path className="sym-sign" d="M-30 -20H-24M-27 -23V-17M-30 20H-24" />
    </>
  ),
  amplifier_ideal: () => (
    <>
      <path d="M-60 0H-36M36 0H60" />
      {triangle}
    </>
  ),
  transformer_ideal: () => (
    <>
      <path d="M-60 -40H-14V-30M-60 40H-14V30M60 -40H14V-30M60 40H14V30" />
      <path d={coil(-14, 0)} />
      <path d={coil(14, 1)} />
      <path d="M-3 -30V30M3 -30V30" />
    </>
  ),
  coupled_inductors: () => (
    <>
      <path d="M-60 -40H-14V-30M-60 40H-14V30M60 -40H14V-30M60 40H14V30" />
      <path d={coil(-14, 0)} />
      <path d={coil(14, 1)} />
      <circle className="sym-dot" cx="-22" cy="-34" r="2" />
      <circle className="sym-dot" cx="22" cy="-34" r="2" />
    </>
  ),
  diode: () => (
    <>
      {diodeBody}
      <path d="M10 -10V10" />
    </>
  ),
  zener: () => (
    <>
      {diodeBody}
      <path d="M6 -12L10 -10V10L14 12" />
    </>
  ),
  led: () => (
    <>
      {diodeBody}
      <path d="M10 -10V10" />
      <path d="M-2 -14L6 -24M2 -10L10 -20M4 -24H6V-22M10 -20H12V-18" />
    </>
  ),
  bjt_npn: () => (
    <>
      <path d="M-40 0H-8M-8 -16V16M-8 -8L40 -40M-8 8L40 40" />
      <path d="M18.95 30.65L30 32L24.45 22.35" />
    </>
  ),
  bjt_pnp: () => (
    <>
      <path d="M-40 0H-8M-8 -16V16M-8 -8L40 -40M-8 8L40 40" />
      <path d="M7.15 24.05L1.6 14.4L12.65 15.75" />
    </>
  ),
  mosfet_n: () => (
    <>
      <path d="M-40 0H-12M-12 -14V14M-6 -14V-6M-6 -4V4M-6 6V14M-6 -10H16V-40H40M-6 10H16V40H40M-6 0H16V10" />
      <path d="M-6 0L2 -4M-6 0L2 4" />
    </>
  ),
  mosfet_p: () => (
    <>
      <path d="M-40 0H-12M-12 -14V14M-6 -14V-6M-6 -4V4M-6 6V14M-6 -10H16V-40H40M-6 10H16V40H40M-6 0H16V10" />
      <path d="M16 0L8 -4M16 0L8 4" />
    </>
  ),
  relay: () => (
    <>
      <path d="M-60 -40H-20V-20M-60 40H-20V20M60 -40H30M60 0H30M60 40H30" />
      <rect x="-30" y="-20" width="20" height="40" />
      <path className="sym-dash" d="M-10 0H8" />
      <path d="M30 -40L26 -4" />
    </>
  ),
};

export function glyphFor(type: ComponentType, context: GlyphContext): ReactNode {
  return GLYPHS[type](context);
}

import { jackVertex } from '../connectivity.ts';
import type { PlacedInstrument } from '../document.ts';
import { valueOf } from '../instruments.ts';
import type { CompileOptions, Owner, SimElement } from '../netlist.ts';

/**
 * The mains supply of the bench (docs/AC_LAB.md): an AC source of 230 V or 120 V RMS at 50 or 60 Hz, as a sine, with the
 * resistance of the supply lead and the wiring behind it. It is isolated: its two sockets are live and neutral and are
 * bonded to nothing, and nothing in the bench joins them to the chassis unless a lead does. In the DC solve its mean value
 * is zero, which is what a meter in a DC mode sees of it.
 */

export const MAINS_MODEL = {
  /** The source resistance of the supply, in ohms: the lead, the breaker and the wiring behind them. */
  sourceOhms: 0.5,
  voltages: [230, 120] as readonly number[],
  frequencies: [50, 60] as readonly number[],
} as const;

export interface MainsPanel {
  output: boolean;
  /** RMS volts. */
  voltage: number;
  frequency: number;
}

export function mainsPanel(instrument: PlacedInstrument): MainsPanel {
  const v = Number(valueOf<string>(instrument, 'voltage', '230'));
  const f = Number(valueOf<string>(instrument, 'frequency', '50'));
  return {
    output: valueOf(instrument, 'output', false),
    voltage: MAINS_MODEL.voltages.includes(v) ? v : 230,
    frequency: MAINS_MODEL.frequencies.includes(f) ? f : 50,
  };
}

/** The peak of the supply: the RMS value times the square root of two. */
export const mainsPeak = (panel: MainsPanel): number => panel.voltage * Math.SQRT2;

export interface MainsWiring {
  live: string;
  neutral: string;
  active: boolean;
  source?: string;
}

export function compileMains(
  instrument: PlacedInstrument,
  nodeOf: (vertex: string) => string,
  analysis: NonNullable<CompileOptions['analysis']>,
  elements: SimElement[],
): MainsWiring {
  const panel = mainsPanel(instrument);
  const owner: Owner = { kind: 'instrument', id: instrument.id };
  const live = nodeOf(jackVertex(instrument.id, 'L'));
  const neutral = nodeOf(jackVertex(instrument.id, 'N'));
  const wiring: MainsWiring = { live, neutral, active: panel.output };
  if (!panel.output || live === neutral) return wiring;
  const internal = `x:${instrument.ref}.int`;
  wiring.source = `${instrument.ref}.V`;
  elements.push(
    {
      element:
        analysis === 'dynamic'
          ? {
              id: wiring.source,
              type: 'ac_voltage',
              nodes: { P: internal, N: neutral },
              params: {
                shape: 'sine',
                amplitude: mainsPeak(panel),
                frequency: panel.frequency,
                // The engine's sine is a cosine, so a phase of zero closes the switch at the peak of the supply. That is the point
                // of the wave at which a transformer takes no inrush: the flux it needs is zero there. Closing at a zero crossing
                // gives the flux a constant part that dies away with the time constant of the primary (a third of a second), and
                // a rectifier on the secondary would show it as a drift in the first seconds.
                phase: 0,
                dcOffset: 0,
              },
            }
          : {
              id: wiring.source,
              type: 'dc_voltage',
              nodes: { P: internal, N: neutral },
              params: { voltage: 0 },
            },
      owner,
    },
    {
      element: {
        id: `${instrument.ref}.Rout`,
        type: 'resistor',
        nodes: { A: internal, B: live },
        params: { resistance: MAINS_MODEL.sourceOhms },
      },
      owner,
    },
  );
  return wiring;
}

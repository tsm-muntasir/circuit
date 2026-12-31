import { EARTH_VERTEX, jackVertex } from '../connectivity.ts';
import type { PlacedInstrument } from '../document.ts';
import type { CompileOptions, Owner, SimElement } from '../netlist.ts';
import {
  ANALYZER_MODEL,
  LCR_MODEL,
  aamPanel,
  ammeterOhms,
  avmPanel,
  lcrPanel,
  voltmeterOhms,
} from './model.ts';

/**
 * What the analog meters, the LCR meter and the logic analyzer put in the netlist. Like the multimeter's, every element
 * follows the jacks that are occupied, so a meter in a circuit loads it as the real one does, and the display says what
 * the loading did.
 */

export interface AnalogWiring {
  kind: 'avm' | 'aam';
  plus: string;
  minus: string;
  /** At least one lead is in a jack: the meter is in the circuit. */
  connected: boolean;
  /** The id of the element that is the meter: its input resistance, or its shunt. */
  element?: string;
}

export interface LcrWiring {
  hi: string;
  lo: string;
  connected: boolean;
  /** The id of the test source and of the resistor in series with it, when this is the solve that measures. */
  source?: string;
  seriesResistor?: string;
}

export interface AnalyzerWiring {
  /** The node of each input, and whether a lead is in it. */
  channels: { node: string; connected: boolean }[];
  /** The chassis the ground clip is on, and whether anything is on it. */
  earth: string;
  grounded: boolean;
}

const resistor = (
  id: string,
  a: string,
  b: string,
  resistance: number,
  owner: Owner,
): SimElement => ({
  element: { id, type: 'resistor', nodes: { A: a, B: b }, params: { resistance } },
  owner,
});

export function compileAnalog(
  instrument: PlacedInstrument,
  nodeOf: (vertex: string) => string,
  plugged: (vertex: string) => boolean,
  options: CompileOptions,
  elements: SimElement[],
): AnalogWiring {
  const owner: Owner = { kind: 'instrument', id: instrument.id };
  const kind = instrument.type === 'avm' ? 'avm' : 'aam';
  const plus = nodeOf(jackVertex(instrument.id, '+'));
  const minus = nodeOf(jackVertex(instrument.id, '-'));
  const connected =
    plugged(jackVertex(instrument.id, '+')) || plugged(jackVertex(instrument.id, '-'));
  const wiring: AnalogWiring = { kind, plus, minus, connected };
  if (!connected || plus === minus) return wiring;
  // Both are left out when the meter is asked what the circuit would show without it.
  if (options.withoutShunt?.has(instrument.id) === true) return wiring;
  if (kind === 'avm') {
    wiring.element = `${instrument.ref}.Rm`;
    elements.push(
      resistor(wiring.element, plus, minus, voltmeterOhms(avmPanel(instrument)), owner),
    );
  } else {
    wiring.element = `${instrument.ref}.Rs`;
    elements.push(resistor(wiring.element, plus, minus, ammeterOhms(aamPanel(instrument)), owner));
  }
  return wiring;
}

export function compileLcr(
  instrument: PlacedInstrument,
  nodeOf: (vertex: string) => string,
  plugged: (vertex: string) => boolean,
  options: CompileOptions,
  elements: SimElement[],
): LcrWiring {
  const owner: Owner = { kind: 'instrument', id: instrument.id };
  const hi = nodeOf(jackVertex(instrument.id, 'HI'));
  const lo = nodeOf(jackVertex(instrument.id, 'LO'));
  const connected =
    plugged(jackVertex(instrument.id, 'HI')) && plugged(jackVertex(instrument.id, 'LO'));
  const wiring: LcrWiring = { hi, lo, connected };
  // The meter is in the circuit only in the solve that measures with it: otherwise it does nothing to the bench.
  if (options.lcr?.id !== instrument.id || !connected || hi === lo) return wiring;
  const inner = `x:${instrument.ref}.s`;
  wiring.source = `${instrument.ref}.V`;
  wiring.seriesResistor = `${instrument.ref}.Rs`;
  elements.push(
    {
      element: {
        id: wiring.source,
        type: 'ac_voltage',
        nodes: { P: inner, N: lo },
        params: {
          amplitude: LCR_MODEL.testVolts * Math.SQRT2,
          frequency: lcrPanel(instrument).frequency,
          phase: 0,
          dcOffset: 0,
          shape: 'sine',
        },
      },
      owner,
    },
    resistor(wiring.seriesResistor, inner, hi, options.lcr.ohms, owner),
  );
  return wiring;
}

export function compileAnalyzer(
  instrument: PlacedInstrument,
  nodeOf: (vertex: string) => string,
  plugged: (vertex: string) => boolean,
  elements: SimElement[],
): AnalyzerWiring {
  const owner: Owner = { kind: 'instrument', id: instrument.id };
  const earth = nodeOf(EARTH_VERTEX);
  const grounded = plugged(jackVertex(instrument.id, 'GND'));
  const channels = Array.from({ length: ANALYZER_MODEL.channels }, (_, i) => {
    const vertex = jackVertex(instrument.id, `CH${i}`);
    const connected = plugged(vertex);
    const node = nodeOf(vertex);
    // An input loads what it is on by its resistance to the chassis, once the ground clip gives it a chassis to return to.
    if (connected && grounded && node !== earth) {
      elements.push(
        resistor(`${instrument.ref}.R${i}`, node, earth, ANALYZER_MODEL.inputOhms, owner),
      );
    }
    return { node, connected };
  });
  return { channels, earth, grounded };
}

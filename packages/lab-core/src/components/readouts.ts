import { terminalVertex } from '../connectivity.ts';
import type { NetResolution } from '../connectivity.ts';
import type { BenchDocument } from '../document.ts';
import { SEGMENTS } from './models.ts';

/**
 * What the displays of the library show, read from the solved bench: the logic probe's light, and the current in each
 * segment of a seven-segment display. The drawing takes its brightness from these currents the way it does for an LED.
 */

export type ProbeState = 'high' | 'low' | 'undefined' | 'open' | 'off';

/** The probe lights as a logic probe does: TTL levels on a 5 V supply, a third and two thirds of the supply above it. */
export function probeThresholds(supply: number): { low: number; high: number } {
  return supply <= 5.5 ? { low: 0.8, high: 2.0 } : { low: 0.3 * supply, high: 0.7 * supply };
}

/** The supply across a probe below which it shows nothing. */
export const PROBE_MIN_SUPPLY = 3;

export function readProbes(
  doc: BenchDocument,
  nets: NetResolution,
  volts: (a: string, b: string) => number | undefined,
): Record<string, ProbeState> {
  const out: Record<string, ProbeState> = {};
  for (const part of doc.parts) {
    if (part.type !== 'logic-probe' || part.params['damaged'] === true) continue;
    const node = (pin: string): string | undefined => nets.netOf.get(terminalVertex(part.id, pin));
    const [inp, vcc, gnd] = [node('IN'), node('VCC'), node('GND')];
    if (inp === undefined || vcc === undefined || gnd === undefined) {
      out[part.id] = 'off';
      continue;
    }
    const supply = volts(vcc, gnd);
    if (supply === undefined || supply < PROBE_MIN_SUPPLY) {
      out[part.id] = 'off';
      continue;
    }
    // A probe whose tip is on nothing but itself is open, not low.
    const net = nets.nets.find((n) => n.id !== undefined && nets.netOf.get(n.vertices[0]!) === inp);
    const touching =
      net !== undefined &&
      (net.jacks.length > 0 ||
        net.terminals.some((t) => !(t.partId === part.id && t.terminal === 'IN')));
    if (!touching) {
      out[part.id] = 'open';
      continue;
    }
    const v = volts(inp, gnd);
    if (v === undefined) {
      out[part.id] = 'open';
      continue;
    }
    const { low, high } = probeThresholds(supply);
    out[part.id] = v <= low ? 'low' : v >= high ? 'high' : 'undefined';
  }
  return out;
}

/** The current in each segment of every display, in amperes into the LED, by `partId.SEGMENT`. */
export function segmentCurrents(
  doc: BenchDocument,
  current: (elementId: string) => number | undefined,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const part of doc.parts) {
    if (part.type !== 'seven-segment') continue;
    for (const segment of SEGMENTS) {
      const amperes = current(`${part.ref}.${segment}`);
      if (amperes !== undefined) out[`${part.id}.${segment}`] = amperes;
    }
  }
  return out;
}

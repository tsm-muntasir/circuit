import type { DCResult } from '@eee/circuit-engine';
import type { DmmMode } from './catalogue.ts';
import { resolveNets } from './connectivity.ts';
import type { NetResolution } from './connectivity.ts';
import type { BenchDocument, ObjectRef, PlacedInstrument } from './document.ts';
import {
  DMM_MODEL,
  PSU_MODEL,
  autoRange,
  dmmPanel,
  formatReading,
  ohmTestCurrent,
  psuPanel,
  rangesOf,
  roundToStep,
} from './instruments.ts';
import type { Range } from './instruments.ts';
import { compile, fuseKey, islandFor, solveCompiled } from './netlist.ts';
import type { Compiled, MeterWiring, SimState, Solved } from './netlist.ts';

/**
 * The bench, settled (docs/virtual-lab/04 sections 4 to 8). The pure function of a bench document that gives what
 * every instrument shows and what is wrong. It calls the stateless engine as often as the instruments need: a supply
 * that reaches its limit is solved again as a current source, a fuse that opens takes its shunt out of the circuit and
 * the circuit is solved again, a range that is too small is changed and the circuit is solved again. Every number on a
 * display is read from one of those solutions. Nothing is made up and nothing is random, so the same bench always
 * settles the same way.
 */

export type SimFindingCode =
  | 'AMMETER_IN_PARALLEL'
  | 'VOLTMETER_IN_SERIES'
  | 'METER_JACK_MISMATCH'
  | 'ENERGISED_RESISTANCE_MEASUREMENT'
  | 'FUSE_BLOWN'
  | 'PSU_CURRENT_LIMIT'
  | 'PSU_OUTPUT_BOUNDARY'
  | 'RANGE_EXCEEDED'
  | 'PART_NOT_MODELLED'
  | 'SOLVE_FAILED'
  | 'SOLVE_UNVERIFIED'
  | 'NOT_SETTLED';

export interface SimFinding {
  code: SimFindingCode;
  severity: 'warning' | 'info';
  objects: ObjectRef[];
  /** The numbers that show the problem, and the names the explanation uses. */
  params: Record<string, string | number>;
}

export interface PsuDisplay {
  kind: 'psu';
  /** The power switch. Nothing is lit with it off. */
  powered: boolean;
  outputOn: boolean;
  mode: 'off' | 'CV' | 'CC';
  /** What the output measures. With the output off these are the settings, and `preset` is true. */
  volts: number;
  amps: number;
  watts: number;
  preset: boolean;
  voltsText: string;
  ampsText: string;
  unverified: boolean;
  failed: boolean;
}

export interface DmmDisplay {
  kind: 'dmm';
  /** The position of the selector. */
  mode: DmmMode;
  /**
   * `ok`: a number. `overload`: OL. `invalid`: ---- , with the reason. `off`: the selector is off.
   */
  state: 'off' | 'ok' | 'overload' | 'invalid';
  reason?: 'jack-mismatch' | 'energised' | 'failed';
  text: string;
  unit: string;
  /** The value as solved, in volts, amperes or ohms, before rounding. */
  value?: number;
  /** The value as the last digit can show it. */
  shown?: number;
  /** The range in use, as an index into the ranges of the selector position. */
  rangeIndex: number;
  fullScale: number;
  auto: boolean;
  /** The voltage the meter itself drops when it measures current. */
  burden?: number;
  /** Resistance modes: the voltage the test current made across the unknown. */
  testVolts?: number;
  testCurrent?: number;
  beep: boolean;
  fuseMa: 'ok' | 'blown';
  fuseA: 'ok' | 'blown';
  unverified: boolean;
}

export type InstrumentDisplay = PsuDisplay | DmmDisplay;

export interface DamageEvent {
  instrumentId: string;
  fuse: 'fuseMa' | 'fuseA';
  /** The current that opened it, and what it is rated for. */
  current: number;
  rating: number;
}

export interface BenchSolution {
  displays: Record<string, InstrumentDisplay>;
  findings: SimFinding[];
  /** The fuses that opened while settling, in the order they opened. */
  damage: DamageEvent[];
  /** Every fuse that is open at the end, including those the file already had open. */
  blown: { instrumentId: string; fuse: 'fuseMa' | 'fuseA' }[];
  /** How many times the circuit was solved to settle the bench. */
  passes: number;
  settled: boolean;
  /** Whether every island passed the engine's own checks. */
  verified: boolean;
  /** The potential of each net (`n1`, ...) relative to the reference of its island, for the nets that solved. */
  netVoltage: Record<string, number>;
  /** The nets that are the reference of their island, and how each was chosen. */
  references: Record<string, 'earth' | 'supply' | 'first'>;
}

export const MAX_PASSES = 60;

const EPS = 1e-12;

function failureText(result: DCResult): string {
  return result.status === 'failed' ? result.diagnostics.map((d) => d.message).join(' ') : '';
}

const objectOf = (instrument: PlacedInstrument): ObjectRef => ({
  kind: 'instrument',
  id: instrument.id,
});

interface Settling {
  state: { blown: Set<string>; limiting: Set<string>; range: Map<string, number> };
  /** Supplies that sit on the edge between the two modes, held in constant-voltage mode. */
  held: Set<string>;
  damage: DamageEvent[];
}

const asState = (s: Settling['state']): SimState => s;

/** The voltage between two nodes of one solved island. */
function between(solved: Solved, a: string, b: string): number | undefined {
  const island = islandFor(solved, a);
  const va = island?.voltage.get(a);
  const vb = island?.voltage.get(b);
  return va === undefined || vb === undefined ? undefined : va - vb;
}

function shuntCurrent(solved: Solved, id: string | undefined, node: string): number | undefined {
  if (id === undefined) return undefined;
  return islandFor(solved, node)?.elements.get(id)?.current;
}

/** The range a value needs, or the top one when it needs more than there is. */
function neededRange(ranges: readonly Range[], value: number): number {
  return autoRange(ranges, value) ?? ranges.length - 1;
}

function settleOnce(doc: BenchDocument, compiled: Compiled, solved: Solved, s: Settling): boolean {
  // 1. A supply that would give more than its limit limits instead. A supply that limits and then finds its output
  //    above its setting has two answers, and is held at constant voltage with a note.
  for (const instrument of doc.instruments) {
    const wiring = compiled.supplies.get(instrument.id);
    if (wiring === undefined || !wiring.active) continue;
    const panel = psuPanel(instrument);
    if (!wiring.limiting) {
      const element = islandFor(solved, wiring.pos)?.elements.get(`${instrument.ref}.Rout`);
      if (
        element !== undefined &&
        !s.held.has(instrument.id) &&
        element.current > panel.currentLimit * (1 + PSU_MODEL.limitTolerance) + EPS
      ) {
        s.state.limiting.add(instrument.id);
        return true;
      }
    } else if (!wiring.shorted) {
      const volts = between(solved, wiring.pos, wiring.neg);
      if (volts !== undefined && volts > panel.voltage + Math.max(1e-6, 1e-6 * panel.voltage)) {
        s.state.limiting.delete(instrument.id);
        s.held.add(instrument.id);
        return true;
      }
    }
  }

  // 2. A fuse opens when the current left after the supplies have limited is over its rating. The most overloaded one goes first, so that the order does
  //    not depend on anything but the bench. Everything is solved again from constant-voltage mode afterwards.
  const overloaded: (DamageEvent & { ratio: number })[] = [];
  for (const instrument of doc.instruments) {
    const wiring = compiled.meters.get(instrument.id);
    if (wiring === undefined) continue;
    for (const [fuse, element, node, rating] of [
      ['fuseA', wiring.shuntA, wiring.a10, DMM_MODEL.ampFuse],
      ['fuseMa', wiring.shuntMa, wiring.ma, DMM_MODEL.milliampFuse],
    ] as const) {
      const current = shuntCurrent(solved, element, node);
      if (current !== undefined && Math.abs(current) > rating * (1 + 1e-9)) {
        overloaded.push({
          instrumentId: instrument.id,
          fuse,
          current: Math.abs(current),
          rating,
          ratio: Math.abs(current) / rating,
        });
      }
    }
  }
  if (overloaded.length > 0) {
    overloaded.sort((a, b) => b.ratio - a.ratio || a.instrumentId.localeCompare(b.instrumentId));
    const first = overloaded[0]!;
    s.state.blown.add(fuseKey(first.instrumentId, first.fuse));
    s.damage.push({
      instrumentId: first.instrumentId,
      fuse: first.fuse,
      current: first.current,
      rating: first.rating,
    });
    s.state.limiting.clear();
    s.held.clear();
    return true;
  }

  // 3. Auto-range goes up when the reading does not fit. It never comes down while settling, which is what keeps it
  //    from flipping between two ranges that load the circuit differently.
  for (const instrument of doc.instruments) {
    const wiring = compiled.meters.get(instrument.id);
    if (wiring === undefined) continue;
    const panel = dmmPanel(instrument);
    if (panel.range !== 'auto') continue;
    const have = s.state.range.get(instrument.id) ?? 0;
    let needed: number | undefined;
    if (panel.mode === 'vdc') {
      const v = between(solved, wiring.vohm, wiring.com);
      if (v !== undefined) needed = neededRange(rangesOf('vdc'), v);
    } else if (panel.mode === 'ohm' && wiring.ohm === 'ready') {
      const ohms = resistanceOf(wiring, solved, ohmTestCurrent(Math.min(have, 5)));
      if (ohms !== undefined) needed = neededRange(rangesOf('ohm'), ohms);
    }
    if (needed !== undefined && needed > have) {
      s.state.range.set(instrument.id, needed);
      return true;
    }
  }
  return false;
}

function resistanceOf(wiring: MeterWiring, solved: Solved, current: number): number | undefined {
  const v = between(solved, wiring.vohm, wiring.com);
  return v === undefined ? undefined : v / current;
}

// ---------------------------------------------------------------------------------------------------------------
// Displays

const jackMismatch = (
  mode: ReturnType<typeof dmmPanel>['mode'],
  p: MeterWiring['plugged'],
): boolean => {
  switch (mode) {
    case 'vdc':
    case 'ohm':
    case 'cont':
      return p.ma || p.a10;
    case 'madc':
      return p.vohm || p.a10;
    case 'adc':
      return p.vohm || p.ma;
    case 'off':
      return false;
  }
};

function dmmDisplay(
  instrument: PlacedInstrument,
  wiring: MeterWiring,
  solved: Solved,
  state: SimState,
  verifiedNodes: (node: string) => boolean,
): DmmDisplay {
  const panel = dmmPanel(instrument);
  const ranges = rangesOf(panel.mode);
  const chosen = panel.range === 'auto' ? (state.range.get(instrument.id) ?? 0) : panel.range;
  const index = Math.min(chosen, Math.max(0, ranges.length - 1));
  const range = ranges[index];
  const base: DmmDisplay = {
    kind: 'dmm',
    mode: panel.mode,
    state: 'off',
    text: '',
    unit: '',
    rangeIndex: index,
    fullScale: range?.fullScale ?? 0,
    auto: panel.range === 'auto',
    beep: false,
    fuseMa: state.blown.has(fuseKey(instrument.id, 'fuseMa')) ? 'blown' : 'ok',
    fuseA: state.blown.has(fuseKey(instrument.id, 'fuseA')) ? 'blown' : 'ok',
    unverified: !verifiedNodes(wiring.vohm) || !verifiedNodes(wiring.com),
  };
  if (panel.mode === 'off' || range === undefined) return base;

  const invalid = (reason: NonNullable<DmmDisplay['reason']>): DmmDisplay => ({
    ...base,
    state: 'invalid',
    reason,
    text: '----',
  });
  const overload = (extra: Partial<DmmDisplay> = {}): DmmDisplay => ({
    ...base,
    ...extra,
    state: 'overload',
    text: 'OL',
  });
  const shows = (
    value: number,
    unit: 'V' | 'A' | 'Ω',
    scale: 'milli' | 'base' | 'ohm',
    extra: Partial<DmmDisplay> = {},
    at: number = index,
  ): DmmDisplay => {
    const used = ranges[at] ?? range;
    const placed = { rangeIndex: at, fullScale: used.fullScale };
    if (Math.abs(value) > used.fullScale * (1 + 1e-9))
      return overload({ value, ...placed, ...extra });
    const shown = roundToStep(value, used.step);
    const text = formatReading(shown, used.step, unit, scale);
    return {
      ...base,
      ...placed,
      ...extra,
      state: 'ok',
      value,
      shown,
      text: text.text,
      unit: text.unit,
    };
  };

  if (jackMismatch(panel.mode, wiring.plugged)) return invalid('jack-mismatch');

  switch (panel.mode) {
    case 'vdc': {
      const v = between(solved, wiring.vohm, wiring.com);
      return v === undefined ? invalid('failed') : shows(v, 'V', 'base');
    }
    case 'madc':
    case 'adc': {
      const element = panel.mode === 'madc' ? wiring.shuntMa : wiring.shuntA;
      const node = panel.mode === 'madc' ? wiring.ma : wiring.a10;
      const plugged = panel.mode === 'madc' ? wiring.plugged.ma : wiring.plugged.a10;
      const shunt = panel.mode === 'madc' ? DMM_MODEL.milliampShunt : DMM_MODEL.ampShunt;
      if (!plugged) return shows(0, 'A', panel.mode === 'madc' ? 'milli' : 'base');
      // A blown fuse is an open circuit: the meter reads nothing, and the console says why.
      const current = element === undefined ? 0 : shuntCurrent(solved, element, node);
      if (current === undefined) return invalid('failed');
      // Current ranges change nothing in the circuit, so the best one is chosen from the reading itself.
      return shows(
        current,
        'A',
        panel.mode === 'madc' ? 'milli' : 'base',
        { burden: Math.abs(current) * shunt },
        panel.range === 'auto' ? neededRange(ranges, current) : index,
      );
    }
    case 'ohm':
    case 'cont': {
      if (wiring.ohm === 'energised') return invalid('energised');
      if (wiring.ohm === 'open') return overload();
      const current = panel.mode === 'cont' ? DMM_MODEL.continuityCurrent : ohmTestCurrent(index);
      if (wiring.vohm === wiring.com)
        return shows(0, 'Ω', 'ohm', {
          testCurrent: current,
          testVolts: 0,
          beep: panel.mode === 'cont',
        });
      const volts = between(solved, wiring.vohm, wiring.com);
      if (volts === undefined) return invalid('failed');
      const ohms = volts / current;
      return shows(ohms, 'Ω', 'ohm', {
        testCurrent: current,
        testVolts: volts,
        beep: panel.mode === 'cont' && ohms <= DMM_MODEL.continuityThreshold,
      });
    }
  }
}

function psuDisplay(
  instrument: PlacedInstrument,
  compiled: Compiled,
  solved: Solved,
  verified: boolean,
): PsuDisplay {
  const panel = psuPanel(instrument);
  const wiring = compiled.supplies.get(instrument.id)!;
  const blank: PsuDisplay = {
    kind: 'psu',
    powered: panel.power,
    outputOn: panel.output,
    mode: 'off',
    volts: 0,
    amps: 0,
    watts: 0,
    preset: false,
    voltsText: '',
    ampsText: '',
    unverified: false,
    failed: false,
  };
  if (!panel.power) return blank;
  const text = (volts: number, amps: number): Pick<PsuDisplay, 'voltsText' | 'ampsText'> => ({
    voltsText: volts.toFixed(2),
    ampsText: amps.toFixed(3),
  });
  if (!wiring.active) {
    return { ...blank, volts: panel.voltage, preset: true, ...text(panel.voltage, 0) };
  }
  if (wiring.limiting && wiring.shorted) {
    // The posts are joined: the voltage is nothing and the whole limit circulates.
    return {
      ...blank,
      mode: 'CC',
      amps: panel.currentLimit,
      ...text(0, roundToStep(panel.currentLimit, PSU_MODEL.currentStep)),
      unverified: !verified,
    };
  }
  const volts = between(solved, wiring.pos, wiring.neg);
  const island = islandFor(solved, wiring.pos);
  if (volts === undefined || island === undefined) {
    return {
      ...blank,
      mode: wiring.limiting ? 'CC' : 'CV',
      failed: true,
      voltsText: '--.--',
      ampsText: '-.---',
    };
  }
  const amps = wiring.limiting
    ? wiring.shorted
      ? panel.currentLimit
      : panel.currentLimit - volts * PSU_MODEL.shuntConductance
    : (island.elements.get(`${instrument.ref}.Rout`)?.current ?? 0);
  const v = roundToStep(volts, PSU_MODEL.voltageStep);
  const a = roundToStep(amps, PSU_MODEL.currentStep);
  return {
    ...blank,
    mode: wiring.limiting ? 'CC' : 'CV',
    volts,
    amps,
    watts: volts * amps,
    ...text(v, a),
    unverified: !verified,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The whole bench

function other(compiled: Compiled, node: string, except: string): Set<string> {
  const owners = new Set<string>();
  for (const e of compiled.elements) {
    if (e.owner.id === except) continue;
    if (Object.values(e.element.nodes).includes(node)) owners.add(`${e.owner.kind}:${e.owner.id}`);
  }
  return owners;
}

export function simulate(doc: BenchDocument, res: NetResolution = resolveNets(doc)): BenchSolution {
  const s: Settling = {
    state: { blown: new Set(), limiting: new Set(), range: new Map() },
    held: new Set(),
    damage: [],
  };
  for (const instrument of doc.instruments) {
    if (instrument.type !== 'dmm') continue;
    const panel = dmmPanel(instrument);
    if (panel.fuseMa === 'blown') s.state.blown.add(fuseKey(instrument.id, 'fuseMa'));
    if (panel.fuseA === 'blown') s.state.blown.add(fuseKey(instrument.id, 'fuseA'));
  }

  let compiled = compile(doc, res, asState(s.state));
  let solved = solveCompiled(compiled, res);
  const first = {
    compiled,
    solved,
    state: {
      blown: new Set(s.state.blown),
      limiting: new Set<string>(),
      range: new Map<string, number>(),
    },
  };
  let passes = 1;
  let settled = false;
  while (passes <= MAX_PASSES) {
    if (!settleOnce(doc, compiled, solved, s)) {
      settled = true;
      break;
    }
    passes += 1;
    compiled = compile(doc, res, asState(s.state));
    solved = solveCompiled(compiled, res);
  }

  const state = asState(s.state);
  const findings: SimFinding[] = [];
  const displays: Record<string, InstrumentDisplay> = {};
  const verifiedAt = (node: string): boolean => {
    const island = islandFor(solved, node);
    return (
      island === undefined || (island.result.status === 'ok' && island.result.verification.verified)
    );
  };

  for (const instrument of doc.instruments) {
    if (instrument.type === 'psu') {
      const wiring = compiled.supplies.get(instrument.id)!;
      const display = psuDisplay(instrument, compiled, solved, verifiedAt(wiring.pos));
      displays[instrument.id] = display;
      if (display.mode === 'CC' && !display.failed) {
        const panel = psuPanel(instrument);
        findings.push({
          code: 'PSU_CURRENT_LIMIT',
          severity: 'warning',
          objects: [objectOf(instrument)],
          params: {
            ref: instrument.ref,
            limit: panel.currentLimit,
            volts: display.volts,
            setVolts: panel.voltage,
          },
        });
      }
      if (s.held.has(instrument.id)) {
        findings.push({
          code: 'PSU_OUTPUT_BOUNDARY',
          severity: 'warning',
          objects: [objectOf(instrument)],
          params: { ref: instrument.ref },
        });
      }
    }
    if (instrument.type === 'dmm') {
      const wiring = compiled.meters.get(instrument.id)!;
      const display = dmmDisplay(instrument, wiring, solved, state, verifiedAt);
      displays[instrument.id] = display;
      findings.push(...meterFindings(instrument, wiring, display, compiled, first, doc, res));
    }
  }

  for (const [id, fuse] of [...state.blown].map(
    (k) => k.split(':') as [string, 'fuseMa' | 'fuseA'],
  )) {
    const instrument = doc.instruments.find((i) => i.id === id);
    if (instrument === undefined) continue;
    findings.push({
      code: 'FUSE_BLOWN',
      severity: 'warning',
      objects: [objectOf(instrument)],
      params: {
        ref: instrument.ref,
        jack: fuse === 'fuseMa' ? 'mA' : '10A',
        rating: fuse === 'fuseMa' ? DMM_MODEL.milliampFuse : DMM_MODEL.ampFuse,
      },
    });
  }

  for (const part of compiled.notModelled) {
    findings.push({
      code: 'PART_NOT_MODELLED',
      severity: 'info',
      objects: [{ kind: 'part', id: part.id }],
      params: { ref: part.ref },
    });
  }

  let verified = true;
  const netVoltage: Record<string, number> = {};
  const references: BenchSolution['references'] = {};
  solved.islands.forEach((island, i) => {
    const involved = compiled.elements
      .filter((e) => Object.values(e.element.nodes).some((n) => island.nodes.includes(n)))
      .map((e) => e.owner);
    const objects: ObjectRef[] = [];
    for (const o of involved) {
      if (!objects.some((x) => x.kind === o.kind && x.id === o.id))
        objects.push({ kind: o.kind, id: o.id });
    }
    if (island.result.status === 'failed') {
      verified = false;
      findings.push({
        code: 'SOLVE_FAILED',
        severity: 'warning',
        objects,
        params: { island: i + 1, message: failureText(island.result) },
      });
      return;
    }
    if (!island.result.verification.verified) {
      verified = false;
      findings.push({
        code: 'SOLVE_UNVERIFIED',
        severity: 'warning',
        objects,
        params: {
          island: i + 1,
          failed: island.result.verification.checks
            .filter((c) => !c.passed)
            .map((c) => c.label)
            .join(', '),
        },
      });
    }
    for (const [node, volts] of island.voltage) if (/^n\d+$/.test(node)) netVoltage[node] = volts;
    if (/^n\d+$/.test(island.reference)) references[island.reference] = island.referenceBy;
  });
  if (!settled) {
    findings.push({ code: 'NOT_SETTLED', severity: 'warning', objects: [], params: { passes } });
  }

  const blown = [...state.blown]
    .map((k) => k.split(':') as [string, 'fuseMa' | 'fuseA'])
    .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))
    .map(([instrumentId, fuse]) => ({ instrumentId, fuse }));
  return {
    displays,
    findings,
    damage: s.damage,
    blown,
    passes,
    settled,
    verified,
    netVoltage,
    references,
  };
}

function meterFindings(
  instrument: PlacedInstrument,
  wiring: MeterWiring,
  display: DmmDisplay,
  compiled: Compiled,
  first: { compiled: Compiled; solved: Solved; state: SimState },
  doc: BenchDocument,
  res: NetResolution,
): SimFinding[] {
  const out: SimFinding[] = [];
  const panel = dmmPanel(instrument);
  const objects = [objectOf(instrument)];
  const p = wiring.plugged;
  const ref = instrument.ref;

  if (display.reason === 'jack-mismatch') {
    out.push({
      code: 'METER_JACK_MISMATCH',
      severity: 'warning',
      objects,
      params: {
        ref,
        mode: panel.mode,
        jacks: [p.vohm && 'VΩ', p.ma && 'mA', p.a10 && '10A'].filter(Boolean).join(', '),
      },
    });
  }
  if (display.reason === 'energised') {
    out.push({
      code: 'ENERGISED_RESISTANCE_MEASUREMENT',
      severity: 'warning',
      objects,
      params: { ref },
    });
  }
  if (display.state === 'overload' && panel.range !== 'auto' && display.value !== undefined) {
    out.push({
      code: 'RANGE_EXCEEDED',
      severity: 'info',
      objects,
      params: {
        ref,
        value: display.value,
        fullScale: display.fullScale,
        unit:
          panel.mode === 'vdc' ? 'V' : panel.mode === 'madc' || panel.mode === 'adc' ? 'A' : 'Ω',
      },
    });
  }

  // A voltmeter that is the only thing on each side of its probe points is in the middle of a branch: it passes the
  // whole branch current, which its 10 megohm lets through almost none of.
  if (
    panel.mode === 'vdc' &&
    wiring.inputResistance !== undefined &&
    p.vohm &&
    p.com &&
    wiring.vohm !== wiring.com
  ) {
    const a = other(compiled, wiring.vohm, instrument.id);
    const b = other(compiled, wiring.com, instrument.id);
    if (a.size === 1 && b.size === 1 && [...a][0] !== [...b][0]) {
      out.push({
        code: 'VOLTMETER_IN_SERIES',
        severity: 'warning',
        objects,
        params: { ref, reading: display.value ?? 0 },
      });
    }
  }

  // An ammeter with next to nothing between its probe points is across a source: it is a short circuit with a fuse.
  // That is read from the first solve, before the fuse opened, with and without the meter's shunt.
  if (panel.mode === 'madc' || panel.mode === 'adc') {
    const ma = panel.mode === 'madc';
    const element = ma
      ? first.compiled.meters.get(instrument.id)?.shuntMa
      : first.compiled.meters.get(instrument.id)?.shuntA;
    const node = ma ? wiring.ma : wiring.a10;
    const shunt = ma ? DMM_MODEL.milliampShunt : DMM_MODEL.ampShunt;
    const current = shuntCurrent(first.solved, element, node);
    if (element !== undefined && current !== undefined && Math.abs(current) > EPS) {
      const bare = compile(doc, res, first.state, { withoutShunt: new Set([instrument.id]) });
      const solvedBare = solveCompiled(bare, res);
      const open = between(solvedBare, node, wiring.com);
      if (open !== undefined) {
        const resistance = Math.abs(open) / Math.abs(current) - shunt;
        if (resistance <= DMM_MODEL.parallelFactor * shunt) {
          out.push({
            code: 'AMMETER_IN_PARALLEL',
            severity: 'warning',
            objects,
            params: {
              ref,
              current: Math.abs(current),
              volts: Math.abs(open),
              ohms: Math.max(0, resistance),
            },
          });
        }
      }
    }
  }
  return out;
}

/**
 * The part of a bench that the electrical result depends on, as a string. Where things are drawn is not in it, so
 * moving a part or bending a wire does not ask for a new solution (docs/virtual-lab/04 section 3: the connectivity
 * hash). Seatings, wires' ends, values, the settings of the instruments and the fuses are.
 */
export function electricalKey(doc: BenchDocument): string {
  return JSON.stringify([
    doc.boards.map((b) => [b.id, b.model]),
    doc.parts.map((p) => [p.id, p.type, p.ref, p.params, p.seating ?? null]),
    doc.instruments.map((i) => [i.id, i.type, i.ref, i.panel]),
    doc.wires.map((w) => [w.id, w.a, w.b]),
  ]);
}

/**
 * The bench with the fuses that opened while it settled written into the panels of the meters, so that the damage is
 * part of what is saved. The same document when nothing was damaged.
 */
export function withDamage(doc: BenchDocument, damage: readonly DamageEvent[]): BenchDocument {
  if (damage.length === 0) return doc;
  return {
    ...doc,
    instruments: doc.instruments.map((i) => {
      const hit = damage.filter((d) => d.instrumentId === i.id);
      return hit.length === 0
        ? i
        : { ...i, panel: { ...i.panel, ...Object.fromEntries(hit.map((d) => [d.fuse, 'blown'])) } };
    }),
  };
}

import { GROUND_NODE, solveOperatingPoint } from '@eee/circuit-engine';
import type { Circuit, DCResult, DCSolved, Diagnostic, Element } from '@eee/circuit-engine';
import { objectDef } from './catalogue.ts';
import { EARTH_VERTEX, jackVertex, terminalVertex } from './connectivity.ts';
import type { NetResolution } from './connectivity.ts';
import type { BenchDocument, PlacedInstrument, PlacedPart } from './document.ts';
import {
  DMM_MODEL,
  PSU_MODEL,
  SCOPE_MODEL,
  dmmPanel,
  fgenMean,
  fgenPanel,
  fgenSource,
  ohmTestCurrent,
  psuPanel,
  scopePanel,
} from './instruments.ts';
import type { ScopeChannelKey } from './instruments.ts';
import {
  HIGH_DROP,
  HIGH_RESISTANCE,
  INPUT_PULL_UP,
  LOGIC_DEVICES,
  LOW_RESISTANCE,
  LOW_VOLTS,
  UNDEFINED_RESISTANCE,
  UNDEFINED_VOLTS,
} from './logic.ts';
import type { Drive } from './logic.ts';
import { LATCH_MODELS, latchKind } from './components/latch.ts';
import { compileMains } from './ac/mains.ts';
import type { MainsWiring } from './ac/mains.ts';
import { compileAnalog, compileAnalyzer, compileLcr } from './meters/compile.ts';
import type { AnalogWiring, AnalyzerWiring, LcrWiring } from './meters/compile.ts';
import { STATELESS } from './components/models.ts';
import { OPAMP_MODELS, opampElements } from './opamp.ts';
import { REGULATOR_MODELS, regulatorElements } from './regulator.ts';
import {
  BJT_MODELS,
  DIODE_MODELS,
  MOSFET_MODELS,
  ZENER_FORWARD,
  diodeElements,
  ledModel,
} from './semiconductors.ts';

/**
 * The bench as a netlist (docs/virtual-lab/04 sections 4 and 5), and the solve of each island of it. Pure: a bench,
 * its nets and a state in, circuits and their solutions out. The state holds what the instruments decided while
 * settling (a supply limiting, a fuse blown, a range chosen), and `simulate.ts` owns it.
 */

/** What is decided while the bench settles. */
export interface SimState {
  /** The fuses that are open: `instrumentId:fuseMa` or `instrumentId:fuseA`. */
  blown: ReadonlySet<string>;
  /** Parts that have failed open from too much stress, by part id. */
  failed: ReadonlySet<string>;
  /** Supplies in constant-current mode. */
  limiting: ReadonlySet<string>;
  /** Supplies whose overcurrent trip has switched the output off. */
  tripped: ReadonlySet<string>;
  /** The range chosen by auto-range, by multimeter. It only goes up while settling. */
  range: ReadonlyMap<string, number>;
  /** What each logic part drives and remembers, by part id. */
  logic: ReadonlyMap<string, LogicRun>;
}

/** The state of one logic part while the bench settles: what each output pin drives, its memory, and its supply. */
export interface LogicRun {
  drives: Readonly<Record<string, Drive>>;
  state: number;
  clock: number;
  mode: 'off' | 'range' | 'ok';
}

export const fuseKey = (instrumentId: string, fuse: 'fuseMa' | 'fuseA'): string =>
  `${instrumentId}:${fuse}`;

export interface Owner {
  kind: 'part' | 'instrument';
  id: string;
}

export interface SimElement {
  element: Element;
  owner: Owner;
}

/** Where the jacks of a multimeter are, as nodes, and what its elements are called. */
export interface MeterWiring {
  vohm: string;
  com: string;
  ma: string;
  a10: string;
  plugged: { vohm: boolean; com: boolean; ma: boolean; a10: boolean };
  /** The ids of the elements it put in the netlist, when it did. */
  inputResistance?: string;
  shuntMa?: string;
  shuntA?: string;
  testSource?: string;
  /** Resistance modes: why there is no test source. */
  ohm?: 'ready' | 'open' | 'energised';
}

export interface PsuWiring {
  pos: string;
  neg: string;
  internal: string;
  /** Whether it is driving, and in which mode. */
  active: boolean;
  limiting: boolean;
  /** The two posts are on one conductor. */
  shorted: boolean;
}

/** What the function generator put in the netlist. */
export interface GeneratorWiring {
  out: string;
  /** The chassis, which is the return of the output. */
  earth: string;
  /** Whether the output is on, so that the source is in the netlist. */
  active: boolean;
  source?: string;
}

/** One channel of an oscilloscope: where its probe is and what it loads. */
export interface ScopeChannelWiring {
  key: ScopeChannelKey;
  /** The tip of the probe. */
  tip: string;
  /** Where the amplifier sees the signal: the tip, or the far side of the coupling capacitor. */
  input: string;
  /** Whether the channel is on, its tip is plugged in and it is not grounded: it is in the netlist. */
  connected: boolean;
  /** The tip is on something, whatever the coupling. */
  tipPlugged: boolean;
}

export interface ScopeWiring {
  /** The chassis the clips are on. */
  earth: string;
  /** Whether anything is on an earthed jack, which gives the clips something to return through. */
  earthed: boolean;
  channels: [ScopeChannelWiring, ScopeChannelWiring];
}

export interface Compiled {
  elements: SimElement[];
  generators: Map<string, GeneratorWiring>;
  scopes: Map<string, ScopeWiring>;
  /** The two terminals of each 9 V battery in the circuit, as nodes. */
  batteries: Map<string, { ref: string; plus: string; minus: string }>;
  meters: Map<string, MeterWiring>;
  supplies: Map<string, PsuWiring>;
  /** Parts that are in the circuit but have no model yet. */
  notModelled: PlacedPart[];
  /** The logic parts in the circuit, with the node of each of their pins. */
  logic: Map<string, LogicWiring>;
  /** The parts that remember (relays, thyristors, 555s) in the circuit, with the node of each pin. */
  latches: Map<string, LatchWiring>;
  /** The analog meters, the LCR meters and the logic analyzers (Phase 5), by instrument. */
  analogs: Map<string, AnalogWiring>;
  lcrs: Map<string, LcrWiring>;
  analyzers: Map<string, AnalyzerWiring>;
  /** The mains supplies (Phase 6). */
  mains: Map<string, MainsWiring>;
}

export interface LatchWiring {
  partId: string;
  ref: string;
  kind: string;
  /** The node of each pin, by pin name. */
  nodes: Record<string, string>;
  params: Record<string, number | string | boolean>;
}

export interface LogicWiring {
  partId: string;
  ref: string;
  device: string;
  /** The node of each pin of the package, by pin name. */
  nodes: Record<string, string>;
}

export interface CompileOptions {
  /**
   * `dc` (the default) leaves capacitors out and gives the generator its mean value: the bench as a meter in a DC mode
   * sees it. `dynamic` keeps the capacitors and the generator's waveform, for the time and phasor solves.
   */
  analysis?: 'dc' | 'dynamic';
  /** Leave out the shunt of these multimeters, to see what the points would be without them. */
  withoutShunt?: ReadonlySet<string>;
  /** The LCR meter that is measuring, and the resistance in series with its test source. No other puts a source in the netlist. */
  lcr?: { id: string; ohms: number };
}

/** Part types that have a DC model in this release. */
const MODELLED = new Set([
  'resistor',
  'potentiometer',
  'capacitor',
  'capacitor-electrolytic',
  'inductor',
  'switch',
  'battery-9v',
  'diode',
  'zener',
  'led',
  'transistor-npn',
  'transistor-pnp',
  'mosfet-n',
  'regulator',
  // Phase 4: the component library.
  ...Object.keys(STATELESS),
  'relay',
  'scr',
  'triac',
]);
/** An IC is in the calculation when it is an op-amp (8 pins) or a logic part (14 pins); the generic one is only a shape. */
export const isModelled = (
  type: string,
  params?: Record<string, number | string | boolean>,
): boolean => {
  if (MODELLED.has(type)) return true;
  const device = params?.['device'];
  if (typeof device !== 'string') return false;
  return (
    (type === 'ic-dip8' && (device === 'LM741' || device === 'LM358' || device === 'NE555')) ||
    (type === 'ic-dip14' && (device in LOGIC_DEVICES || device === 'LM324')) ||
    (type === 'ic-dip16' && device in LOGIC_DEVICES)
  );
};

/** The internal resistance of the 9 V battery, a default of the teaching bench. */
export const BATTERY_RESISTANCE = 1;

const naturalKey = (s: string): (string | number)[] =>
  s.split(/(\d+)/).map((x, i) => (i % 2 === 1 ? Number(x) : x));

export function naturalCompare(a: string, b: string): number {
  const ka = naturalKey(a);
  const kb = naturalKey(b);
  for (let i = 0; i < Math.min(ka.length, kb.length); i += 1) {
    const x = ka[i]!;
    const y = kb[i]!;
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x - y;
    return String(x) < String(y) ? -1 : 1;
  }
  return ka.length - kb.length;
}

/**
 * The factor a part's value is multiplied by when the bench samples tolerances. It comes from the seed of the bench and
 * the id of the part alone, so the same bench has the same parts on every run and in every browser, and a part keeps
 * its value when another is added.
 */
export function toleranceFactor(seed: number, id: string, percent: number): number {
  let h = 2166136261 ^ seed;
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  // One step of mulberry32.
  let t = (h + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const unit = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return 1 + (percent / 100) * (2 * unit - 1);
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

/** The types that conduct DC between their terminals, for finding out whether two points are joined at all. */
const CONDUCTS = new Set(['resistor', 'inductor', 'short', 'switch', 'dc_voltage']);

export function compile(
  doc: BenchDocument,
  res: NetResolution,
  state: SimState,
  options: CompileOptions = {},
): Compiled {
  const nodeOf = (vertex: string): string => res.netOf.get(vertex) ?? `x:${vertex}`;
  const plugged = (vertex: string): boolean => res.netOf.has(vertex);
  const attached = new Map(
    res.nets.map((net) => [net.id, net.terminals.length + net.jacks.length]),
  );
  const elements: SimElement[] = [];
  const notModelled: PlacedPart[] = [];
  const batteries: Compiled['batteries'] = new Map();
  const logic: Compiled['logic'] = new Map();
  const latches: Compiled['latches'] = new Map();

  for (const part of doc.parts) {
    const def = objectDef(part.type);
    if (def === undefined) continue;
    // A part that has failed is an open circuit.
    if (part.params['damaged'] === true || state.failed.has(part.id)) continue;
    // A part is in the circuit when its leads are seated, or when a clip is on one of them.
    if (!def.terminals.some((t) => res.netOf.has(terminalVertex(part.id, t.name)))) continue;
    if (!isModelled(part.type, part.params)) {
      notModelled.push(part);
      continue;
    }
    const owner: Owner = { kind: 'part', id: part.id };
    const node = (name: string): string => nodeOf(terminalVertex(part.id, name));
    // A pin is wired when something besides the part is on its net: a seated part has a net at each pin whether or not anything else does.
    const wired = (name: string): boolean => {
      const id = res.netOf.get(terminalVertex(part.id, name));
      return id !== undefined && (attached.get(id) ?? 0) > 1;
    };
    const number = (key: string, fallback: number): number => {
      const v = part.params[key];
      return typeof v === 'number' ? v : fallback;
    };
    const pair = (a: string, b: string, element: Element): void => {
      // A part with both leads on one conductor has no effect on the circuit. The check names it.
      if (element.nodes[a] !== element.nodes[b]) elements.push({ element, owner });
    };
    // The parts that remember are the circuit of their state, and are read again once it is solved.
    const kind = latchKind(part.type, part.params);
    if (kind !== undefined) {
      const text = (key: string, fallback: string): string => {
        const v = part.params[key];
        return typeof v === 'string' ? v : fallback;
      };
      const memory = state.logic.get(part.id)?.state ?? number('state', 0);
      for (const element of LATCH_MODELS[kind]!.elements(
        {
          ref: part.ref,
          node,
          number,
          text,
          bool: (key) => part.params[key] === true,
          analysis: options.analysis ?? 'dc',
        },
        memory,
      ))
        elements.push({ element, owner });
      latches.set(part.id, {
        partId: part.id,
        ref: part.ref,
        kind,
        nodes: Object.fromEntries(def.terminals.map((t) => [t.name, node(t.name)])),
        params: part.params,
      });
      continue;
    }
    switch (part.type) {
      case 'resistor': {
        const nodes = { A: node('A'), B: node('B') };
        pair('A', 'B', {
          id: part.ref,
          type: 'resistor',
          nodes,
          params: {
            resistance:
              number('resistance', 1000) *
              (doc.settings.toleranceMode === 'sampled'
                ? toleranceFactor(doc.seed, part.id, number('tolerance', 5))
                : 1),
          },
        });
        break;
      }
      case 'potentiometer': {
        const total = number('resistance', 10000);
        const fraction = Math.min(1, Math.max(0, number('position', 50) / 100));
        const a = node('A');
        const w = node('W');
        const b = node('B');
        for (const [suffix, from, to, share] of [
          ['AW', a, w, fraction],
          ['WB', w, b, 1 - fraction],
        ] as const) {
          if (from === to) continue;
          // A wiper at an end of the track is a wire to that end.
          elements.push(
            share <= 0
              ? {
                  element: {
                    id: `${part.ref}.${suffix}`,
                    type: 'short',
                    nodes: { A: from, B: to },
                    params: {},
                  },
                  owner,
                }
              : resistor(`${part.ref}.${suffix}`, from, to, total * share, owner),
          );
        }
        break;
      }
      case 'capacitor':
      case 'capacitor-electrolytic':
        // A capacitor is an open circuit in DC, so the DC solve leaves it out. Leaving it out also keeps a lead that
        // floats from making the solver refuse the whole circuit. The dynamic solves bring it back.
        if (options.analysis === 'dynamic')
          pair('A', 'B', {
            id: part.ref,
            type: 'capacitor',
            nodes: {
              A: node(part.type === 'capacitor' ? 'A' : '+'),
              B: node(part.type === 'capacitor' ? 'B' : '-'),
            },
            params: { capacitance: number('capacitance', 1e-7) },
          });
        break;
      case 'inductor':
        pair('A', 'B', {
          id: part.ref,
          type: 'inductor',
          nodes: { A: node('A'), B: node('B') },
          params: { inductance: number('inductance', 1e-3) },
        });
        break;
      case 'switch':
        if (part.params['closed'] === true)
          pair('A', 'B', {
            id: part.ref,
            type: 'switch',
            nodes: { A: node('1'), B: node('2') },
            params: { closed: true },
          });
        break;
      case 'diode':
      case 'zener':
      case 'led': {
        const anode = node('A');
        const cathode = node('K');
        // A diode with both leads on one conductor does nothing.
        if (anode === cathode) break;
        const text = (key: string, fallback: string): string => {
          const v = part.params[key];
          return typeof v === 'string' ? v : fallback;
        };
        const parts =
          part.type === 'diode'
            ? diodeElements(
                part.ref,
                'diode',
                anode,
                cathode,
                DIODE_MODELS[text('model', '1N4148')] ?? DIODE_MODELS['1N4148']!,
              )
            : part.type === 'zener'
              ? diodeElements(part.ref, 'zener', anode, cathode, ZENER_FORWARD, {
                  breakdownVoltage: number('breakdownVoltage', 5.1),
                })
              : diodeElements(part.ref, 'led', anode, cathode, ledModel(text('colour', 'red')), {
                  color: text('colour', 'red'),
                });
        if (parts.resistor !== undefined) elements.push({ element: parts.resistor, owner });
        elements.push({ element: parts.device, owner });
        break;
      }
      case 'transistor-npn':
      case 'transistor-pnp': {
        const model =
          BJT_MODELS[typeof part.params['model'] === 'string' ? part.params['model'] : ''];
        const fallback =
          part.type === 'transistor-npn' ? BJT_MODELS['2N3904']! : BJT_MODELS['2N3906']!;
        elements.push({
          element: {
            id: part.ref,
            type: part.type === 'transistor-npn' ? 'bjt_npn' : 'bjt_pnp',
            nodes: { C: node('C'), B: node('B'), E: node('E') },
            params: { ...(model ?? fallback) },
          },
          owner,
        });
        break;
      }
      case 'mosfet-n': {
        const model =
          MOSFET_MODELS[typeof part.params['model'] === 'string' ? part.params['model'] : ''];
        elements.push({
          element: {
            id: part.ref,
            type: 'mosfet_n',
            nodes: { D: node('D'), G: node('G'), S: node('S') },
            params: { ...(model ?? MOSFET_MODELS['2N7000']!) },
          },
          owner,
        });
        break;
      }
      case 'ic-dip8': {
        const device = String(part.params['device']);
        const model = OPAMP_MODELS[device];
        if (model === undefined) break;
        const common = { vp: node(device === 'LM358' ? '8' : '7'), vn: node('4') };
        const units =
          device === 'LM358'
            ? [
                { suffix: '1', inp: '3', inn: '2', out: '1' },
                { suffix: '2', inp: '5', inn: '6', out: '7' },
              ]
            : [{ suffix: '', inp: '3', inn: '2', out: '6' }];
        units.forEach((unit, k) => {
          for (const element of opampElements(
            `${part.ref}${unit.suffix}`,
            { ...common, inp: node(unit.inp), inn: node(unit.inn), out: node(unit.out) },
            model,
            {
              dynamic: options.analysis === 'dynamic',
              supplyCurrent: k === 0,
              connected: { inp: wired(unit.inp), inn: wired(unit.inn), out: wired(unit.out) },
            },
          ))
            elements.push({ element, owner });
        });
        break;
      }
      case 'regulator': {
        const model = REGULATOR_MODELS[String(part.params['model'])] ?? REGULATOR_MODELS['7805']!;
        for (const element of regulatorElements(
          part.ref,
          { inp: node('IN'), com: node('COM'), out: node('OUT') },
          model,
        ))
          elements.push({ element, owner });
        break;
      }
      case 'ic-dip14':
      case 'ic-dip16': {
        if (part.params['device'] === 'LM324') {
          const model = OPAMP_MODELS['LM324']!;
          const common = { vp: node('4'), vn: node('11') };
          [
            { suffix: '1', inp: '3', inn: '2', out: '1' },
            { suffix: '2', inp: '5', inn: '6', out: '7' },
            { suffix: '3', inp: '10', inn: '9', out: '8' },
            { suffix: '4', inp: '12', inn: '13', out: '14' },
          ].forEach((unit, k) => {
            for (const element of opampElements(
              `${part.ref}${unit.suffix}`,
              { ...common, inp: node(unit.inp), inn: node(unit.inn), out: node(unit.out) },
              model,
              {
                dynamic: options.analysis === 'dynamic',
                supplyCurrent: k === 0,
                connected: { inp: wired(unit.inp), inn: wired(unit.inn), out: wired(unit.out) },
              },
            ))
              elements.push({ element, owner });
          });
          break;
        }
        const device = LOGIC_DEVICES[String(part.params['device'])];
        if (device === undefined) break;
        const pins = def.terminals.map((t) => t.name);
        logic.set(part.id, {
          partId: part.id,
          ref: part.ref,
          device: device.name,
          nodes: Object.fromEntries(pins.map((pin) => [pin, node(pin)])),
        });
        const vcc = node(device.vcc);
        const gnd = node(device.gnd);
        // The supply current: a resistance across the supply pins that takes it at five volts.
        if (vcc !== gnd)
          elements.push(resistor(`${part.ref}.Rq`, vcc, gnd, 5 / device.supplyCurrent, owner));
        // An input left alone is pulled to the supply, and reads high.
        for (const pin of device.inputs) {
          if (node(pin) !== vcc)
            elements.push(resistor(`${part.ref}.Ri${pin}`, node(pin), vcc, INPUT_PULL_UP, owner));
        }
        // An output is a source and a resistance. What it is depends on what the pin drives.
        const run = state.logic.get(part.id);
        for (const pin of device.outputs) {
          const drive = run?.drives[pin] ?? 'Z';
          if (drive === 'Z') continue;
          const inner = `x:${part.ref}.o${pin}`;
          const source =
            drive === 'H'
              ? { P: vcc, N: inner, volts: HIGH_DROP, ohms: HIGH_RESISTANCE }
              : drive === 'L'
                ? { P: inner, N: gnd, volts: LOW_VOLTS, ohms: LOW_RESISTANCE }
                : { P: inner, N: gnd, volts: UNDEFINED_VOLTS, ohms: UNDEFINED_RESISTANCE };
          elements.push({
            element: {
              id: `${part.ref}.Vo${pin}`,
              type: 'dc_voltage',
              nodes: { P: source.P, N: source.N },
              params: { voltage: source.volts },
            },
            owner,
          });
          elements.push(resistor(`${part.ref}.Ro${pin}`, inner, node(pin), source.ohms, owner));
        }
        break;
      }
      case 'battery-9v': {
        const plus = node('+');
        const minus = node('-');
        const inner = `x:${part.ref}.int`;
        batteries.set(part.id, { ref: part.ref, plus, minus });
        elements.push(
          {
            element: {
              id: `${part.ref}.V`,
              type: 'dc_voltage',
              nodes: { P: plus, N: inner },
              params: { voltage: number('voltage', 9) },
            },
            owner,
          },
          resistor(`${part.ref}.Rint`, minus, inner, BATTERY_RESISTANCE, owner),
        );
        break;
      }
      default: {
        const build = STATELESS[part.type];
        if (build === undefined) break;
        const text = (key: string, fallback: string): string => {
          const v = part.params[key];
          return typeof v === 'string' ? v : fallback;
        };
        for (const element of build({
          ref: part.ref,
          node,
          number,
          text,
          bool: (key) => part.params[key] === true,
          analysis: options.analysis ?? 'dc',
          ...(plugged(EARTH_VERTEX) && { earth: nodeOf(EARTH_VERTEX) }),
        }))
          elements.push({ element, owner });
        break;
      }
    }
  }

  // A lead in a hole touches the strip through a contact. With a resistance set for contacts, it is one resistor each.
  if (doc.settings.contactResistance > 0) {
    for (const c of res.graph.contacts) {
      const part = doc.parts.find((p) => p.id === c.partId);
      if (part === undefined || !elements.some((e) => e.owner.id === part.id)) continue;
      const lead = nodeOf(c.lead);
      const strip = nodeOf(c.strip);
      if (lead !== strip)
        elements.push(
          resistor(`${part.ref}.c${c.terminal}`, strip, lead, doc.settings.contactResistance, {
            kind: 'part',
            id: part.id,
          }),
        );
    }
  }

  const supplies = new Map<string, PsuWiring>();
  const meters = new Map<string, MeterWiring>();
  const generators = new Map<string, GeneratorWiring>();
  const scopes = new Map<string, ScopeWiring>();
  const analogs = new Map<string, AnalogWiring>();
  const lcrs = new Map<string, LcrWiring>();
  const analyzers = new Map<string, AnalyzerWiring>();
  const mains = new Map<string, MainsWiring>();
  for (const instrument of doc.instruments) {
    if (instrument.type === 'mains')
      mains.set(
        instrument.id,
        compileMains(instrument, nodeOf, options.analysis ?? 'dc', elements),
      );
    if (instrument.type === 'avm' || instrument.type === 'aam')
      analogs.set(instrument.id, compileAnalog(instrument, nodeOf, plugged, options, elements));
    if (instrument.type === 'lcr')
      lcrs.set(instrument.id, compileLcr(instrument, nodeOf, plugged, options, elements));
    if (instrument.type === 'la')
      analyzers.set(instrument.id, compileAnalyzer(instrument, nodeOf, plugged, elements));
    if (instrument.type === 'psu') compilePsu(instrument, nodeOf, state, elements, supplies);
    if (instrument.type === 'fgen')
      generators.set(
        instrument.id,
        compileFgen(instrument, nodeOf, options.analysis ?? 'dc', elements),
      );
    if (instrument.type === 'scope')
      scopes.set(
        instrument.id,
        compileScope(instrument, nodeOf, plugged, options.analysis ?? 'dc', elements),
      );
    if (instrument.type === 'dmm')
      meters.set(instrument.id, compileDmm(instrument, nodeOf, plugged, state, options, elements));
  }

  addTestSources(doc, state, elements, meters);
  return {
    elements,
    generators,
    scopes,
    batteries,
    meters,
    supplies,
    notModelled,
    logic,
    latches,
    analogs,
    lcrs,
    analyzers,
    mains,
  };
}

function compilePsu(
  instrument: PlacedInstrument,
  nodeOf: (vertex: string) => string,
  state: SimState,
  elements: SimElement[],
  supplies: Map<string, PsuWiring>,
): void {
  const panel = psuPanel(instrument);
  const owner: Owner = { kind: 'instrument', id: instrument.id };
  const pos = nodeOf(jackVertex(instrument.id, 'POS'));
  const neg = nodeOf(jackVertex(instrument.id, 'NEG'));
  const internal = `x:${instrument.ref}.int`;
  const active = panel.power && panel.output && !state.tripped.has(instrument.id);
  const limiting = state.limiting.has(instrument.id);
  const shorted = pos === neg;
  supplies.set(instrument.id, { pos, neg, internal, active, limiting, shorted });
  if (!active) return;
  if (!limiting) {
    elements.push(
      {
        element: {
          id: `${instrument.ref}.V`,
          type: 'dc_voltage',
          nodes: { P: pos, N: internal },
          params: { voltage: panel.voltage },
        },
        owner,
      },
      // The output resistance is on the negative side. Electrically it is the same, and it keeps the voltages near
      // the reference small, so a 10 milliohm resistance beside megohm loads does not cost the solver its precision.
      resistor(`${instrument.ref}.Rout`, neg, internal, PSU_MODEL.outputResistance, owner),
    );
    return;
  }
  // Constant-current mode: a current source with a high shunt across it. With the posts on one conductor there is
  // nothing for either to do, and the current simply circulates.
  if (shorted) return;
  elements.push(
    {
      element: {
        id: `${instrument.ref}.I`,
        type: 'dc_current',
        nodes: { A: neg, B: pos },
        params: { current: panel.currentLimit },
      },
      owner,
    },
    resistor(`${instrument.ref}.G`, pos, neg, 1 / PSU_MODEL.shuntConductance, owner),
  );
}

/**
 * The generator: a source with 50 ohm in series, between the OUT jack and the chassis. Off, its output is open. In the DC
 * solve the source is its mean, which is what a meter in a DC mode averages the waveform to.
 */
function compileFgen(
  instrument: PlacedInstrument,
  nodeOf: (vertex: string) => string,
  analysis: 'dc' | 'dynamic',
  elements: SimElement[],
): GeneratorWiring {
  const panel = fgenPanel(instrument);
  const owner: Owner = { kind: 'instrument', id: instrument.id };
  const out = nodeOf(jackVertex(instrument.id, 'OUT'));
  const earth = nodeOf(EARTH_VERTEX);
  const wiring: GeneratorWiring = { out, earth, active: panel.output };
  if (!panel.output) return wiring;
  const internal = `x:${instrument.ref}.int`;
  wiring.source = `${instrument.ref}.V`;
  elements.push(
    {
      element:
        analysis === 'dynamic'
          ? {
              id: wiring.source,
              type: 'ac_voltage',
              nodes: { P: internal, N: earth },
              params: { ...fgenSource(panel) },
            }
          : {
              id: wiring.source,
              type: 'dc_voltage',
              nodes: { P: internal, N: earth },
              params: { voltage: fgenMean(panel) },
            },
      owner,
    },
    resistor(`${instrument.ref}.Rout`, internal, out, panel.outputImpedance, owner),
  );
  return wiring;
}

/**
 * The scope puts only its input across the circuit (docs/virtual-lab/03 section 4.3): from the tip, through the coupling,
 * a resistance in parallel with a capacitance to the chassis. DC coupling is the tip itself, AC coupling puts a
 * capacitor in series (and so loads nothing at DC), and with the channel grounded the tip is not connected to anything.
 */
function compileScope(
  instrument: PlacedInstrument,
  nodeOf: (vertex: string) => string,
  plugged: (vertex: string) => boolean,
  analysis: 'dc' | 'dynamic',
  elements: SimElement[],
): ScopeWiring {
  const panel = scopePanel(instrument);
  const owner: Owner = { kind: 'instrument', id: instrument.id };
  const earth = nodeOf(EARTH_VERTEX);
  const channels = panel.channels.map((channel, index): ScopeChannelWiring => {
    const key: ScopeChannelKey = index === 0 ? 'ch1' : 'ch2';
    const name = `CH${index + 1}`;
    const tipVertex = jackVertex(instrument.id, name);
    const tip = nodeOf(tipVertex);
    const tipPlugged = plugged(tipVertex);
    const connected = channel.on && tipPlugged && channel.coupling !== 'gnd';
    let input = tip;
    if (connected) {
      const probe = channel.probe === '10x' ? SCOPE_MODEL.probe10x : SCOPE_MODEL.probe1x;
      const id = `${instrument.ref}.${name}`;
      if (channel.coupling === 'ac') {
        input = `x:${id}.in`;
        // At DC the series capacitor is open, so the DC solve has nothing to put in.
        if (analysis === 'dynamic') {
          elements.push({
            element: {
              id: `${id}.Cc`,
              type: 'capacitor',
              nodes: { A: tip, B: input },
              params: { capacitance: SCOPE_MODEL.couplingCapacitance },
            },
            owner,
          });
        }
      }
      if (channel.coupling === 'dc' || analysis === 'dynamic') {
        elements.push(resistor(`${id}.R`, input, earth, probe.resistance, owner));
        if (analysis === 'dynamic') {
          elements.push({
            element: {
              id: `${id}.C`,
              type: 'capacitor',
              nodes: { A: input, B: earth },
              params: { capacitance: probe.capacitance },
            },
            owner,
          });
        }
      }
    }
    return { key, tip, input, connected, tipPlugged };
  }) as [ScopeChannelWiring, ScopeChannelWiring];
  return { earth, earthed: plugged(EARTH_VERTEX), channels };
}

function compileDmm(
  instrument: PlacedInstrument,
  nodeOf: (vertex: string) => string,
  plugged: (vertex: string) => boolean,
  state: SimState,
  options: CompileOptions,
  elements: SimElement[],
): MeterWiring {
  const panel = dmmPanel(instrument);
  const owner: Owner = { kind: 'instrument', id: instrument.id };
  const vertex = (jack: string): string => jackVertex(instrument.id, jack);
  const wiring: MeterWiring = {
    vohm: nodeOf(vertex('VOHM')),
    com: nodeOf(vertex('COM')),
    ma: nodeOf(vertex('MA')),
    a10: nodeOf(vertex('10A')),
    plugged: {
      vohm: plugged(vertex('VOHM')),
      com: plugged(vertex('COM')),
      ma: plugged(vertex('MA')),
      a10: plugged(vertex('10A')),
    },
  };
  // A meter that is switched off is not in the circuit at all.
  if (panel.mode === 'off') return wiring;

  // The elements follow the jack that is occupied, whatever the selector says: a plug in the wrong socket still
  // loads the circuit, and the display says what is wrong.
  if (wiring.plugged.ma && !options.withoutShunt?.has(instrument.id)) {
    if (!state.blown.has(fuseKey(instrument.id, 'fuseMa'))) {
      wiring.shuntMa = `${instrument.ref}.Rma`;
      elements.push(
        resistor(wiring.shuntMa, wiring.ma, wiring.com, DMM_MODEL.milliampShunt, owner),
      );
    }
  }
  if (wiring.plugged.a10 && !options.withoutShunt?.has(instrument.id)) {
    if (!state.blown.has(fuseKey(instrument.id, 'fuseA'))) {
      wiring.shuntA = `${instrument.ref}.R10`;
      elements.push(resistor(wiring.shuntA, wiring.a10, wiring.com, DMM_MODEL.ampShunt, owner));
    }
  }
  if (panel.mode !== 'ohm' && panel.mode !== 'cont' && panel.mode !== 'diode') {
    // The voltage input, always when measuring volts, and on a current function when the red plug is in the volts socket.
    if (panel.mode === 'vdc' || panel.mode === 'vac' || wiring.plugged.vohm) {
      const low =
        panel.mode === 'vdc' &&
        (panel.range === 'auto' ? (state.range.get(instrument.id) ?? 0) : panel.range) === 0;
      wiring.inputResistance = `${instrument.ref}.Rin`;
      elements.push(
        resistor(
          wiring.inputResistance,
          wiring.vohm,
          wiring.com,
          low ? DMM_MODEL.inputResistanceLow : DMM_MODEL.inputResistance,
          owner,
        ),
      );
    }
  }
  return wiring;
}

/**
 * The resistance and continuity functions put a test current into the circuit, but only when nothing in the circuit is
 * a source (a real meter would be damaged or misread), and only when the two points are joined by something at all
 * (otherwise the voltage would rise without limit, and the real meter shows its overload).
 */
function addTestSources(
  doc: BenchDocument,
  state: SimState,
  elements: SimElement[],
  meters: Map<string, MeterWiring>,
): void {
  const islands = splitIslands(elements.map((e) => e.element));
  const islandOf = new Map<string, number>();
  islands.forEach((island, i) => island.nodes.forEach((n) => islandOf.set(n, i)));
  for (const instrument of doc.instruments) {
    const wiring = meters.get(instrument.id);
    if (wiring === undefined) continue;
    const panel = dmmPanel(instrument);
    if (panel.mode !== 'ohm' && panel.mode !== 'cont' && panel.mode !== 'diode') continue;
    const island = islandOf.get(wiring.vohm);
    const members = island === undefined ? [] : islands[island]!.elements;
    if (members.some((e) => e.type === 'dc_voltage' || e.type === 'dc_current')) {
      wiring.ohm = 'energised';
      continue;
    }
    if (panel.mode === 'diode') {
      // The diode test is a source behind a resistance, so that the open circuit is 2.8 V and a diode takes about 1 mA.
      wiring.ohm = 'ready';
      wiring.testSource = `${instrument.ref}.Vtest`;
      const inner = `x:${instrument.ref}.test`;
      const owner: Owner = { kind: 'instrument', id: instrument.id };
      elements.push(
        {
          element: {
            id: wiring.testSource,
            type: 'dc_voltage',
            nodes: { P: inner, N: wiring.com },
            params: { voltage: DMM_MODEL.diodeOpenVolts },
          },
          owner,
        },
        resistor(`${instrument.ref}.Rtest`, inner, wiring.vohm, DMM_MODEL.diodeResistance, owner),
      );
      continue;
    }
    if (wiring.vohm === wiring.com) {
      // Both points are one conductor: zero ohms.
      wiring.ohm = 'ready';
    } else if (!conductsBetween(members, wiring.vohm, wiring.com)) {
      wiring.ohm = 'open';
      continue;
    } else {
      wiring.ohm = 'ready';
    }
    const index =
      panel.mode === 'cont'
        ? 0
        : panel.range === 'auto'
          ? (state.range.get(instrument.id) ?? 0)
          : panel.range;
    const current =
      panel.mode === 'cont'
        ? DMM_MODEL.continuityCurrent
        : ohmTestCurrent(Math.min(index, DMM_MODEL.ohmRanges.length - 1));
    wiring.testSource = `${instrument.ref}.Itest`;
    if (wiring.vohm !== wiring.com) {
      elements.push({
        element: {
          id: wiring.testSource,
          type: 'dc_current',
          nodes: { A: wiring.com, B: wiring.vohm },
          params: { current },
        },
        owner: { kind: 'instrument', id: instrument.id },
      });
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Islands

export interface Island {
  elements: Element[];
  nodes: string[];
}

/** The elements joined through shared nodes, each group on its own. The order is stable. */
export function splitIslands(elements: readonly Element[]): Island[] {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let root = x;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(x, root);
    return root;
  };
  for (const e of elements) {
    for (const n of Object.values(e.nodes)) if (!parent.has(n)) parent.set(n, n);
    const nodes = Object.values(e.nodes);
    for (let i = 1; i < nodes.length; i += 1) parent.set(find(nodes[i]!), find(nodes[0]!));
  }
  const groups = new Map<string, Island>();
  for (const e of elements) {
    const root = find(Object.values(e.nodes)[0]!);
    const island = groups.get(root) ?? { elements: [], nodes: [] };
    island.elements.push(e);
    groups.set(root, island);
  }
  for (const island of groups.values()) {
    // The same bench is solved with its elements in the same order, however its parts were listed.
    island.elements.sort((a, b) => naturalCompare(a.id, b.id));
    island.nodes = [...new Set(island.elements.flatMap((e) => Object.values(e.nodes)))].sort(
      naturalCompare,
    );
  }
  return [...groups.values()].sort((a, b) => naturalCompare(a.nodes[0]!, b.nodes[0]!));
}

/** Whether DC can pass from one node to the other through the elements: a capacitor or a current source cannot. */
export function conductsBetween(elements: readonly Element[], from: string, to: string): boolean {
  const seen = new Set<string>([from]);
  const queue = [from];
  while (queue.length > 0) {
    const at = queue.shift()!;
    if (at === to) return true;
    for (const e of elements) {
      if (!CONDUCTS.has(e.type)) continue;
      const nodes = Object.values(e.nodes);
      if (!nodes.includes(at)) continue;
      for (const n of nodes) {
        if (!seen.has(n)) {
          seen.add(n);
          queue.push(n);
        }
      }
    }
  }
  return false;
}

// ---------------------------------------------------------------------------------------------------------------
// Solving

export interface IslandSolution {
  nodes: string[];
  /** The node the voltages are measured from, and why it was chosen. */
  reference: string;
  referenceBy: 'earth' | 'supply' | 'first';
  /** `solved` or the diagnostics of why it could not be. */
  result: DCResult;
  /** Node name to voltage relative to the reference. */
  voltage: Map<string, number>;
  elements: Map<string, DCSolved['elements'][string]>;
}

export interface Solved {
  islands: IslandSolution[];
  /** Node name to the island it is in. */
  islandOf: Map<string, number>;
}

function chooseReference(
  island: Island,
  compiled: Compiled,
  res: NetResolution,
): { node: string; by: IslandSolution['referenceBy'] } {
  const earth = res.netOf.get(EARTH_VERTEX);
  if (earth !== undefined && island.nodes.includes(earth)) return { node: earth, by: 'earth' };
  const negatives = [...compiled.supplies.entries()]
    .filter(([, s]) => s.active && island.nodes.includes(s.neg))
    .map(([id, s]) => ({ id, neg: s.neg }));
  if (negatives.length > 0) {
    negatives.sort((a, b) => naturalCompare(a.id, b.id));
    return { node: negatives[0]!.neg, by: 'supply' };
  }
  return { node: island.nodes[0]!, by: 'first' };
}

/** An island as the engine takes it: node names that are the engine's own, the reference node as ground. */
export interface IslandCircuit {
  island: Island;
  /** The node the voltages are measured from, and why it was chosen. */
  reference: string;
  referenceBy: IslandSolution['referenceBy'];
  /** The bench's node names to the engine's. */
  names: Map<string, string>;
  circuit: Circuit;
}

/** The islands of a compiled bench, each as a circuit for the engine. */
export function islandCircuits(
  compiled: Compiled,
  res: NetResolution,
): { islands: IslandCircuit[]; islandOf: Map<string, number> } {
  const split = splitIslands(compiled.elements.map((e) => e.element));
  const islandOf = new Map<string, number>();
  const islands = split.map((island, index): IslandCircuit => {
    for (const n of island.nodes) islandOf.set(n, index);
    const ref = chooseReference(island, compiled, res);
    const names = new Map<string, string>([[ref.node, GROUND_NODE]]);
    island.nodes.filter((n) => n !== ref.node).forEach((n, i) => names.set(n, `n${i + 1}`));
    const circuit: Circuit = {
      id: `island-${index + 1}`,
      ground: GROUND_NODE,
      nodes: [GROUND_NODE, ...island.nodes.filter((n) => n !== ref.node).map((n) => names.get(n)!)],
      elements: island.elements.map((e) => ({
        ...e,
        nodes: Object.fromEntries(Object.entries(e.nodes).map(([t, n]) => [t, names.get(n)!])),
      })),
      ports: [],
      sourceMap: {},
      nodeLabels: {},
    };
    return { island, reference: ref.node, referenceBy: ref.by, names, circuit };
  });
  return { islands, islandOf };
}

export function solveCompiled(compiled: Compiled, res: NetResolution): Solved {
  const built = islandCircuits(compiled, res);
  const solutions = built.islands.map((entry): IslandSolution => {
    const { island, names } = entry;
    // A part with its inputs left open is normal on a bench: it is read as 0 V through the conductance of every node.
    const result = solveOperatingPoint(entry.circuit, { checkStructure: false });
    const voltage = new Map<string, number>();
    const elements = new Map<string, DCSolved['elements'][string]>();
    if (result.status === 'ok') {
      for (const n of island.nodes) voltage.set(n, result.nodeVoltages[names.get(n)!] ?? 0);
      for (const [id, r] of Object.entries(result.elements)) elements.set(id, r);
    }
    return {
      nodes: island.nodes,
      reference: entry.reference,
      referenceBy: entry.referenceBy,
      result,
      voltage,
      elements,
    };
  });
  return { islands: solutions, islandOf: built.islandOf };
}

/** A solved island, or undefined for a node that is in none or whose island did not solve. */
export function islandFor(solved: Solved, node: string): IslandSolution | undefined {
  const index = solved.islandOf.get(node);
  const island = index === undefined ? undefined : solved.islands[index];
  return island !== undefined && island.result.status === 'ok' ? island : undefined;
}

/** The voltage between two nodes of one solved island. */
export function between(solved: Solved, a: string, b: string): number | undefined {
  const island = islandFor(solved, a);
  const va = island?.voltage.get(a);
  const vb = island?.voltage.get(b);
  return va === undefined || vb === undefined ? undefined : va - vb;
}

/** The owners, other than one instrument, that have an element on a node: what a meter's probe point is connected to. */
export function other(compiled: Compiled, node: string, except: string): Set<string> {
  const owners = new Set<string>();
  for (const e of compiled.elements) {
    if (e.owner.id === except) continue;
    if (Object.values(e.element.nodes).includes(node)) owners.add(`${e.owner.kind}:${e.owner.id}`);
  }
  return owners;
}

export type { Diagnostic };

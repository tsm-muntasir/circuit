import { solveDC } from '../analysis/dc.ts';
import { withElements, withoutElement } from '../analysis/circuitOps.ts';
import type { Circuit, Element, ElementId, NodeId } from '../compile/circuit.ts';
import { GROUND_NODE } from '../compile/circuit.ts';
import { abs } from '../complex/complex.ts';
import { solveFundamental, solveMethod, solveTheorem } from '../dispatch.ts';
import { texQuantity, textQuantity } from '../trace/latex.ts';
import type { Step } from '../trace/types.ts';
import type {
  CircuitTemplate,
  Measurement,
  PlanRun,
  ProblemPlan,
  TemplateParam,
  TemplateUnknown,
  TemplateValues,
} from './types.ts';

// ---------------------------------------------------------------------------------------------
// Building blocks

const R = (id: string, a: NodeId, b: NodeId, ohms: number): Element => ({
  id,
  type: 'resistor',
  nodes: { A: a, B: b },
  params: { resistance: ohms },
});
const VDC = (id: string, p: NodeId, volts: number): Element => ({
  id,
  type: 'dc_voltage',
  nodes: { P: p, N: GROUND_NODE },
  params: { voltage: volts },
});

function netlist(id: string, elements: Element[]): Circuit {
  const nodes = new Set<NodeId>();
  for (const element of elements) for (const node of Object.values(element.nodes)) nodes.add(node);
  nodes.delete(GROUND_NODE);
  return {
    id,
    ground: GROUND_NODE,
    nodes: [GROUND_NODE, ...[...nodes].sort()],
    elements,
    ports: [],
    sourceMap: Object.fromEntries(elements.map((e) => [e.id, e.id])),
    nodeLabels: {},
  };
}

const param = (
  key: string,
  label: string,
  unit: string,
  defaultValue: number,
  rule: TemplateParam['rule'] = 'positive',
): TemplateParam => ({ key, label, unit, defaultValue, rule });

const parallel = (a: number, b: number): number => (a * b) / (a + b);

/** The DC solution of a template circuit. One that cannot be solved is a bug in the template, so this throws. */
function dcOf(circuit: Circuit) {
  const result = solveDC(circuit);
  if (result.status !== 'ok') {
    throw new Error(
      `Template circuit could not be solved: ${result.diagnostics.map((d) => d.message).join(' ')}`,
    );
  }
  return result;
}
function voltage(m: Measurement, node: NodeId): number {
  return m.dc!.nodeVoltages[node]!;
}
function currentOf(m: Measurement, id: ElementId): number {
  return m.dc!.elements[id]!.current;
}

// ---------------------------------------------------------------------------------------------
// Methods a plan can run. Each returns steps, the method's own verification, and what it found.

function failedRun(reasons: string[]): PlanRun {
  return { steps: [], verification: undefined, found: undefined, failed: reasons };
}

function dividerRun(
  kind: 'voltage' | 'current',
  source: number,
  resistances: number[],
  target: number,
): PlanRun {
  const r = solveFundamental(
    kind === 'voltage'
      ? { topic: 'voltage-divider', voltage: source, resistances, target }
      : { topic: 'current-divider', current: source, resistances, target },
  );
  if (r.status !== 'ok') return failedRun(r.reasons);
  const found = kind === 'voltage' ? r.answer['voltage']?.value : r.answer['current']?.value;
  return { steps: r.steps, verification: r.verification, found };
}

function ohmRun(
  known: { voltage?: number; current?: number; resistance?: number },
  wanted: 'current' | 'power' | 'voltage' | 'resistance',
): PlanRun {
  const r = solveFundamental({ topic: 'ohm', ...known });
  if (r.status !== 'ok') return failedRun(r.reasons);
  return { steps: r.steps, verification: r.verification, found: r.answer[wanted]?.value };
}

/**
 * Equivalent resistance of the resistors between two nodes. To find the resistance a source sees, the source
 * is removed. Without one, the method switches the independent sources off itself (a Thevenin resistance).
 */
function equivalentResistanceRun(
  circuit: Circuit,
  sourceId: ElementId | undefined,
  positive: NodeId,
  negative: NodeId,
  extraRemoved: ElementId[] = [],
): PlanRun {
  let reduced = sourceId === undefined ? circuit : withoutElement(circuit, sourceId);
  for (const id of extraRemoved) reduced = withoutElement(reduced, id);
  const r = solveMethod(reduced, { method: 'equivalent-resistance', positive, negative });
  if (r.status !== 'ok') return failedRun(r.reasons);
  return { steps: r.steps, verification: r.verification, found: r.answer['Req']?.value };
}

function nodalRun(
  circuit: Circuit,
  pick: (answer: Record<string, number>) => number | undefined,
): PlanRun {
  const r = solveMethod(circuit, { method: 'nodal' });
  if (r.status !== 'ok') return failedRun(r.reasons);
  const answer = Object.fromEntries(Object.entries(r.answer).map(([key, q]) => [key, q.value]));
  return { steps: r.steps, verification: r.verification, found: pick(answer) };
}

function meshRun(circuit: Circuit): PlanRun {
  const r = solveMethod(circuit, { method: 'mesh' });
  if (r.status !== 'ok') return failedRun(r.reasons);
  return { steps: r.steps, verification: r.verification, found: undefined };
}

function theveninRun(
  circuit: Circuit,
  port: { positive: NodeId; negative: NodeId; loadElementId: ElementId },
  key: 'Vth' | 'Rth' | 'IL' | 'PL',
): PlanRun {
  const r = solveTheorem(circuit, { theorem: 'thevenin', ...port });
  if (r.status !== 'ok') return failedRun(r.reasons);
  return { steps: r.steps, verification: r.verification, found: r.answer[key]?.value };
}

function maxPowerRun(
  circuit: Circuit,
  port: { positive: NodeId; negative: NodeId; loadElementId: ElementId },
): PlanRun {
  const r = solveTheorem(circuit, { theorem: 'max-power', ...port });
  if (r.status !== 'ok') return failedRun(r.reasons);
  return { steps: r.steps, verification: r.verification, found: r.answer['Pmax']?.value };
}

function superpositionRun(circuit: Circuit, node: NodeId, scale: number): PlanRun {
  const r = solveTheorem(circuit, { theorem: 'superposition', target: { kind: 'node', node } });
  if (r.status !== 'ok') return failedRun(r.reasons);
  const total = r.answer['total']?.value;
  return {
    steps: r.steps,
    verification: r.verification,
    found: total === undefined ? undefined : total * scale,
  };
}

function plan(label: string, reason: string, run: () => PlanRun): ProblemPlan {
  return { label, reason, run };
}

function unknown(
  id: string,
  label: string,
  unit: string,
  expected: TemplateUnknown['expected'],
  measured: TemplateUnknown['measured'],
  makePlan: TemplateUnknown['plan'],
): TemplateUnknown {
  return { id, label, unit, expected, measured, plan: makePlan };
}

const note = (id: string, title: string, text: string, latex?: string[]): Step => ({
  id,
  kind: 'equation',
  title,
  text,
  ...(latex !== undefined && { latex }),
});

// ---------------------------------------------------------------------------------------------
// 1. Voltage divider

const dividerTemplate: CircuitTemplate = {
  id: 'voltage-divider',
  name: 'Voltage divider',
  summary:
    'Two resistors in series across a source. Find the voltage across one of them, or the current and power.',
  domain: 'dc',
  diagram: [
    '      R1',
    '  a o--/\\/\\/--o b',
    '  |            |',
    ' (Vs)          R2',
    '  |            |',
    '  +------------+  (ground)',
  ].join('\n'),
  params: [
    param('vs', 'Source voltage', 'V', 10),
    param('r1', 'R1', 'Ω', 1000),
    param('r2', 'R2', 'Ω', 2000),
  ],
  build: (v) =>
    netlist('voltage-divider', [
      VDC('V1', 'a', v['vs']!),
      R('R1', 'a', 'b', v['r1']!),
      R('R2', 'b', GROUND_NODE, v['r2']!),
    ]),
  unknowns: [
    unknown(
      'vout',
      'Voltage across R2',
      'V',
      (v) => (v['vs']! * v['r2']!) / (v['r1']! + v['r2']!),
      (m) => voltage(m, 'b'),
      (_c, v) =>
        plan(
          'Voltage divider',
          'R1 and R2 carry the same current, so the source voltage divides in proportion to the resistances.',
          () => dividerRun('voltage', v['vs']!, [v['r1']!, v['r2']!], 1),
        ),
    ),
    unknown(
      'vr1',
      'Voltage across R1',
      'V',
      (v) => (v['vs']! * v['r1']!) / (v['r1']! + v['r2']!),
      (m) => m.dc!.elements['R1']!.voltage,
      (_c, v) =>
        plan(
          'Voltage divider',
          'R1 and R2 carry the same current, so the source voltage divides in proportion to the resistances.',
          () => dividerRun('voltage', v['vs']!, [v['r1']!, v['r2']!], 0),
        ),
    ),
    unknown(
      'current',
      'Current from the source',
      'A',
      (v) => v['vs']! / (v['r1']! + v['r2']!),
      (m) => -currentOf(m, 'V1'),
      (_c, v) =>
        plan(
          "Ohm's law on the series total",
          "The two resistors are in series, so their resistances add and one application of Ohm's law gives the current.",
          () => ohmRun({ voltage: v['vs']!, resistance: v['r1']! + v['r2']! }, 'current'),
        ),
    ),
    unknown(
      'power',
      'Power delivered by the source',
      'W',
      (v) => v['vs']! ** 2 / (v['r1']! + v['r2']!),
      (m) => m.dc!.totals.delivered,
      (_c, v) =>
        plan(
          'Power from the series total',
          'The source delivers all the power the resistors absorb, and V²/R_total gives it directly.',
          () => ohmRun({ voltage: v['vs']!, resistance: v['r1']! + v['r2']! }, 'power'),
        ),
    ),
  ],
};

// ---------------------------------------------------------------------------------------------
// 2. Series-parallel

const seriesParallelTemplate: CircuitTemplate = {
  id: 'series-parallel',
  name: 'Series-parallel network',
  summary:
    'R1 in series with R2 and R3 in parallel, across a source. Find the equivalent resistance, currents and voltages.',
  domain: 'dc',
  diagram: [
    '      R1        +--R2--+',
    '  a o--/\\/\\/--o b  |      |',
    '  |             +--R3--+',
    ' (Vs)                  |',
    '  +---------------------+  (ground)',
  ].join('\n'),
  params: [
    param('vs', 'Source voltage', 'V', 12),
    param('r1', 'R1', 'Ω', 4),
    param('r2', 'R2', 'Ω', 6),
    param('r3', 'R3', 'Ω', 12),
  ],
  build: (v) =>
    netlist('series-parallel', [
      VDC('V1', 'a', v['vs']!),
      R('R1', 'a', 'b', v['r1']!),
      R('R2', 'b', GROUND_NODE, v['r2']!),
      R('R3', 'b', GROUND_NODE, v['r3']!),
    ]),
  unknowns: [
    unknown(
      'req',
      'Equivalent resistance seen by the source',
      'Ω',
      (v) => v['r1']! + parallel(v['r2']!, v['r3']!),
      (m, v) => v['vs']! / -currentOf(m, 'V1'),
      (c) =>
        plan(
          'Series and parallel reduction',
          'The resistors reduce in two steps: R2 and R3 are in parallel, and that pair is in series with R1.',
          () => equivalentResistanceRun(c, 'V1', 'a', GROUND_NODE),
        ),
    ),
    unknown(
      'itotal',
      'Current from the source',
      'A',
      (v) => v['vs']! / (v['r1']! + parallel(v['r2']!, v['r3']!)),
      (m) => -currentOf(m, 'V1'),
      (c, v) =>
        plan(
          "Equivalent resistance, then Ohm's law",
          'Reducing the network to one resistance turns the circuit into a single loop.',
          () => {
            const eq = equivalentResistanceRun(c, 'V1', 'a', GROUND_NODE);
            if (eq.failed !== undefined || eq.found === undefined) return eq;
            const ohm = ohmRun({ voltage: v['vs']!, resistance: eq.found }, 'current');
            return {
              steps: [...eq.steps, ...ohm.steps],
              verification: ohm.verification,
              found: ohm.found,
              ...(ohm.failed !== undefined && { failed: ohm.failed }),
            };
          },
        ),
    ),
    unknown(
      'vpar',
      'Voltage across R2 and R3',
      'V',
      (v) => (v['vs']! * parallel(v['r2']!, v['r3']!)) / (v['r1']! + parallel(v['r2']!, v['r3']!)),
      (m) => voltage(m, 'b'),
      (_c, v) =>
        plan(
          'Voltage divider on the reduced circuit',
          'With R2 and R3 replaced by their parallel equivalent, the circuit is two resistors in series and the voltage divides between them.',
          () => dividerRun('voltage', v['vs']!, [v['r1']!, parallel(v['r2']!, v['r3']!)], 1),
        ),
    ),
    unknown(
      'i2',
      'Current in R2',
      'A',
      (v) =>
        (v['vs']! / (v['r1']! + parallel(v['r2']!, v['r3']!))) * (v['r3']! / (v['r2']! + v['r3']!)),
      (m) => currentOf(m, 'R2'),
      (c, v) =>
        plan(
          'Equivalent resistance, then current divider',
          'The total current is found from the equivalent resistance, then it divides between the two parallel resistors.',
          () => {
            const eq = equivalentResistanceRun(c, 'V1', 'a', GROUND_NODE);
            if (eq.failed !== undefined || eq.found === undefined) return eq;
            const total = v['vs']! / eq.found;
            const split = dividerRun('current', total, [v['r2']!, v['r3']!], 0);
            return {
              steps: [
                ...eq.steps,
                note(
                  'total-current',
                  'Total current',
                  `I = V / R_eq = ${textQuantity(v['vs']!, 'V')} / ${textQuantity(eq.found, 'Ω')} = ${textQuantity(total, 'A')}.`,
                ),
                ...split.steps,
              ],
              verification: split.verification,
              found: split.found,
              ...(split.failed !== undefined && { failed: split.failed }),
            };
          },
        ),
    ),
    unknown(
      'i3',
      'Current in R3',
      'A',
      (v) =>
        (v['vs']! / (v['r1']! + parallel(v['r2']!, v['r3']!))) * (v['r2']! / (v['r2']! + v['r3']!)),
      (m) => currentOf(m, 'R3'),
      (c, v) =>
        plan(
          'Equivalent resistance, then current divider',
          'The total current is found from the equivalent resistance, then it divides between the two parallel resistors.',
          () => {
            const eq = equivalentResistanceRun(c, 'V1', 'a', GROUND_NODE);
            if (eq.failed !== undefined || eq.found === undefined) return eq;
            const total = v['vs']! / eq.found;
            const split = dividerRun('current', total, [v['r2']!, v['r3']!], 1);
            return {
              steps: [
                ...eq.steps,
                note(
                  'total-current',
                  'Total current',
                  `I = V / R_eq = ${textQuantity(v['vs']!, 'V')} / ${textQuantity(eq.found, 'Ω')} = ${textQuantity(total, 'A')}.`,
                ),
                ...split.steps,
              ],
              verification: split.verification,
              found: split.found,
              ...(split.failed !== undefined && { failed: split.failed }),
            };
          },
        ),
    ),
  ],
};

// ---------------------------------------------------------------------------------------------
// 3. Wheatstone bridge

const bridgeOpenVoltage = (v: TemplateValues): number =>
  v['vs']! * (v['r2']! / (v['r1']! + v['r2']!) - v['r4']! / (v['r3']! + v['r4']!));
const bridgeResistance = (v: TemplateValues): number =>
  parallel(v['r1']!, v['r2']!) + parallel(v['r3']!, v['r4']!);
const bridgeCurrent = (v: TemplateValues): number =>
  bridgeOpenVoltage(v) / (bridgeResistance(v) + v['rg']!);
const bridgePort = { positive: 'b', negative: 'c', loadElementId: 'Rg' } as const;

const wheatstoneTemplate: CircuitTemplate = {
  id: 'wheatstone-bridge',
  name: 'Wheatstone bridge',
  summary:
    'Two voltage dividers with a galvanometer between their midpoints. Find the bridge voltage, the galvanometer current, or its Thevenin equivalent.',
  domain: 'dc',
  diagram: [
    '        a (Vs)',
    '      +--+--+',
    '      R1    R3',
    '      |  Rg |',
    '      b--/\\/\\--c',
    '      |     |',
    '      R2    R4',
    '      +--+--+',
    '       (ground)',
  ].join('\n'),
  params: [
    param('vs', 'Source voltage', 'V', 10),
    param('r1', 'R1', 'Ω', 1000),
    param('r2', 'R2', 'Ω', 2000),
    param('r3', 'R3', 'Ω', 1500),
    param('r4', 'R4', 'Ω', 1000),
    param('rg', 'Galvanometer resistance Rg', 'Ω', 500),
  ],
  build: (v) =>
    netlist('wheatstone-bridge', [
      VDC('V1', 'a', v['vs']!),
      R('R1', 'a', 'b', v['r1']!),
      R('R2', 'b', GROUND_NODE, v['r2']!),
      R('R3', 'a', 'c', v['r3']!),
      R('R4', 'c', GROUND_NODE, v['r4']!),
      R('Rg', 'b', 'c', v['rg']!),
    ]),
  unknowns: [
    unknown(
      'vbc',
      'Voltage across the galvanometer, V(b) − V(c)',
      'V',
      (v) => bridgeCurrent(v) * v['rg']!,
      (m) => voltage(m, 'b') - voltage(m, 'c'),
      (c) =>
        plan(
          'Nodal analysis',
          'The source is tied to ground, so only the two midpoints are unknown. Writing KCL at b and c gives two equations.',
          () =>
            nodalRun(c, (a) =>
              a['V(b)'] === undefined || a['V(c)'] === undefined
                ? undefined
                : a['V(b)'] - a['V(c)'],
            ),
        ),
    ),
    unknown(
      'ig',
      'Galvanometer current',
      'A',
      bridgeCurrent,
      (m) => currentOf(m, 'Rg'),
      (c) =>
        plan(
          "Thevenin's theorem",
          'Only the current in one branch is wanted, and the rest of the bridge can be replaced by a source and a resistance in series with it.',
          () => theveninRun(c, bridgePort, 'IL'),
        ),
    ),
    unknown(
      'vth',
      'Open-circuit bridge voltage (galvanometer removed)',
      'V',
      bridgeOpenVoltage,
      (m) => {
        const open = dcOf(withoutElement(m.circuit, 'Rg'));
        return open.nodeVoltages['b']! - open.nodeVoltages['c']!;
      },
      (c) =>
        plan(
          "Thevenin's theorem",
          'The open-circuit voltage between b and c is the Thevenin voltage of the bridge.',
          () => theveninRun(c, bridgePort, 'Vth'),
        ),
    ),
    unknown(
      'rth',
      'Thevenin resistance seen by the galvanometer',
      'Ω',
      bridgeResistance,
      (m) => {
        const run = equivalentResistanceRun(m.circuit, undefined, 'b', 'c', ['Rg']);
        return run.found ?? Number.NaN;
      },
      (c) =>
        plan(
          "Thevenin's theorem",
          'With the source off, the galvanometer sees R1 parallel R2 in series with R3 parallel R4.',
          () => theveninRun(c, bridgePort, 'Rth'),
        ),
    ),
  ],
};

// ---------------------------------------------------------------------------------------------
// 4. T network

function tNetwork(v: TemplateValues) {
  const branch = v['rb']! + v['rl']!;
  const rin = v['ra']! + parallel(v['rc']!, branch);
  const i = v['vs']! / rin;
  const vm = v['vs']! - i * v['ra']!;
  const il = vm / branch;
  return { rin, il, vl: il * v['rl']!, gain: (il * v['rl']!) / v['vs']! };
}

const tNetworkTemplate: CircuitTemplate = {
  id: 't-network',
  name: 'T network',
  summary:
    'Two series resistors with a shunt resistor between them, feeding a load. Find the load voltage and current, the input resistance, or the gain.',
  domain: 'dc',
  diagram: [
    '       Ra        Rb',
    '  a o--/\\/\\/--o m--/\\/\\/--o o',
    '  |            |           |',
    ' (Vs)          Rc          RL',
    '  |            |           |',
    '  +------------+-----------+  (ground)',
  ].join('\n'),
  params: [
    param('vs', 'Source voltage', 'V', 12),
    param('ra', 'Ra', 'Ω', 100),
    param('rb', 'Rb', 'Ω', 150),
    param('rc', 'Rc (shunt)', 'Ω', 220),
    param('rl', 'Load RL', 'Ω', 330),
  ],
  build: (v) =>
    netlist('t-network', [
      VDC('V1', 'a', v['vs']!),
      R('Ra', 'a', 'm', v['ra']!),
      R('Rc', 'm', GROUND_NODE, v['rc']!),
      R('Rb', 'm', 'o', v['rb']!),
      R('RL', 'o', GROUND_NODE, v['rl']!),
    ]),
  unknowns: [
    unknown(
      'vl',
      'Load voltage',
      'V',
      (v) => tNetwork(v).vl,
      (m) => voltage(m, 'o'),
      (c) =>
        plan(
          'Nodal analysis',
          'There are two unknown node voltages (the middle node and the load) and no floating sources, so KCL at each node gives the answer directly.',
          () => nodalRun(c, (a) => a['V(o)']),
        ),
    ),
    unknown(
      'il',
      'Load current',
      'A',
      (v) => tNetwork(v).il,
      (m) => currentOf(m, 'RL'),
      (c) =>
        plan(
          'Mesh analysis',
          'The circuit has two windows and the source is in the outer loop, so two mesh currents are enough, and the load current is one of them.',
          () => meshRun(c),
        ),
    ),
    unknown(
      'rin',
      'Input resistance seen by the source',
      'Ω',
      (v) => tNetwork(v).rin,
      (m, v) => v['vs']! / -currentOf(m, 'V1'),
      (c) =>
        plan(
          'Series and parallel reduction',
          'Working from the load back to the source: Rb and RL add, that is in parallel with Rc, and the result is in series with Ra.',
          () => equivalentResistanceRun(c, 'V1', 'a', GROUND_NODE),
        ),
    ),
    unknown(
      'gain',
      'Voltage gain, load voltage divided by source voltage',
      '',
      (v) => tNetwork(v).gain,
      (m, v) => voltage(m, 'o') / v['vs']!,
      (c, v) =>
        plan(
          'Nodal analysis',
          'The load voltage from KCL at the two unknown nodes, divided by the source voltage.',
          () => nodalRun(c, (a) => (a['V(o)'] === undefined ? undefined : a['V(o)'] / v['vs']!)),
        ),
    ),
  ],
};

// ---------------------------------------------------------------------------------------------
// 5. Pi network

function piNetwork(v: TemplateValues) {
  const r2 = parallel(v['rc']!, v['rl']!);
  const right = v['rb']! + r2;
  const r1 = parallel(v['ra']!, right);
  const vp = (v['vs']! * r1) / (v['rs']! + r1);
  const vq = (vp * r2) / (v['rb']! + r2);
  return { vp, vq, il: vq / v['rl']!, attenuation: 20 * Math.log10(vq / v['vs']!) };
}

const piNetworkTemplate: CircuitTemplate = {
  id: 'pi-network',
  name: 'Pi network',
  summary:
    'A source with its own resistance, a shunt resistor, a series resistor and another shunt, feeding a load. Find the load voltage and current, or the attenuation.',
  domain: 'dc',
  diagram: [
    '      Rs        Rb',
    '  a o--/\\/\\/--o p--/\\/\\/--o q',
    '  |            |          |',
    ' (Vs)          Ra       Rc || RL',
    '  |            |          |',
    '  +------------+----------+  (ground)',
  ].join('\n'),
  params: [
    param('vs', 'Source voltage', 'V', 10),
    param('rs', 'Source resistance Rs', 'Ω', 50),
    param('ra', 'Ra (input shunt)', 'Ω', 470),
    param('rb', 'Rb (series)', 'Ω', 100),
    param('rc', 'Rc (output shunt)', 'Ω', 470),
    param('rl', 'Load RL', 'Ω', 1000),
  ],
  build: (v) =>
    netlist('pi-network', [
      VDC('V1', 'a', v['vs']!),
      R('Rs', 'a', 'p', v['rs']!),
      R('Ra', 'p', GROUND_NODE, v['ra']!),
      R('Rb', 'p', 'q', v['rb']!),
      R('Rc', 'q', GROUND_NODE, v['rc']!),
      R('RL', 'q', GROUND_NODE, v['rl']!),
    ]),
  unknowns: [
    unknown(
      'vl',
      'Load voltage',
      'V',
      (v) => piNetwork(v).vq,
      (m) => voltage(m, 'q'),
      (c) =>
        plan(
          'Nodal analysis',
          'The two inner nodes p and q are unknown and the source is tied to ground. Writing KCL at each node gives two equations.',
          () => nodalRun(c, (a) => a['V(q)']),
        ),
    ),
    unknown(
      'il',
      'Load current',
      'A',
      (v) => piNetwork(v).il,
      (m) => currentOf(m, 'RL'),
      (c, v) =>
        plan(
          'Nodal analysis',
          'The load voltage from KCL at the two inner nodes, divided by the load resistance.',
          () => nodalRun(c, (a) => (a['V(q)'] === undefined ? undefined : a['V(q)'] / v['rl']!)),
        ),
    ),
    unknown(
      'attenuation',
      'Attenuation, 20 log₁₀(Vload / Vs)',
      'dB',
      (v) => piNetwork(v).attenuation,
      (m, v) => 20 * Math.log10(voltage(m, 'q') / v['vs']!),
      (c, v) =>
        plan(
          'Nodal analysis',
          'The load voltage from KCL at the two inner nodes, then expressed in decibels relative to the source voltage.',
          () =>
            nodalRun(c, (a) =>
              a['V(q)'] === undefined ? undefined : 20 * Math.log10(a['V(q)'] / v['vs']!),
            ),
        ),
    ),
  ],
};

// ---------------------------------------------------------------------------------------------
// 6. Two sources

function twoSource(v: TemplateValues) {
  const g = 1 / v['r1']! + 1 / v['r2']! + 1 / v['r3']!;
  const vm = (v['v1']! / v['r1']! + v['v2']! / v['r2']!) / g;
  return { vm, i1: (v['v1']! - vm) / v['r1']!, i2: (v['v2']! - vm) / v['r2']!, i3: vm / v['r3']! };
}

const twoSourceTemplate: CircuitTemplate = {
  id: 'two-source',
  name: 'Two sources and three resistors',
  summary:
    'Two batteries, each with a series resistor, feeding a shared resistor. Find the voltage across the shared resistor or any branch current.',
  domain: 'dc',
  diagram: [
    '      R1         R2',
    '  a o--/\\/\\/--o m o--/\\/\\/--o b',
    ' (V1)         |          (V2)',
    '  |           R3          |',
    '  +-----------+-----------+  (ground)',
  ].join('\n'),
  params: [
    param('v1', 'Source V1', 'V', 10, 'any'),
    param('r1', 'R1', 'Ω', 100),
    param('v2', 'Source V2', 'V', 5, 'any'),
    param('r2', 'R2', 'Ω', 200),
    param('r3', 'R3 (shared)', 'Ω', 300),
  ],
  build: (v) =>
    netlist('two-source', [
      VDC('V1', 'a', v['v1']!),
      VDC('V2', 'b', v['v2']!),
      R('R1', 'a', 'm', v['r1']!),
      R('R2', 'b', 'm', v['r2']!),
      R('R3', 'm', GROUND_NODE, v['r3']!),
    ]),
  unknowns: [
    unknown(
      'v3',
      'Voltage across R3',
      'V',
      (v) => twoSource(v).vm,
      (m) => voltage(m, 'm'),
      (c) =>
        plan(
          'Superposition',
          'There are two independent sources and only one voltage is wanted, so each source can act alone with the other switched off, and the contributions add.',
          () => superpositionRun(c, 'm', 1),
        ),
    ),
    unknown(
      'i3',
      'Current in R3',
      'A',
      (v) => twoSource(v).i3,
      (m) => currentOf(m, 'R3'),
      (c, v) =>
        plan(
          'Superposition',
          "The voltage across R3 is the sum of what each source produces alone, and the current follows from Ohm's law.",
          () => superpositionRun(c, 'm', 1 / v['r3']!),
        ),
    ),
    unknown(
      'i1',
      'Current from V1',
      'A',
      (v) => twoSource(v).i1,
      (m) => currentOf(m, 'R1'),
      (c, v) =>
        plan(
          'Nodal analysis',
          "Every branch meets at one node, so a single KCL equation at that node gives its voltage, and each branch current follows from Ohm's law.",
          () =>
            nodalRun(c, (a) =>
              a['V(a)'] === undefined || a['V(m)'] === undefined
                ? undefined
                : (a['V(a)'] - a['V(m)']) / v['r1']!,
            ),
        ),
    ),
    unknown(
      'i2',
      'Current from V2',
      'A',
      (v) => twoSource(v).i2,
      (m) => currentOf(m, 'R2'),
      (c, v) =>
        plan(
          'Nodal analysis',
          "Every branch meets at one node, so a single KCL equation at that node gives its voltage, and each branch current follows from Ohm's law.",
          () =>
            nodalRun(c, (a) =>
              a['V(b)'] === undefined || a['V(m)'] === undefined
                ? undefined
                : (a['V(b)'] - a['V(m)']) / v['r2']!,
            ),
        ),
    ),
  ],
};

// ---------------------------------------------------------------------------------------------
// 7. Thevenin and maximum power

const sourceLoad = (v: TemplateValues) => {
  const vth = (v['vs']! * v['r2']!) / (v['r1']! + v['r2']!);
  const rth = parallel(v['r1']!, v['r2']!);
  const il = vth / (rth + v['rl']!);
  return { vth, rth, il, pl: il * il * v['rl']!, pmax: (vth * vth) / (4 * rth) };
};
const loadPort = { positive: 'b', negative: GROUND_NODE, loadElementId: 'RL' } as const;

const theveninTemplate: CircuitTemplate = {
  id: 'thevenin-load',
  name: 'Source, divider and load (Thevenin)',
  summary:
    'A source and series resistor feeding a shunt resistor and a load. Find the Thevenin equivalent seen by the load, the load current and power, or the most power it could take.',
  domain: 'dc',
  diagram: [
    '      R1',
    '  a o--/\\/\\/--o b',
    '  |            |',
    ' (Vs)     R2 || RL (load)',
    '  |            |',
    '  +------------+  (ground)',
  ].join('\n'),
  params: [
    param('vs', 'Source voltage', 'V', 12),
    param('r1', 'R1', 'Ω', 100),
    param('r2', 'R2', 'Ω', 200),
    param('rl', 'Load RL', 'Ω', 150),
  ],
  build: (v) =>
    netlist('thevenin-load', [
      VDC('V1', 'a', v['vs']!),
      R('R1', 'a', 'b', v['r1']!),
      R('R2', 'b', GROUND_NODE, v['r2']!),
      R('RL', 'b', GROUND_NODE, v['rl']!),
    ]),
  unknowns: [
    unknown(
      'vth',
      'Thevenin voltage seen by the load',
      'V',
      (v) => sourceLoad(v).vth,
      (m) => dcOf(withoutElement(m.circuit, 'RL')).nodeVoltages['b']!,
      (c) =>
        plan(
          "Thevenin's theorem",
          'The load is the part of interest, and everything else can be replaced by one source and one resistance.',
          () => theveninRun(c, loadPort, 'Vth'),
        ),
    ),
    unknown(
      'rth',
      'Thevenin resistance seen by the load',
      'Ω',
      (v) => sourceLoad(v).rth,
      (m) =>
        equivalentResistanceRun(m.circuit, undefined, 'b', GROUND_NODE, ['RL']).found ?? Number.NaN,
      (c) =>
        plan(
          "Thevenin's theorem",
          'With the source off, the load sees R1 in parallel with R2.',
          () => theveninRun(c, loadPort, 'Rth'),
        ),
    ),
    unknown(
      'il',
      'Load current',
      'A',
      (v) => sourceLoad(v).il,
      (m) => currentOf(m, 'RL'),
      (c) =>
        plan(
          "Thevenin's theorem",
          'Once the rest of the circuit is a source and a series resistance, the load current is one loop equation.',
          () => theveninRun(c, loadPort, 'IL'),
        ),
    ),
    unknown(
      'pl',
      'Power in the load',
      'W',
      (v) => sourceLoad(v).pl,
      (m) => m.dc!.elements['RL']!.power,
      (c) =>
        plan(
          "Thevenin's theorem",
          'Once the rest of the circuit is a source and a series resistance, the load current and power follow directly.',
          () => theveninRun(c, loadPort, 'PL'),
        ),
    ),
    unknown(
      'pmax',
      'Most power any load could take here',
      'W',
      (v) => sourceLoad(v).pmax,
      (m) => {
        const rth =
          equivalentResistanceRun(m.circuit, undefined, 'b', GROUND_NODE, ['RL']).found ??
          Number.NaN;
        const matched = dcOf(
          withElements(withoutElement(m.circuit, 'RL'), R('RL', 'b', GROUND_NODE, rth)),
        );
        return matched.elements['RL']!.power;
      },
      (c) =>
        plan(
          'Maximum power transfer',
          'The question is how much power the best possible load could take, which is fixed by the Thevenin equivalent: the load should equal the Thevenin resistance.',
          () => maxPowerRun(c, loadPort),
        ),
    ),
  ],
};

// ---------------------------------------------------------------------------------------------
// 8. Series RLC at one frequency (AC)

function seriesRlc(v: TemplateValues) {
  const w = 2 * Math.PI * v['f']!;
  const xl = w * v['l']!;
  const xc = 1 / (w * v['c']!);
  const x = xl - xc;
  const z = Math.hypot(v['r']!, x);
  const i = v['vs']! / z;
  return {
    w,
    xl,
    xc,
    x,
    z,
    i,
    vr: i * v['r']!,
    vl: i * xl,
    vc: i * xc,
    p: i * i * v['r']!,
    q: i * i * x,
    pf: v['r']! / z,
  };
}

function rlcPlan(
  target: string,
  formulaLatex: string,
  resultText: (v: TemplateValues, s: ReturnType<typeof seriesRlc>) => string,
): TemplateUnknown['plan'] {
  return (_c, v) =>
    plan(
      'Phasor analysis',
      'The source is a sine wave and every part is linear, so the steady state can be found with impedances: reactances add in series, and one division gives the current.',
      () => {
        const s = seriesRlc(v);
        const steps: Step[] = [
          note(
            'reactance',
            'Reactances',
            `At ${textQuantity(v['f']!, 'Hz')}: X_L = ωL = ${textQuantity(s.xl, 'Ω')} and X_C = 1/(ωC) = ${textQuantity(s.xc, 'Ω')}.`,
            [
              `X_L = \\omega L = ${texQuantity(s.xl, '\\Omega')}`,
              `X_C = \\frac{1}{\\omega C} = ${texQuantity(s.xc, '\\Omega')}`,
            ],
          ),
          note(
            'impedance',
            'Impedance',
            `In series the impedances add: Z = R + j(X_L − X_C), so |Z| = ${textQuantity(s.z, 'Ω')}.`,
            [`|Z| = \\sqrt{R^2 + (X_L - X_C)^2} = ${texQuantity(s.z, '\\Omega')}`],
          ),
          note('current', 'Current', `I = V / |Z| = ${textQuantity(s.i, 'A')} (rms).`, [
            `I = \\frac{V}{|Z|} = ${texQuantity(s.i, 'A')}`,
          ]),
          {
            id: 'target',
            kind: 'solve',
            title: target,
            text: resultText(v, s),
            latex: [formulaLatex],
          },
        ];
        return { steps, verification: undefined, found: undefined };
      },
    );
}

const rlcTemplate: CircuitTemplate = {
  id: 'series-rlc',
  name: 'Series RLC circuit (AC)',
  summary:
    'A resistor, inductor and capacitor in series, driven by a sine wave. Find the current, the voltage across each part, power and power factor.',
  domain: 'ac',
  diagram: [
    '       R         L',
    '  a o--/\\/\\/--o b--@@@@--o c',
    '  |                       |',
    ' (~Vs)                    C',
    '  |                       |',
    '  +-----------------------+  (ground)',
  ].join('\n'),
  params: [
    param('vs', 'Source voltage (rms)', 'V', 10),
    param('f', 'Frequency', 'Hz', 1000),
    param('r', 'R', 'Ω', 100),
    param('l', 'L', 'H', 0.01),
    param('c', 'C', 'F', 1e-6),
  ],
  build: (v) =>
    netlist('series-rlc', [
      {
        id: 'V1',
        type: 'ac_voltage',
        nodes: { P: 'a', N: GROUND_NODE },
        params: { amplitude: v['vs']! * Math.SQRT2, frequency: v['f']!, phase: 0, dcOffset: 0 },
      },
      R('R1', 'a', 'b', v['r']!),
      { id: 'L1', type: 'inductor', nodes: { A: 'b', B: 'c' }, params: { inductance: v['l']! } },
      {
        id: 'C1',
        type: 'capacitor',
        nodes: { A: 'c', B: GROUND_NODE },
        params: { capacitance: v['c']! },
      },
    ]),
  unknowns: [
    unknown(
      'i',
      'Current (rms)',
      'A',
      (v) => seriesRlc(v).i,
      (m) => abs(m.ac!.elements['R1']!.current) / Math.SQRT2,
      rlcPlan(
        'Current',
        'I = \\frac{V}{|Z|}',
        (_v, s) => `The current is ${textQuantity(s.i, 'A')} rms.`,
      ),
    ),
    unknown(
      'vr',
      'Voltage across R (rms)',
      'V',
      (v) => seriesRlc(v).vr,
      (m) => abs(m.ac!.elements['R1']!.voltage) / Math.SQRT2,
      rlcPlan(
        'Voltage across R',
        'V_R = I R',
        (_v, s) => `V_R = I R = ${textQuantity(s.vr, 'V')} rms.`,
      ),
    ),
    unknown(
      'vl',
      'Voltage across L (rms)',
      'V',
      (v) => seriesRlc(v).vl,
      (m) => abs(m.ac!.elements['L1']!.voltage) / Math.SQRT2,
      rlcPlan(
        'Voltage across L',
        'V_L = I X_L',
        (_v, s) => `V_L = I X_L = ${textQuantity(s.vl, 'V')} rms.`,
      ),
    ),
    unknown(
      'vc',
      'Voltage across C (rms)',
      'V',
      (v) => seriesRlc(v).vc,
      (m) => abs(m.ac!.elements['C1']!.voltage) / Math.SQRT2,
      rlcPlan(
        'Voltage across C',
        'V_C = I X_C',
        (_v, s) => `V_C = I X_C = ${textQuantity(s.vc, 'V')} rms.`,
      ),
    ),
    unknown(
      'p',
      'Real power',
      'W',
      (v) => seriesRlc(v).p,
      (m) => -m.ac!.elements['V1']!.power.active,
      rlcPlan(
        'Real power',
        'P = I^2 R',
        (_v, s) => `Only the resistor dissipates power: P = I² R = ${textQuantity(s.p, 'W')}.`,
      ),
    ),
    unknown(
      'q',
      'Reactive power',
      'var',
      (v) => seriesRlc(v).q,
      (m) => -m.ac!.elements['V1']!.power.reactive,
      rlcPlan(
        'Reactive power',
        'Q = I^2 (X_L - X_C)',
        (_v, s) =>
          `Q = I² (X_L − X_C) = ${textQuantity(s.q, 'var')}; positive means the circuit is inductive.`,
      ),
    ),
    unknown(
      'pf',
      'Power factor',
      '',
      (v) => seriesRlc(v).pf,
      (m) => {
        const p = m.ac!.elements['V1']!.power;
        return p.powerFactor ?? 0;
      },
      rlcPlan(
        'Power factor',
        '\\mathrm{pf} = \\frac{R}{|Z|}',
        (_v, s) => `pf = R / |Z| = ${Number(s.pf.toPrecision(4))}.`,
      ),
    ),
  ],
};

export const TEMPLATES: readonly CircuitTemplate[] = [
  dividerTemplate,
  seriesParallelTemplate,
  wheatstoneTemplate,
  tNetworkTemplate,
  piNetworkTemplate,
  twoSourceTemplate,
  theveninTemplate,
  rlcTemplate,
];

export function findTemplate(id: string): CircuitTemplate | undefined {
  return TEMPLATES.find((t) => t.id === id);
}

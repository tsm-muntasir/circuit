import { EARTH_VERTEX, jackVertex, resolveNets } from './connectivity.ts';
import type { Net } from './connectivity.ts';
import { objectDef } from './catalogue.ts';
import type { BenchDocument, ObjectRef, PlacedInstrument } from './document.ts';
import {
  dynamicBench,
  measuringLoads,
  nodeSeries,
  planGrid,
  solveWindow,
  withJumps,
} from './dynamic.ts';
import type { DynamicBench } from './dynamic.ts';
import { SCOPE_MODEL, scopePanel } from './instruments.ts';
import type { ScopeWiring } from './netlist.ts';
import { readScreen } from './scope.ts';
import type { ScopeDisplay, ScopeRecord } from './scope.ts';
import type { Settled, SimFinding } from './simulate.ts';

/**
 * The oscilloscopes of a bench, solved: for each, the islands its channels are on are solved in time from switch-on on a
 * grid chosen from its time base, and the record of each channel is the voltage at its input against the chassis
 * (docs/virtual-lab/03 section 4.3). Also the ground loops that the clips of a scope make.
 */

export interface ScopeResult {
  display: ScopeDisplay;
  findings: SimFinding[];
}

/** The finest the grid is made when the integration error is estimated too large: this many times the planned one. */
export const REFINE_LIMIT = 16;

/** A solved window that passed every check of the engine but the estimate of its integration error. */
function onlyConvergenceFailed(outcome: ReturnType<typeof solveWindow>): boolean {
  if (!outcome.ok) return false;
  const failed = outcome.result.verification.checks.filter((c) => !c.passed);
  return failed.length > 0 && failed.every((c) => c.id === 'convergence');
}

const objectOf = (instrument: PlacedInstrument): ObjectRef => ({
  kind: 'instrument',
  id: instrument.id,
});

function idleDisplay(instrument: PlacedInstrument, state: ScopeDisplay['state']): ScopeDisplay {
  const panel = scopePanel(instrument);
  const screen = readScreen(panel, { time: [], channels: [null, null] }, [false, false]);
  return {
    kind: 'scope',
    state,
    ...screen,
    triggered: false,
    fullPretrigger: false,
    verified: true,
  };
}

/** The chassis, as the engine's node of each island that has one. */
function solveScope(
  instrument: PlacedInstrument,
  wiring: ScopeWiring,
  bench: DynamicBench,
): ScopeResult {
  const panel = scopePanel(instrument);
  const findings: SimFinding[] = [];
  const objects = [objectOf(instrument)];
  const ref = instrument.ref;
  const connected: [boolean, boolean] = [
    wiring.channels[0].connected,
    wiring.channels[1].connected,
  ];
  if (!connected[0] && !connected[1]) return { display: idleDisplay(instrument, 'idle'), findings };

  // The islands the connected channels are on, once each.
  const indices = new Set<number>();
  for (const [k, channel] of wiring.channels.entries()) {
    if (!connected[k]) continue;
    const index = bench.islandOf.get(channel.input);
    if (index !== undefined) indices.add(index);
  }
  const circuits = [...indices].map((i) => bench.islands[i]!.circuit);
  // The scope's own input capacitance is the same on every bench, and the grid does not follow it.
  const ignore = new Set(
    bench.compiled.elements
      .filter((e) => e.owner.id === instrument.id && e.element.type === 'capacitor')
      .map((e) => e.element.id),
  );
  const plan = planGrid({
    timeDiv: panel.timeDiv,
    hPosition: panel.hPosition,
    circuits,
    ignore,
    loads: measuringLoads(bench.compiled),
  });
  if (!plan.ok) {
    findings.push({
      code: 'SCOPE_REFUSED',
      severity: 'warning',
      objects,
      params: { ref, cause: plan.cause, steps: plan.steps, max: plan.max },
    });
    return {
      display: {
        ...idleDisplay(instrument, 'refused'),
        refusal: { cause: plan.cause, steps: plan.steps, max: plan.max },
      },
      findings,
    };
  }

  // Solved on the planned grid first. A window whose only failed check is the estimate of the integration error is
  // solved again on a grid four times finer, up to REFINE_LIMIT times finer than planned and never past the most
  // steps the bench will take. Every island is solved on the same grid, so that the channels share their times.
  const solveAll = (factor: number): Map<number, ReturnType<typeof solveWindow>> =>
    new Map(
      [...indices].map((index) => [
        index,
        solveWindow(
          bench.islands[index]!.circuit,
          plan.stopTime,
          plan.grid.step / factor,
          panel.startup === 'steady',
        ),
      ]),
    );
  let factor = 1;
  let solved = solveAll(factor);
  while (
    factor < REFINE_LIMIT &&
    plan.grid.steps * factor * 4 <= SCOPE_MODEL.maxSteps &&
    [...solved.values()].some(onlyConvergenceFailed)
  ) {
    factor *= 4;
    solved = solveAll(factor);
  }
  const grid = { ...plan.grid, step: plan.grid.step / factor, steps: plan.grid.steps * factor };
  let time: readonly number[] = [];
  let verified = true;
  // The jumps of every island solved, so that every channel is drawn on the same times.
  const jumps = [...solved.values()].flatMap((o) => (o.ok ? o.jumps : [])).sort((a, b) => a - b);
  const channels: [number[] | null, number[] | null] = [null, null];
  for (const [k, channel] of wiring.channels.entries()) {
    if (!connected[k]) continue;
    const index = bench.islandOf.get(channel.input);
    const outcome = index === undefined ? undefined : solved.get(index);
    if (outcome === undefined) continue;
    if (!outcome.ok) {
      return {
        display: {
          ...idleDisplay(instrument, 'failed'),
          message: outcome.diagnostics.map((d) => d.message).join(' '),
        },
        findings,
      };
    }
    const entry = bench.islands[index!]!;
    const input = nodeSeries(entry, outcome.result, channel.input);
    const earth = nodeSeries(entry, outcome.result, wiring.earth);
    if (input === undefined || earth === undefined) continue;
    const drawn = withJumps(
      outcome.result.time,
      input.map((v, i) => v - earth[i]!),
      jumps,
    );
    channels[k] = drawn.values;
    time = drawn.time;
    verified = verified && outcome.result.verification.verified;
  }
  const record: ScopeRecord = { time, channels };
  const screen = readScreen(panel, record, connected);
  if (plan.grid.limitedBySampling) {
    findings.push({
      code: 'SCOPE_LIMITED_BY_SAMPLING',
      severity: 'info',
      objects,
      params: { ref },
    });
  }
  return {
    display: { kind: 'scope', state: 'ok', ...screen, grid, verified },
    findings,
  };
}

/** What a net holds, in words the finding can use: the first parts and jacks on it. */
function describe(doc: BenchDocument, net: Net): string {
  const names: string[] = [];
  for (const t of net.terminals) {
    const part = doc.parts.find((p) => p.id === t.partId);
    if (part !== undefined) names.push(`${part.ref}.${t.terminal}`);
  }
  for (const j of net.jacks) {
    const instrument = doc.instruments.find((i) => i.id === j.instrumentId);
    const earth = objectDef(instrument?.type ?? '')?.terminals.find(
      (x) => x.name === j.jack,
    )?.earth;
    if (instrument !== undefined && earth !== true) names.push(`${instrument.ref}.${j.jack}`);
  }
  if (names.length === 0) {
    return net.strips[0] === undefined ? net.vertices[0]! : `strip ${net.strips[0].strip}`;
  }
  return names.slice(0, 3).join(', ');
}

/**
 * The earthed jacks of the bench are one conductor, so a clip on one point of a circuit and an earthed jack on another
 * joins them. That is what the solve does. This finds it, by looking at what each earthed jack is on by itself.
 */
function groundLoops(doc: BenchDocument): SimFinding[] {
  const bare = resolveNets(doc, { withoutEarthTie: true });
  const groups = new Map<
    string,
    { net: Net; jacks: { instrument: PlacedInstrument; jack: string }[] }
  >();
  for (const instrument of doc.instruments) {
    for (const jack of objectDef(instrument.type)?.terminals ?? []) {
      if (jack.earth !== true) continue;
      const id = bare.netOf.get(jackVertex(instrument.id, jack.name));
      if (id === undefined) continue;
      const net = bare.nets.find((n) => n.id === id)!;
      const group = groups.get(id) ?? { net, jacks: [] };
      group.jacks.push({ instrument, jack: jack.name });
      groups.set(id, group);
    }
  }
  const list = [...groups.values()];
  if (list.length < 2) return [];
  const scope = list.flatMap((g) => g.jacks).find((j) => j.instrument.type === 'scope');
  if (scope === undefined) return [];
  // The scope's own net is first, so the finding names the clip and what it was joined to.
  const own = list.find((g) => g.jacks.some((j) => j.instrument.id === scope.instrument.id))!;
  const others = list.filter((g) => g !== own);
  const objects: ObjectRef[] = [];
  for (const g of list)
    for (const j of g.jacks)
      if (!objects.some((o) => o.id === j.instrument.id)) objects.push(objectOf(j.instrument));
  return [
    {
      code: 'SCOPE_GROUND_LOOP',
      severity: 'warning',
      objects,
      params: {
        ref: scope.instrument.ref,
        a: describe(doc, own.net),
        b: describe(doc, others[0]!.net),
      },
    },
  ];
}

export function scopeDisplays(
  doc: BenchDocument,
  settled: Settled,
): { byId: Map<string, ScopeResult>; loops: SimFinding[] } {
  const byId = new Map<string, ScopeResult>();
  const scopes = doc.instruments.filter((i) => i.type === 'scope');
  if (scopes.length === 0) return { byId, loops: [] };
  const bench = dynamicBench(doc, settled);
  for (const instrument of scopes) {
    const wiring = bench.compiled.scopes.get(instrument.id)!;
    const result = solveScope(instrument, wiring, bench);
    const used = wiring.channels.some((c) => c.connected);
    if (used && !settled.nets.netOf.has(EARTH_VERTEX)) {
      result.findings.push({
        code: 'SCOPE_NO_GROUND',
        severity: 'warning',
        objects: [objectOf(instrument)],
        params: { ref: instrument.ref },
      });
    }
    byId.set(instrument.id, result);
  }
  return { byId, loops: groundLoops(doc) };
}

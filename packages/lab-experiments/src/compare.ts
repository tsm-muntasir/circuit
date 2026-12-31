import { EARTH_VERTEX, jackVertex, objectDef, parseSeatLabel, terminalVertex } from '@eee/lab-core';
import type { ObjectRef } from '@eee/lab-core';
import type { Context } from './checks.ts';
import { referenceOf, solveReference } from './reference.ts';
import type { Experiment } from './types.ts';

/**
 * A student's circuit against the reference, by the identity of terminals and not by where anything sits on the board
 * (docs/virtual-lab/04 section 9): `R1.B` is joined to `R2.A` or it is not, in any layout. A student who builds the
 * right circuit in a different layout is right.
 */

export type ComparisonCode =
  | 'MISSING_CONNECTION'
  | 'UNEXPECTED_CONNECTION'
  | 'OPEN_CIRCUIT'
  | 'NO_GROUND'
  | 'PSU_POLARITY_REVERSED'
  | 'TRANSISTOR_PINS_WRONG';

export interface ComparisonFinding {
  code: ComparisonCode;
  severity: 'warning';
  objects: ObjectRef[];
  /** The two terminals it is about, the supply for an open circuit, no ground or a reversed supply, and the part for transistor pins. */
  params: Record<string, string>;
}

/** The sockets of the instruments that a source of the reference is: the plus and the minus of each kind. */
const SOURCE_JACKS: Readonly<Record<string, { P: string; N: string }>> = {
  psu: { P: 'POS', N: 'NEG' },
  fgen: { P: 'OUT', N: 'GND' },
  mains: { P: 'L', N: 'N' },
};

/** The name of a reference terminal on the bench: `V1.P` is the `POS` socket of `PSU1`, and `K1.A1` is `T1.P1` where the experiment says so. */
export function benchName(experiment: Experiment, id: string): string {
  const alias = experiment.names?.[id];
  if (alias !== undefined) return alias;
  const dot = id.lastIndexOf('.');
  const element = id.slice(0, dot);
  const terminal = id.slice(dot + 1);
  const instrument = experiment.bench[element];
  if (instrument === undefined) return id;
  const type = experiment.start.find((s) => s.do === 'instrument' && s.ref === instrument);
  const jacks = type?.do === 'instrument' ? SOURCE_JACKS[type.type] : undefined;
  if (jacks !== undefined && (terminal === 'P' || terminal === 'N'))
    return `${instrument}.${jacks[terminal]}`;
  return `${instrument}.${terminal === 'P' ? 'POS' : terminal === 'N' ? 'NEG' : terminal}`;
}

class Sets {
  private readonly parent = new Map<string, string>();
  find(x: string): string {
    if (!this.parent.has(x)) this.parent.set(x, x);
    let root = x;
    while (this.parent.get(root) !== root) root = this.parent.get(root)!;
    this.parent.set(x, root);
    return root;
  }
  union(a: string, b: string): void {
    this.parent.set(this.find(a), this.find(b));
  }
}

export function compareWithReference(experiment: Experiment, ctx: Context): ComparisonFinding[] {
  if (experiment.compare === false) return [];
  const { doc, res } = ctx;
  const reference = referenceOf(experiment);

  // The bench's nets. A multimeter on a current range is a conductor between its socket and COM, which is what the
  // reference means by an ideal ammeter, so its two sides are one net here.
  const nets = new Sets();
  for (const instrument of doc.instruments) {
    if (instrument.type !== 'dmm') continue;
    const com = res.netOf.get(jackVertex(instrument.id, 'COM'));
    for (const jack of ['MA', '10A']) {
      const net = res.netOf.get(jackVertex(instrument.id, jack));
      if (net !== undefined && com !== undefined) nets.union(net, com);
    }
  }

  // Every terminal of a part or instrument that is on the bench. One that nothing is joined to has a net of its own.
  const present: {
    id: string;
    node: string;
    bench: string;
    net: string;
    /** Whether anything is joined to it. */
    wired: boolean;
    object: ObjectRef;
  }[] = [];
  for (const [id, node] of reference.node) {
    const name = benchName(experiment, id);
    const seat = parseSeatLabel(doc, name);
    if (seat === undefined) continue;
    let vertex: string;
    let object: ObjectRef;
    if (seat.kind === 'terminal') {
      vertex = terminalVertex(seat.partId, seat.terminal);
      object = { kind: 'part', id: seat.partId };
    } else if (seat.kind === 'jack') {
      // The earth post of a generator is the chassis, which is where its output returns whether or not a lead is in it.
      const instrument = doc.instruments.find((i) => i.id === seat.instrumentId);
      const earthed =
        objectDef(instrument?.type ?? '')?.terminals.find((t) => t.name === seat.jack)?.earth ===
        true;
      vertex = earthed ? EARTH_VERTEX : jackVertex(seat.instrumentId, seat.jack);
      object = { kind: 'instrument', id: seat.instrumentId };
    } else continue;
    const net = res.netOf.get(vertex);
    present.push({
      id,
      node,
      bench: name,
      net: net === undefined ? `alone:${vertex}` : nets.find(net),
      wired: net !== undefined,
      object,
    });
  }

  const out: ComparisonFinding[] = [];
  const seen = new Set<string>();

  // Terminals the reference joins, that are not on one net. Nothing is said until something is joined to one of them:
  // a bench that has only been set out is not wrong yet.
  const byNode = new Map<string, typeof present>();
  for (const t of present) byNode.set(t.node, [...(byNode.get(t.node) ?? []), t]);
  for (const [, group] of [...byNode].sort((a, b) =>
    a[0].localeCompare(b[0], undefined, { numeric: true }),
  )) {
    const first = group.find((t) => t.wired);
    if (first === undefined) continue;
    const apart = group.find((t) => t.net !== first.net);
    if (apart !== undefined) {
      const key = [first.bench, apart.bench].sort().join('|');
      if (!seen.has(`m:${key}`)) {
        seen.add(`m:${key}`);
        out.push({
          code: 'MISSING_CONNECTION',
          severity: 'warning',
          objects: [first.object, apart.object],
          params: { a: first.bench, b: apart.bench },
        });
      }
    }
  }

  // Terminals the reference keeps apart, that are on one net.
  const byNet = new Map<string, typeof present>();
  for (const t of present) byNet.set(t.net, [...(byNet.get(t.net) ?? []), t]);
  for (const group of byNet.values()) {
    if (!group[0]!.wired) continue;
    const first = group[0]!;
    const other = group.find((t) => t.node !== first.node);
    if (other !== undefined) {
      const key = [first.bench, other.bench].sort().join('|');
      if (!seen.has(`u:${key}`)) {
        seen.add(`u:${key}`);
        out.push({
          code: 'UNEXPECTED_CONNECTION',
          severity: 'warning',
          objects: [first.object, other.object],
          params: { a: first.bench, b: other.bench },
        });
      }
    }
  }

  // Some of what is missing or unexpected has a name of its own, which says more than the two ends it joins or lacks. The
  // findings it explains are taken out, so that one mistake is one finding.
  const about = (f: ComparisonFinding, prefix: string): boolean =>
    [f.params['a'], f.params['b']].some((x) => x?.startsWith(`${prefix}.`));
  const explained = (prefix: string): void => {
    for (let i = out.length - 1; i >= 0; i -= 1) if (about(out[i]!, prefix)) out.splice(i, 1);
  };
  const others = (entry: (typeof present)[number], owner: string) =>
    present.filter((t) => t.net === entry.net && t !== entry && !t.bench.startsWith(`${owner}.`));

  for (const element of reference.circuit.elements) {
    // A supply: its minus is not connected, or its plus and minus are where the other's should be.
    const instrumentRef = experiment.bench[element.id];
    if (element.type === 'dc_voltage' && instrumentRef !== undefined) {
      const pos = present.find((t) => t.id === `${element.id}.P`);
      const neg = present.find((t) => t.id === `${element.id}.N`);
      if (pos === undefined || neg === undefined) continue;
      if (pos.wired && !neg.wired) {
        // Only what is said about the minus: a lead lacking elsewhere, at the plus, is still lacking.
        for (let i = out.length - 1; i >= 0; i -= 1)
          if ([out[i]!.params['a'], out[i]!.params['b']].includes(neg.bench)) out.splice(i, 1);
        out.push({
          code: 'NO_GROUND',
          severity: 'warning',
          objects: [neg.object],
          params: { supply: instrumentRef },
        });
      } else if (pos.wired && neg.wired && pos.node !== neg.node) {
        const onPlus = others(pos, instrumentRef).map((t) => t.node);
        const onMinus = others(neg, instrumentRef).map((t) => t.node);
        if (
          onPlus.length > 0 &&
          onMinus.length > 0 &&
          onPlus.every((n) => n === neg.node) &&
          onMinus.every((n) => n === pos.node)
        ) {
          explained(instrumentRef);
          out.push({
            code: 'PSU_POLARITY_REVERSED',
            severity: 'warning',
            objects: [pos.object],
            params: { supply: instrumentRef },
          });
        }
      }
    }
    // A transistor with two or more leads on the nets of other leads: collector and emitter, or drain and source, swapped.
    const pins = present.filter((t) => t.id.startsWith(`${element.id}.`));
    if (pins.length === 3 && /^[QM]/.test(element.id)) {
      const wrong = pins.filter((p) => {
        if (!p.wired) return false;
        const nodes = new Set(others(p, element.id).map((t) => t.node));
        return (
          nodes.size > 0 && !nodes.has(p.node) && pins.some((q) => q !== p && nodes.has(q.node))
        );
      });
      if (wrong.length >= 2) {
        explained(element.id);
        out.push({
          code: 'TRANSISTOR_PINS_WRONG',
          severity: 'warning',
          objects: [wrong[0]!.object],
          params: { ref: element.id },
        });
      }
    }
  }

  // A circuit that is all there, joined as it should be, with its supply on and no current in it, has a break the
  // joins do not show: a part that is not in its holes the way the leads suggest, or a switch that is open.
  if (out.length === 0 && experiment.reference !== 'topology') {
    const solved = solveReference(experiment);
    for (const element of reference.circuit.elements) {
      if (element.type !== 'dc_voltage' || experiment.bench[element.id] === undefined) continue;
      const wanted = Math.abs(solved.elements[element.id]?.current ?? 0);
      const instrument = doc.instruments.find((i) => i.ref === experiment.bench[element.id]);
      const display = instrument === undefined ? undefined : ctx.solution().displays[instrument.id];
      const complete =
        present.length >= [...reference.node.keys()].filter((id) => !/^G/.test(id)).length;
      if (
        wanted > 1e-9 &&
        complete &&
        display?.kind === 'psu' &&
        display.mode === 'CV' &&
        Math.abs(display.amps) < wanted * 1e-3
      ) {
        out.push({
          code: 'OPEN_CIRCUIT',
          severity: 'warning',
          objects: instrument === undefined ? [] : [{ kind: 'instrument', id: instrument.id }],
          params: { supply: instrument!.ref },
        });
      }
    }
  }
  return out;
}

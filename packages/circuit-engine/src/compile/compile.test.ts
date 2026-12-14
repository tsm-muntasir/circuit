import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { rotateComponents, setPort } from '../schematic/commands.ts';
import type { SchematicDocument } from '../schematic/types.ts';
import { createSeriesParallelDocument } from '../schematic/samples.ts';
import { DocBuilder, deepFreeze, voltageDivider } from '../testing/builder.ts';
import { compile } from './compile.ts';
import type { CompileResult } from './compile.ts';

function codes(result: CompileResult): string[] {
  return result.diagnostics.map((d) => d.code);
}

function errors(result: CompileResult): string[] {
  return result.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);
}

function reverseKeys(doc: SchematicDocument): SchematicDocument {
  const rev = <T>(record: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(record).reverse());
  return {
    ...doc,
    components: rev(doc.components),
    junctions: rev(doc.junctions),
    wires: rev(doc.wires),
    netLabels: rev(doc.netLabels),
    ports: rev(doc.ports),
  };
}

/**
 * Four resistors and two wires that cross at (60, 200) without a junction.
 *   wire1: R1.A (60,100) down to R3.A (60,300)       (vertical)
 *   wire2: R2.B (40,200) across to R4.A (140,200)    (horizontal)
 */
function crossing() {
  const b = new DocBuilder();
  const r1 = b.add('resistor', 100, 100);
  const r2 = b.add('resistor', 0, 200);
  const r3 = b.add('resistor', 100, 300);
  const r4 = b.add('resistor', 180, 200);
  const wire1 = b.wire(b.t(r1, 'A'), b.t(r3, 'A'));
  const wire2 = b.wire(b.t(r2, 'B'), b.t(r4, 'A'));
  return { b, r1, r2, r3, r4, wire1, wire2 };
}

describe('compile: golden case 1, the voltage divider', () => {
  const { b } = voltageDivider();
  const result = compile(b.doc);

  it('produces a circuit with no diagnostics at all', () => {
    assert.deepEqual(result.diagnostics, []);
    assert.ok(result.circuit);
  });

  it('numbers nodes by reference order and puts ground at "0"', () => {
    assert.deepEqual(result.circuit!.nodes, ['0', 'n1', 'n2']);
    assert.equal(result.circuit!.ground, '0');
  });

  it('matches the netlist in the design document', () => {
    const byId = Object.fromEntries(result.circuit!.elements.map((e) => [e.id, e]));
    assert.deepEqual(
      result.circuit!.elements.map((e) => e.id),
      ['R1', 'R2', 'V1'],
    );
    assert.deepEqual(byId['V1']!.nodes, { P: 'n1', N: '0' });
    assert.deepEqual(byId['R1']!.nodes, { A: 'n1', B: 'n2' });
    assert.deepEqual(byId['R2']!.nodes, { A: 'n2', B: '0' });
    assert.equal(byId['V1']!.params['voltage'], 10);
    assert.equal(byId['R1']!.params['resistance'], 1000);
    assert.equal(byId['R2']!.params['resistance'], 2000);
  });

  it('maps each element back to its schematic component', () => {
    const { ids } = voltageDivider();
    assert.deepEqual(result.circuit!.sourceMap, { R1: ids['r1'], R2: ids['r2'], V1: ids['v1'] });
  });
});

describe('compile: crossing wires are not connections', () => {
  it('puts the two crossing wires on different nodes', () => {
    const { b, r1, r2, r3, r4 } = crossing();
    const nodes = compile(b.doc).terminalNodes;
    assert.equal(nodes[`${r1}.A`], nodes[`${r3}.A`]);
    assert.equal(nodes[`${r2}.B`], nodes[`${r4}.A`]);
    assert.notEqual(nodes[`${r1}.A`], nodes[`${r2}.B`]);
  });

  it('reports the crossing as information only when asked', () => {
    const { b, wire1, wire2 } = crossing();
    assert.ok(!codes(compile(b.doc)).includes('I_CROSSING_NOT_CONNECTED'));
    const crossings = compile(b.doc, { reportCrossings: true }).diagnostics.filter(
      (d) => d.code === 'I_CROSSING_NOT_CONNECTED',
    );
    assert.equal(crossings.length, 1);
    assert.deepEqual(crossings[0]!.wireIds, [wire1, wire2]);
    assert.equal(crossings[0]!.severity, 'info');
  });

  it('connects them when a wire end is dropped on the other wire, which makes a junction', () => {
    const { b, r1, r2, r3, r4, wire1 } = crossing();
    const junction = b.connectToWire(b.t(r2, 'B'), wire1, 60, 200);
    const result = compile(b.doc);
    const nodes = result.terminalNodes;
    assert.equal(nodes[`${r1}.A`], nodes[`${r3}.A`]);
    assert.equal(nodes[`${r1}.A`], nodes[`${r2}.B`]);
    assert.equal(nodes[`${r1}.A`], nodes[`${r4}.A`]);
    assert.ok(junction);
  });

  it('warns when a loose junction sits on a wire it is not connected to', () => {
    const { b, wire1 } = crossing();
    const j = b.junction(60, 160);
    const near = compile(b.doc).diagnostics.filter((d) => d.code === 'W_NEAR_MISS');
    assert.ok(near.some((d) => d.wireIds?.includes(wire1) && d.junctionIds?.includes(j)));
  });
});

describe('compile: ground, net labels, junctions', () => {
  it('merges every ground symbol into node 0', () => {
    const b = new DocBuilder();
    const r1 = b.add('resistor', 100, 100);
    const r2 = b.add('resistor', 100, 300);
    const g1 = b.add('ground', 20, 100);
    const g2 = b.add('ground', 20, 300);
    b.wire(b.t(r1, 'A'), b.t(g1, 'G'));
    b.wire(b.t(r2, 'A'), b.t(g2, 'G'));
    const nodes = compile(b.doc).terminalNodes;
    assert.equal(nodes[`${r1}.A`], '0');
    assert.equal(nodes[`${r2}.A`], '0');
  });

  it('treats equal net-label names as one net and different names as different nets', () => {
    const b = new DocBuilder();
    const r1 = b.add('resistor', 100, 100);
    const r2 = b.add('resistor', 100, 300);
    const r3 = b.add('resistor', 100, 500);
    b.label('VIN', b.t(r1, 'A'));
    b.label('VIN', b.t(r2, 'A'));
    b.label('VOUT', b.t(r3, 'A'));
    const nodes = compile(b.doc).terminalNodes;
    assert.equal(nodes[`${r1}.A`], nodes[`${r2}.A`]);
    assert.notEqual(nodes[`${r1}.A`], nodes[`${r3}.A`]);
  });

  it('lists net-label names on the nodes they belong to', () => {
    const { b, ids } = voltageDivider();
    b.label('VIN', b.t(ids['r1']!, 'A'));
    const result = compile(b.doc);
    assert.deepEqual(result.circuit!.nodeLabels, { n1: ['VIN'] });
  });

  it('joins three wires at a junction into one node', () => {
    const b = new DocBuilder();
    const r1 = b.add('resistor', 100, 100);
    const r2 = b.add('resistor', 300, 100);
    const r3 = b.add('resistor', 200, 300);
    const j = b.junction(200, 200);
    b.wire(b.t(r1, 'B'), b.j(j));
    b.wire(b.t(r2, 'A'), b.j(j));
    b.wire(b.t(r3, 'A'), b.j(j));
    const nodes = compile(b.doc).terminalNodes;
    assert.equal(nodes[`${r1}.B`], nodes[`${r2}.A`]);
    assert.equal(nodes[`${r1}.B`], nodes[`${r3}.A`]);
  });
});

describe('compile: junction nodes', () => {
  it('maps each junction to the node of its net', () => {
    const { doc, ids } = createSeriesParallelDocument();
    const result = compile(doc);
    assert.equal(result.junctionNodes[ids['jTop']!], result.terminalNodes[`${ids['r2']}.A`]);
    assert.equal(result.junctionNodes[ids['jBottom']!], result.terminalNodes[`${ids['r2']}.B`]);
    assert.equal(result.junctionNodes[ids['jBottom']!], '0');
  });

  it('leaves out a junction that nothing is attached to', () => {
    const b = new DocBuilder();
    const j = b.junction(100, 100);
    assert.equal(compile(b.doc).junctionNodes[j], undefined);
  });
});

describe('compile: determinism and orientation', () => {
  it('gives the same circuit whatever order the document keys were created in', () => {
    const { b } = voltageDivider();
    const a = compile(b.doc);
    const z = compile(reverseKeys(b.doc));
    assert.deepEqual(z.circuit, a.circuit);
    assert.deepEqual(z.terminalNodes, a.terminalNodes);
  });

  it('is not changed by rotating or flipping a wired part', () => {
    const { b, ids } = voltageDivider();
    const before = compile(b.doc).circuit;
    const rotated = rotateComponents(b.doc, [ids['r1']!, ids['v1']!], 1);
    assert.ok(rotated.ok);
    assert.deepEqual(compile(rotated.doc).circuit, before);
  });

  it('does not modify its input', () => {
    const { b } = voltageDivider();
    const frozen = deepFreeze(b.doc);
    assert.doesNotThrow(() => compile(frozen, { reportCrossings: true }));
  });
});

describe('compile: values', () => {
  function withResistor(value: string | number) {
    const b = new DocBuilder();
    const r = b.add('resistor', 100, 100, { resistance: value });
    const g = b.add('ground', 20, 100);
    const v = b.add('dc_voltage', 100, 300);
    b.wire(b.t(r, 'A'), b.t(g, 'G'));
    b.wire(b.t(r, 'B'), b.t(v, 'P'));
    b.wire(b.t(v, 'N'), b.t(g, 'G'));
    return b.doc;
  }

  it('parses engineering notation in imported text values', () => {
    const result = compile(withResistor('4.7k'));
    assert.equal(result.circuit!.elements.find((e) => e.id === 'R1')!.params['resistance'], 4700);
  });

  it('rejects zero, negative and unreadable values with a message naming the part', () => {
    for (const bad of [0, -10, 'abc']) {
      const result = compile(withResistor(bad));
      assert.deepEqual(errors(result), ['E_INVALID_VALUE'], String(bad));
      assert.match(result.diagnostics[0]!.message, /R1/);
      assert.equal(result.circuit, undefined);
    }
  });
});

describe('compile: errors', () => {
  it('reports a missing ground, but still numbers the nodes', () => {
    const { b, r1, r2 } = crossing();
    const result = compile(b.doc);
    assert.ok(errors(result).includes('E_NO_GROUND'));
    assert.equal(result.circuit, undefined);
    assert.ok(result.terminalNodes[`${r1}.A`]);
    assert.ok(result.terminalNodes[`${r2}.B`]);
  });

  it('reports duplicate references', () => {
    // The editor refuses duplicates, so a clash can only come from an imported file.
    const b = new DocBuilder();
    b.add('resistor', 100, 100);
    const second = b.add('resistor', 100, 200);
    b.doc = {
      ...b.doc,
      components: { ...b.doc.components, [second]: { ...b.doc.components[second]!, ref: 'R1' } },
    };
    const d = compile(b.doc).diagnostics.find((x) => x.code === 'E_DUPLICATE_REF');
    assert.ok(d);
    assert.equal(d.componentIds?.length, 2);
  });

  it('does not treat several ground symbols as duplicate references', () => {
    const b = new DocBuilder();
    b.add('ground', 100, 100);
    b.add('ground', 200, 100);
    assert.ok(!codes(compile(b.doc)).includes('E_DUPLICATE_REF'));
  });

  it('rejects a source with both terminals on one node', () => {
    const b = new DocBuilder();
    const v = b.add('dc_voltage', 100, 100);
    b.wire(b.t(v, 'P'), b.t(v, 'N'));
    assert.ok(errors(compile(b.doc)).includes('E_SHORTED_SOURCE'));
  });

  it('warns, but does not fail, for a passive part with both terminals on one node', () => {
    const { b, ids } = voltageDivider();
    const extra = b.add('resistor', 500, 500);
    b.wire(b.t(extra, 'A'), b.t(extra, 'B'));
    const result = compile(b.doc);
    assert.ok(codes(result).includes('W_SHORTED_ELEMENT'));
    assert.ok(result.circuit);
    assert.ok(ids['r1']);
  });

  it('reports wires attached to something that no longer exists', () => {
    const { b, ids } = voltageDivider();
    const broken: SchematicDocument = {
      ...b.doc,
      components: Object.fromEntries(
        Object.entries(b.doc.components).filter(([id]) => id !== ids['r1']),
      ),
    };
    const result = compile(broken);
    assert.ok(errors(result).includes('E_INVALID_DOCUMENT'));
    assert.equal(result.circuit, undefined);
  });

  it('reports an unknown component type from an imported file', () => {
    const b = new DocBuilder();
    const r = b.add('resistor', 100, 100);
    const doc: SchematicDocument = {
      ...b.doc,
      components: { [r]: { ...b.doc.components[r]!, type: 'flux_capacitor' as never } },
    };
    assert.ok(errors(compile(doc)).includes('E_INVALID_DOCUMENT'));
  });
});

describe('compile: dependent sources', () => {
  function dependent(controller: string, extra?: (b: DocBuilder, f: string) => void) {
    const b = new DocBuilder();
    b.add('resistor', 100, 100, {}, { ref: 'R1' });
    b.add('diode', 100, 200, {}, { ref: 'D1' });
    const f = b.add('cccs', 300, 100, { controller, gain: 2 }, { ref: 'F1' });
    extra?.(b, f);
    return compile(b.doc);
  }

  it('links a CCCS to its controlling element', () => {
    const g = dependent('R1');
    assert.ok(!errors(g).includes('E_UNKNOWN_CONTROLLER'));
  });

  it('rejects a missing, empty, self or unusable controller', () => {
    for (const controller of ['R9', '', 'F1', 'D1']) {
      assert.ok(errors(dependent(controller)).includes('E_UNKNOWN_CONTROLLER'), `"${controller}"`);
    }
  });

  it('produces a control reference on the compiled element', () => {
    const b = new DocBuilder();
    const r1 = b.add('resistor', 100, 100, {}, { ref: 'R1' });
    const f1 = b.add('cccs', 300, 100, { controller: 'R1', gain: 2 }, { ref: 'F1' });
    const g = b.add('ground', 20, 20);
    b.wire(b.t(r1, 'A'), b.t(g, 'G'));
    b.wire(b.t(r1, 'B'), b.t(f1, 'A'));
    b.wire(b.t(f1, 'B'), b.t(g, 'G'));
    const result = compile(b.doc);
    const f = result.circuit!.elements.find((e) => e.id === 'F1')!;
    assert.deepEqual(f.control, { kind: 'current', elementId: 'R1' });
    assert.equal(f.params['gain'], 2);
    assert.equal(f.params['controller'], undefined);
  });
});

describe('compile: warnings about how things are drawn', () => {
  it('warns about a terminal with nothing attached', () => {
    const { b } = voltageDivider();
    const lone = b.add('resistor', 600, 600);
    const d = compile(b.doc).diagnostics.filter((x) => x.code === 'W_UNCONNECTED_TERMINAL');
    assert.equal(d.length, 2);
    assert.ok(d.every((x) => x.componentIds?.includes(lone)));
  });

  it('warns about parts that touch without a wire, instead of connecting them', () => {
    const b = new DocBuilder();
    const r1 = b.add('resistor', 100, 100); // B at (140, 100)
    const r2 = b.add('resistor', 180, 100); // A at (140, 100)
    const result = compile(b.doc);
    assert.notEqual(result.terminalNodes[`${r1}.B`], result.terminalNodes[`${r2}.A`]);
    const near = result.diagnostics.filter((d) => d.code === 'W_NEAR_MISS');
    assert.equal(near.length, 1);
    assert.match(near[0]!.message, /R1\.B.*R2\.A/);
    // The touching terminals are explained by the near-miss, so they are not also "unconnected".
    const unconnected = result.diagnostics.filter((d) => d.code === 'W_UNCONNECTED_TERMINAL');
    assert.equal(unconnected.length, 2); // R1.A and R2.B only
  });

  it('warns about a wire that goes nowhere', () => {
    const b = new DocBuilder();
    const r1 = b.add('resistor', 100, 100);
    const j = b.junction(100, 200);
    b.wire(b.t(r1, 'A'), b.j(j));
    const d = compile(b.doc).diagnostics.filter((x) => x.code === 'W_DANGLING_NET');
    assert.equal(d.length, 1);
    assert.deepEqual(d[0]!.elementIds, ['R1']);
  });

  it('accepts an open-circuit marker as an intentional break', () => {
    const b = new DocBuilder();
    const r1 = b.add('resistor', 100, 100);
    const open = b.add('open', 300, 100);
    b.wire(b.t(r1, 'B'), b.t(open, 'A'));
    const result = compile(b.doc);
    const onB = result.diagnostics.filter(
      (d) =>
        (d.code === 'W_DANGLING_NET' || d.code === 'W_UNCONNECTED_TERMINAL') &&
        d.message.includes('terminal B'),
    );
    assert.deepEqual(onB, []);
    // The open marker is not a circuit element.
    assert.ok(!(result.circuit?.elements ?? []).some((e) => e.id.startsWith('OPEN')));
  });
});

describe('compile: ports', () => {
  it('resolves analysis ports to nodes', () => {
    const { b, ids } = voltageDivider();
    const edited = setPort(b.doc, 'out', b.t(ids['r2']!, 'A'), b.t(ids['r2']!, 'B'));
    assert.ok(edited.ok);
    const result = compile(edited.doc);
    assert.deepEqual(result.circuit!.ports, [
      { id: 'p1', name: 'out', positive: 'n2', negative: '0' },
    ]);
  });
});

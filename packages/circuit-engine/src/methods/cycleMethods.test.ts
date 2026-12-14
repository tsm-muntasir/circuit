import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { C, E, I, R, V, circuit } from '../testing/netlist.ts';
import { randomNetwork } from '../testing/random.ts';
import { approxEqual } from '../verify/tolerances.ts';
import { solveBranch, solveLoop, solveMesh } from './cycleMethods.ts';
import {
  buildEdges,
  fundamentalCycles,
  loopCount,
  minimumCycleBasis,
  overusedEdges,
} from './graph.ts';
import type { MethodResult, MethodSolved } from './types.ts';

function ok(r: MethodResult): MethodSolved {
  assert.equal(r.status, 'ok', r.status === 'ok' ? '' : r.reasons.join('; '));
  return r as MethodSolved;
}
function close(actual: number, expected: number, what: string): void {
  assert.ok(
    approxEqual(actual, expected, { rtol: 1e-9, atol: 1e-12 }),
    `${what}: got ${actual}, expected ${expected}`,
  );
}
function verified(r: MethodSolved): void {
  assert.deepEqual(
    r.verification.checks.filter((c) => !c.passed),
    [],
  );
}

/** Two meshes sharing R2. Hand solution by nodal analysis: V(b) = 70/11, I(R1) = 20/11, I(R2) = 35/22, I(R3) = 5/22. */
const twoMesh = circuit(
  V('V1', 'a', '0', 10),
  R('R1', 'a', 'b', 2),
  R('R2', 'b', '0', 4),
  R('R3', 'b', 'c', 6),
  V('V2', 'c', '0', 5),
);

describe('graph', () => {
  it('counts independent loops: edges - nodes + components', () => {
    const { edges } = buildEdges(twoMesh);
    assert.equal(loopCount(edges), 2);
    assert.equal(fundamentalCycles(edges).length, 2);
    assert.equal(minimumCycleBasis(edges).length, 2);
  });

  it('leaves out capacitors, which carry no DC current', () => {
    const { edges, ignored } = buildEdges(
      circuit(V('V1', 'a', '0', 1), R('R1', 'a', 'b', 1), C('C1', 'b', '0', 1e-6)),
    );
    assert.equal(edges.length, 2);
    assert.deepEqual(
      ignored.map((e) => e.id),
      ['C1'],
    );
  });

  it('a planar circuit has a basis in which no branch is in more than two meshes; K3,3 does not', () => {
    assert.deepEqual(overusedEdges(minimumCycleBasis(buildEdges(twoMesh).edges)), []);
    const k33 = circuit(...k33Elements());
    assert.ok(overusedEdges(minimumCycleBasis(buildEdges(k33).edges)).length > 0);
  });
});

/** The complete bipartite graph K3,3 with one edge a voltage source. It cannot be drawn without crossings. */
function k33Elements() {
  const elements = [V('V1', 'a1', '0', 10)];
  const values = [120, 150, 180, 220, 270, 330, 390, 470];
  let k = 0;
  for (const a of ['a1', 'a2', 'a3']) {
    for (const b of ['0', 'b2', 'b3']) {
      if (a === 'a1' && b === '0') continue;
      elements.push(R(`R${a}${b}`.replace('0', 'g'), a, b, values[k++]!));
    }
  }
  return elements;
}

describe('mesh analysis', () => {
  const r = ok(solveMesh(twoMesh));

  it('finds the branch currents of a two-mesh circuit, matching the hand solution', () => {
    close(r.elementCurrents!['R1']!, 20 / 11, 'I(R1)');
    close(r.elementCurrents!['R2']!, 35 / 22, 'I(R2)');
    close(r.elementCurrents!['R3']!, 5 / 22, 'I(R3)');
    verified(r);
  });

  it('writes one KVL equation per mesh and shows the matrix', () => {
    assert.equal(r.equations.filter((e) => e.kind === 'kvl').length, 2);
    assert.ok(r.steps.some((s) => s.id === 'matrix'));
    assert.equal(r.steps.filter((s) => s.answer !== undefined).length, 2);
  });

  it('a current source shared by two meshes makes a supermesh', () => {
    // 12 V, R1 = 3 ohm to node b, which has a 1 A source into it and R2 = 6 ohm to ground. V(b) = 10 V.
    const c = circuit(
      V('V1', 'a', '0', 12),
      R('R1', 'a', 'b', 3),
      I('I1', '0', 'b', 1),
      R('R2', 'b', '0', 6),
    );
    const s = ok(solveMesh(c));
    close(s.elementCurrents!['R1']!, 2 / 3, 'I(R1)');
    close(s.elementCurrents!['R2']!, 10 / 6, 'I(R2)');
    close(s.elementCurrents!['I1']!, 1, 'I(I1)');
    verified(s);
    assert.ok(
      s.equations.some((e) => e.kind === 'supermesh'),
      'a supermesh equation',
    );
    assert.ok(s.steps.some((st) => /Supermesh/.test(st.title)));
  });

  it('a current source on one mesh only fixes that mesh current, and its KVL equation is dropped', () => {
    const c = circuit(V('V1', 'a', '0', 12), R('R1', 'a', 'b', 2), I('I1', 'b', '0', 2));
    const s = ok(solveMesh(c));
    close(s.elementCurrents!['R1']!, 2, 'I(R1)');
    verified(s);
    assert.equal(s.equations.filter((e) => e.kind === 'kvl').length, 0);
    assert.ok(s.steps.some((st) => /only/.test(st.title)));
  });

  it('refuses a non-planar circuit and points to loop analysis', () => {
    const result = solveMesh(circuit(...k33Elements()));
    assert.equal(result.status, 'not_applicable');
    assert.ok('reasons' in result && result.reasons[0]!.includes('loop analysis'));
  });

  it('refuses parts it does not handle', () => {
    assert.equal(
      solveMesh(circuit(V('V1', 'a', '0', 1), E('E1', 'b', '0', 'a', '0', 2), R('R1', 'b', '0', 5)))
        .status,
      'not_applicable',
    );
  });
});

describe('loop analysis', () => {
  it('solves the same circuit with fundamental loops', () => {
    const r = ok(solveLoop(twoMesh));
    close(r.elementCurrents!['R1']!, 20 / 11, 'I(R1)');
    close(r.elementCurrents!['R3']!, 5 / 22, 'I(R3)');
    verified(r);
  });

  it('works on a non-planar circuit, where mesh analysis cannot', () => {
    const r = ok(solveLoop(circuit(...k33Elements())));
    assert.equal(Object.keys(r.unknowns).length, 4);
    verified(r);
  });

  it('handles a current source that belongs to several loops', () => {
    const c = circuit(
      V('V1', 'a', '0', 12),
      R('R1', 'a', 'b', 3),
      I('I1', '0', 'b', 1),
      R('R2', 'b', '0', 6),
      R('R3', 'b', 'c', 2),
      R('R4', 'c', '0', 4),
      R('R5', 'a', 'c', 5),
    );
    verified(ok(solveLoop(c)));
  });
});

describe('branch-current analysis', () => {
  it('finds every branch current of the two-mesh circuit', () => {
    const r = ok(solveBranch(twoMesh));
    close(r.elementCurrents!['R1']!, 20 / 11, 'I(R1)');
    close(r.elementCurrents!['R2']!, 35 / 22, 'I(R2)');
    close(r.elementCurrents!['R3']!, 5 / 22, 'I(R3)');
    verified(r);
    assert.ok(
      r.equations.some((e) => e.kind === 'kcl') && r.equations.some((e) => e.kind === 'kvl'),
    );
  });

  it('has as many equations as there are branches', () => {
    const r = ok(solveBranch(twoMesh));
    assert.equal(r.equations.length, 5);
  });

  it('keeps the voltage across a current source as an unknown', () => {
    const c = circuit(
      V('V1', 'a', '0', 12),
      R('R1', 'a', 'b', 3),
      I('I1', '0', 'b', 1),
      R('R2', 'b', '0', 6),
    );
    const r = ok(solveBranch(c));
    close(r.elementCurrents!['R1']!, 2 / 3, 'I(R1)');
    // The source pushes 1 A into b, where V(b) = 10 V, so the voltage across I1 (A = ground, B = b) is V(0) - V(b) = -10 V.
    close(r.unknowns['V(I1)']!.value, -10, 'V(I1)');
    verified(r);
  });
});

describe('all three methods on random networks', () => {
  it('agree with the MNA solver wherever they apply', () => {
    for (let k = 0; k < 40; k += 1) {
      const seed = 12000 + k * 13;
      const { elements } = randomNetwork(seed, 3 + (seed % 7));
      const c = circuit(...elements);
      for (const solve of [solveLoop, solveBranch]) {
        verified(ok(solve(c)));
      }
      const mesh = solveMesh(c);
      assert.ok(
        mesh.status === 'ok' || mesh.status === 'not_applicable',
        `mesh status ${mesh.status} for seed ${seed}`,
      );
      if (mesh.status === 'ok') verified(mesh);
    }
  });
});

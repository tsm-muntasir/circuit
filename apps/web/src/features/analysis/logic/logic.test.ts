import {
  compile,
  createSeriesParallelDocument,
  createVoltageDividerDocument,
  solveDC,
} from '@eee/circuit-engine';
import type { DCSolved } from '@eee/circuit-engine';
import { fundamentalRequestSchema, methodRequestSchema, theoremRequestSchema } from '@eee/schemas';
import { describe, expect, it } from 'vitest';
import { buildAnnotations } from './annotations';
import { ANALYSES, findAnalysis } from './catalog';
import type { AnalysisRequest } from './catalog';
import { quantityText, runAnalysis, summarise } from './run';

const divider = compile(createVoltageDividerDocument().doc);
const circuit = divider.circuit!;

/** Values that satisfy each analysis on the divider circuit. */
const VALUES: Record<string, Record<string, string>> = {
  dc: {},
  power: {},
  kcl: { node: 'n2' },
  nodal: {},
  mesh: {},
  loop: {},
  branch: {},
  'equivalent-resistance': { positive: 'n2', negative: '0' },
  thevenin: { positive: 'n2', negative: '0', load: 'R2' },
  norton: { positive: 'n2', negative: '0', load: 'R2' },
  'max-power': { positive: 'n2', negative: '0', load: 'R2' },
  superposition: { node: 'n2' },
  'source-transformation': { source: 'V1' },
  millman: { positive: 'n2', negative: '0' },
  reciprocity: { source: 'V1', ammeter: 'V1' },
  compensation: { resistor: 'R2', newResistance: '4.7k' },
  substitution: { element: 'R2', as: 'voltage' },
};

describe('analysis catalog', () => {
  it('has a unique id for every analysis, and a test input for each', () => {
    const ids = ANALYSES.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Object.keys(VALUES).sort()).toEqual([...ids].sort());
  });

  it('builds a request that the shared schemas accept, for every analysis', () => {
    for (const analysis of ANALYSES) {
      const built = analysis.build(VALUES[analysis.id]!);
      expect(built.ok, analysis.id).toBe(true);
      if (!built.ok) continue;
      const request = built.request;
      if (request.kind === 'theorem')
        expect(theoremRequestSchema.safeParse(request.request).success, analysis.id).toBe(true);
      if (request.kind === 'method')
        expect(methodRequestSchema.safeParse(request.request).success, analysis.id).toBe(true);
      if (request.kind === 'fundamental')
        expect(fundamentalRequestSchema.safeParse(request.request).success, analysis.id).toBe(true);
    }
  });

  it('asks for missing required inputs by name', () => {
    expect(findAnalysis('thevenin')!.build({})).toEqual({ ok: false, error: 'Choose terminal a.' });
    expect(findAnalysis('thevenin')!.build({ positive: 'n2' })).toEqual({
      ok: false,
      error: 'Choose terminal b.',
    });
    expect(findAnalysis('compensation')!.build({ resistor: 'R1' })).toEqual({
      ok: false,
      error: 'Choose the new resistance.',
    });
    expect(findAnalysis('kcl')!.build({})).toEqual({ ok: false, error: 'Choose a node.' });
  });

  it('refuses a port whose two terminals are the same node', () => {
    const built = findAnalysis('thevenin')!.build({ positive: 'n1', negative: 'n1' });
    expect(built.ok).toBe(false);
  });

  it('reads engineering notation for the new resistance, and rejects nonsense', () => {
    const good = findAnalysis('compensation')!.build({ resistor: 'R2', newResistance: '4.7k' });
    expect(
      good.ok &&
        good.request.kind === 'theorem' &&
        good.request.request.theorem === 'compensation' &&
        good.request.request.newResistance,
    ).toBe(4700);
    expect(findAnalysis('compensation')!.build({ resistor: 'R2', newResistance: 'lots' }).ok).toBe(
      false,
    );
  });

  it('leaves optional inputs out of the request when they are empty', () => {
    const built = findAnalysis('thevenin')!.build({ positive: 'n2', negative: '0', load: '' });
    expect(
      built.ok && built.request.kind === 'theorem' && 'loadElementId' in built.request.request,
    ).toBe(false);
  });
});

describe('running an analysis', () => {
  const run = (request: AnalysisRequest) => summarise(runAnalysis(circuit, request));

  it('DC operating point: the divider gives 6.667 V and is verified', () => {
    const s = run({ kind: 'dc' });
    expect(s.status).toBe('ok');
    expect(s.verification?.verified).toBe(true);
    expect(s.answers.find((a) => a.label === 'V(n2)')?.value).toBe('6.667 V');
  });

  it('every analysis in the catalog that can run on the divider returns a verified result or a clear refusal', () => {
    for (const analysis of ANALYSES) {
      const built = analysis.build(VALUES[analysis.id]!);
      if (!built.ok) continue;
      const s = run(built.request);
      if (s.status === 'ok') {
        expect(s.verification === null || s.verification.verified, analysis.id).toBe(true);
      } else {
        expect(s.reasons.length, analysis.id).toBeGreaterThan(0);
        expect(s.answers, analysis.id).toEqual([]);
      }
    }
  });

  it('Thevenin brings steps with LaTeX, answers, and no refusal reasons', () => {
    const built = findAnalysis('thevenin')!.build(VALUES['thevenin']!);
    if (!built.ok) throw new Error(built.error);
    const s = run(built.request);
    expect(s.status).toBe('ok');
    expect(s.steps.some((step) => (step.latex?.length ?? 0) > 0)).toBe(true);
    expect(s.answers.map((a) => a.label)).toEqual(expect.arrayContaining(['Vth', 'Rth']));
    expect(s.reasons).toEqual([]);
  });

  it('maximum power returns a plot', () => {
    const built = findAnalysis('max-power')!.build(VALUES['max-power']!);
    expect(built.ok).toBe(true);
    if (built.ok) expect(run(built.request).plot?.points.length).toBeGreaterThan(10);
  });

  it('a refusal carries reasons and no answers', () => {
    const s = run({
      kind: 'theorem',
      request: { theorem: 'thevenin', positive: 'nope', negative: '0' },
    });
    expect(s.status).toBe('not_applicable');
    expect(s.reasons[0]).toMatch(/nope/);
    expect(s.answers).toEqual([]);
  });

  it('shows an infinite resistance as the infinity sign, not as "null" or "Infinity"', () => {
    expect(quantityText({ value: Number.POSITIVE_INFINITY, unit: 'Ω' })).toBe('∞ Ω');
    expect(quantityText({ value: 4700, unit: 'Ω' })).toBe('4.7 kΩ');
  });
});

describe('annotations on the schematic', () => {
  const { doc } = createVoltageDividerDocument();
  const solved = solveDC(circuit) as DCSolved;

  it('labels each node once, with its voltage, and each part with its current', () => {
    const annotations = buildAnnotations(doc, divider.terminalNodes, solved);
    const voltages = annotations.filter((a) => a.kind === 'voltage');
    const currents = annotations.filter((a) => a.kind === 'current');
    expect(voltages.map((a) => a.text).sort()).toEqual(['10 V', '6.667 V']);
    expect(currents).toHaveLength(3);
    for (const a of annotations) {
      expect(Number.isFinite(a.position.x) && Number.isFinite(a.position.y)).toBe(true);
    }
  });

  it('never labels ground, and uses unique ids', () => {
    const { doc: bigger } = createSeriesParallelDocument();
    const compiled = compile(bigger);
    const annotations = buildAnnotations(
      bigger,
      compiled.terminalNodes,
      solveDC(compiled.circuit!) as DCSolved,
    );
    expect(annotations.some((a) => a.id === 'v:0')).toBe(false);
    expect(new Set(annotations.map((a) => a.id)).size).toBe(annotations.length);
  });
});

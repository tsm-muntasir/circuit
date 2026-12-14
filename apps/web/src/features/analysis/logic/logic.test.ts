import {
  compile,
  createRcStepDocument,
  createSeriesParallelDocument,
  createSeriesRlcDocument,
  createVoltageDividerDocument,
  solveDC,
} from '@eee/circuit-engine';
import type { DCSolved } from '@eee/circuit-engine';
import {
  acOptionsSchema,
  acSweepOptionsSchema,
  fundamentalRequestSchema,
  methodRequestSchema,
  theoremRequestSchema,
  transientOptionsSchema,
} from '@eee/schemas';
import { describe, expect, it } from 'vitest';
import { buildAnnotations } from './annotations';
import { ANALYSES, defaultValues, findAnalysis } from './catalog';
import type { AnalysisRequest } from './catalog';
import { phasorText, quantityText, runAnalysis, summarise } from './run';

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
  ac: {},
  'ac-sweep': { input: 'V1', outNode: 'n2', start: '10', stop: '1k', points: '20', spacing: 'log' },
  transient: { stop: '1m', step: '10u', initial: 'zero' },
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
      if (request.kind === 'ac')
        expect(acOptionsSchema.safeParse(request.options).success, analysis.id).toBe(true);
      if (request.kind === 'ac-sweep')
        expect(acSweepOptionsSchema.safeParse(request.options).success, analysis.id).toBe(true);
      if (request.kind === 'transient')
        expect(transientOptionsSchema.safeParse(request.options).success, analysis.id).toBe(true);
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

describe('frequency and time analyses: building the request', () => {
  it("AC uses the sources' frequency when none is typed, and reads engineering notation when one is", () => {
    expect(findAnalysis('ac')!.build({})).toEqual({
      ok: true,
      request: { kind: 'ac', options: {} },
    });
    expect(findAnalysis('ac')!.build({ frequency: '1.5k' })).toEqual({
      ok: true,
      request: { kind: 'ac', options: { frequencyHz: 1500 } },
    });
    expect(findAnalysis('ac')!.build({ frequency: '-5' }).ok).toBe(false);
    expect(findAnalysis('ac')!.build({ frequency: 'fast' }).ok).toBe(false);
  });

  const sweep = {
    input: 'V1',
    outNode: 'n2',
    start: '10',
    stop: '1k',
    points: '20',
    spacing: 'log',
  };

  it('a sweep measures a node voltage or an element current, and the reference defaults to ground', () => {
    const voltage = findAnalysis('ac-sweep')!.build(sweep);
    expect(
      voltage.ok && voltage.request.kind === 'ac-sweep' && voltage.request.options.output,
    ).toEqual({
      kind: 'voltage',
      positive: 'n2',
    });
    const against = findAnalysis('ac-sweep')!.build({ ...sweep, outReference: 'n1' });
    expect(
      against.ok && against.request.kind === 'ac-sweep' && against.request.options.output,
    ).toEqual({
      kind: 'voltage',
      positive: 'n2',
      negative: 'n1',
    });
    const current = findAnalysis('ac-sweep')!.build({ ...sweep, outNode: '', outElement: 'R1' });
    expect(
      current.ok && current.request.kind === 'ac-sweep' && current.request.options.output,
    ).toEqual({
      kind: 'current',
      elementId: 'R1',
    });
  });

  it('a sweep says what is wrong with its inputs', () => {
    const error = (values: Record<string, string>): string | undefined => {
      const built = findAnalysis('ac-sweep')!.build(values);
      return built.ok ? undefined : built.error;
    };
    expect(error({ ...sweep, input: '' })).toBe('Choose the input source.');
    expect(error({ ...sweep, outNode: '' })).toMatch(/Choose an output/);
    expect(error({ ...sweep, outElement: 'R1' })).toMatch(/not both/);
    expect(error({ ...sweep, stop: '5' })).toMatch(/above the start/);
    expect(error({ ...sweep, start: '0' })).toMatch(/above zero/);
    expect(error({ ...sweep, points: '1' })).toMatch(/from 2 to 2000/);
    expect(error({ ...sweep, points: '2.5' })).toMatch(/whole number/);
  });

  it('a transient run needs a stop time and a step, and says so when they are empty', () => {
    const build = (values: Record<string, string>) => findAnalysis('transient')!.build(values);
    expect(build({})).toEqual({
      ok: false,
      error: 'Enter the stop time and the time step, or use "Suggest from circuit".',
    });
    expect(build({ stop: '5m' })).toEqual({ ok: false, error: 'Choose the time step.' });
    expect(build({ stop: '1m', step: '2m' }).ok).toBe(false);
    expect(build({ stop: '1m', step: '10u', initial: 'dc' })).toEqual({
      ok: true,
      request: {
        kind: 'transient',
        options: { stopTime: 1e-3, timeStep: 1e-5, initial: 'dc' },
      },
    });
    expect(build({ stop: '1m', step: '10u' }).ok).toBe(true);
  });

  it('starts the sweep and transient forms with sensible defaults, and the others with none', () => {
    expect(defaultValues(findAnalysis('ac-sweep')!)).toEqual({
      start: '10',
      stop: '100k',
      points: '100',
      spacing: 'log',
    });
    expect(defaultValues(findAnalysis('transient')!)).toEqual({ initial: 'zero' });
    expect(defaultValues(findAnalysis('thevenin')!)).toEqual({});
  });
});

describe('frequency and time analyses: running and summarising', () => {
  const rlc = compile(createSeriesRlcDocument().doc).circuit!;
  const rc = compile(createRcStepDocument().doc).circuit!;

  it('formats a phasor as magnitude and angle, and hides rounding noise', () => {
    expect(phasorText({ re: 0, im: -10 }, 'V')).toBe('10 V ∠ -90.00°');
    expect(phasorText({ re: 3, im: 4 }, 'A')).toBe('5 A ∠ 53.13°');
    expect(phasorText({ re: 1e-17, im: 2e-17 }, 'A', 1e-12)).toBe('0 A');
    expect(phasorText({ re: 0, im: 0 }, 'V')).toBe('0 V');
    expect(phasorText({ re: 5, im: -1e-9 }, 'V')).toBe('5 V ∠ 0.00°');
  });

  it('AC on golden case 9: 100 mA at 0 degrees in the resistor, verified, with the power of each part', () => {
    const s = summarise(runAnalysis(rlc, { kind: 'ac', options: {} }));
    expect(s.status).toBe('ok');
    expect(s.verification?.verified).toBe(true);
    const row = s.answers.find((a) => a.label === 'I(R1)')!;
    expect(row.value).toMatch(/^100 mA ∠ 0\.00°/);
    expect(row.value).toMatch(/P = 500 mW/);
    expect(row.value).toMatch(/Q = 0 var/);
    expect(s.answers.find((a) => a.label === 'Frequency')?.value).toMatch(/^159\.2 Hz/);
    expect(s.interpretation).toMatch(/peak values/);
  });

  it('AC refuses a circuit with no AC source, with a reason and no numbers', () => {
    const s = summarise(runAnalysis(circuit, { kind: 'ac', options: {} }));
    expect(s.status).toBe('failed');
    expect(s.reasons[0]).toMatch(/no AC source/);
    expect(s.answers).toEqual([]);
  });

  it('a sweep returns a Bode plot, the resonance and the bandwidth', () => {
    const s = summarise(
      runAnalysis(rlc, {
        kind: 'ac-sweep',
        options: {
          input: 'V1',
          output: { kind: 'current', elementId: 'R1' },
          startHz: 10,
          stopHz: 1000,
          points: 60,
          spacing: 'log',
        },
      }),
    );
    expect(s.status).toBe('ok');
    expect(s.verification?.verified).toBe(true);
    expect(s.bode?.points).toHaveLength(60);
    expect(s.bode?.cutoffs).toHaveLength(2);
    expect(s.bode!.peakFrequencyHz).toBeCloseTo(1000 / (2 * Math.PI), 4);
    expect(s.answers.map((a) => a.label)).toEqual(
      expect.arrayContaining(['Peak gain', 'Bandwidth']),
    );
    for (const p of s.bode!.points) expect(Number.isFinite(p.magnitudeDb)).toBe(true);
  });

  it('a transient run returns signals against time, verified, from zero at the start to 3.16 V', () => {
    const s = summarise(
      runAnalysis(rc, {
        kind: 'transient',
        options: { stopTime: 1e-3, timeStep: 1e-5, initial: 'zero' },
      }),
    );
    expect(s.status).toBe('ok');
    expect(s.verification?.verified).toBe(true);
    const series = s.series!;
    expect(series.time[0]).toBe(0);
    for (const signal of series.signals) expect(signal.values).toHaveLength(series.time.length);
    expect(series.signals.map((x) => x.label)).toEqual(expect.arrayContaining(['V(n1)', 'I(C1)']));
    const capacitor = series.signals.find((x) => x.label === 'V(n1)')!;
    expect(capacitor.values[capacitor.values.length - 1]).toBeCloseTo(3.1606, 3);
  });

  it('a transient run on an impossible start is a refusal that says why', () => {
    const s = summarise(
      runAnalysis(rc, {
        kind: 'transient',
        options: { stopTime: 1e-3, timeStep: 1e-9, initial: 'zero' },
      }),
    );
    expect(s.status).toBe('failed');
    expect(s.reasons[0]).toMatch(/steps/);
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

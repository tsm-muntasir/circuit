import { GROUND_NODE, checkRelative, solveTransient } from '@eee/circuit-engine';
import type { Element } from '@eee/circuit-engine';
import { Reader, agree, failure, formatQuantity, out, plainNumber, step, success } from './core.ts';
import type { CalcOutput, Calculator, FieldSpec } from './core.ts';
import { PORT, capacitor, circuitOf, inductor, onePortImpedance, resistor } from './onePort.ts';

const TWO_PI = 2 * Math.PI;
/** Vacuum permittivity and permeability, CODATA 2018. */
const EPSILON_0 = 8.8541878128e-12;
const MU_0 = 1.25663706212e-6;

// ---------------------------------------------------------------------------------------------
// Time constant

const TAU_INPUTS: readonly FieldSpec[] = [
  {
    key: 'kind',
    label: 'Circuit',
    kind: 'choice',
    defaultValue: 'rc',
    choices: [
      { value: 'rc', label: 'RC (resistor and capacitor)' },
      { value: 'rl', label: 'RL (resistor and inductor)' },
    ],
  },
  { key: 'resistance', label: 'Resistance', kind: 'number', unit: 'Ω', defaultValue: '1k' },
  {
    key: 'capacitance',
    label: 'Capacitance',
    kind: 'number',
    unit: 'F',
    defaultValue: '1u',
    showWhen: { key: 'kind', in: ['rc'] },
  },
  {
    key: 'inductance',
    label: 'Inductance',
    kind: 'number',
    unit: 'H',
    defaultValue: '10m',
    showWhen: { key: 'kind', in: ['rl'] },
  },
  {
    key: 'source',
    label: 'Step source voltage',
    kind: 'number',
    unit: 'V',
    optional: true,
    hint: 'Optional. A source switched on at t = 0, with the circuit starting empty.',
  },
  { key: 'time', label: 'Time after switching on', kind: 'number', unit: 's', optional: true },
];

export const timeConstant: Calculator = {
  id: 'time-constant',
  name: 'RC and RL time constant',
  category: 'components',
  summary:
    'The time constant, rise time and cut-off frequency of an RC or RL circuit, and its step response at a time.',
  formulas: [
    '\\tau_{RC} = RC, \\quad \\tau_{RL} = \\frac{L}{R}',
    'v_C(t) = V_s\\left(1 - e^{-t/\\tau}\\right), \\quad i_L(t) = \\frac{V_s}{R}\\left(1 - e^{-t/\\tau}\\right)',
    't_{r} = \\tau \\ln 9 \\approx 2.2\\,\\tau, \\quad f_c = \\frac{1}{2\\pi\\tau}',
  ],
  inputs: TAU_INPUTS,
  calculate: (values) => {
    const rd = new Reader(values, TAU_INPUTS);
    const kind = rd.choice('kind', ['rc', 'rl'] as const);
    const r = rd.number('resistance', 'Ω', { positive: true });
    const c = kind === 'rc' ? rd.number('capacitance', 'F', { positive: true }) : undefined;
    const l = kind === 'rl' ? rd.number('inductance', 'H', { positive: true }) : undefined;
    const vs = rd.number('source', 'V', { optional: true });
    const t = rd.number('time', 's', { nonNegative: true, optional: true });
    const bad = rd.failed();
    if (bad !== undefined || kind === undefined || r === undefined)
      return bad ?? failure('Invalid input.');
    const tau = kind === 'rc' ? r * c! : l! / r;

    const outputs: CalcOutput[] = [
      out('tau', 'Time constant τ', tau, 's'),
      out('settle', 'Settling time (5τ, within 0.7% of final)', 5 * tau, 's'),
      out('rise', 'Rise time, 10% to 90%', tau * Math.log(9), 's'),
      out('delay', 'Time to reach 50%', tau * Math.LN2, 's'),
      out('fc', 'Corner frequency 1/(2πτ)', 1 / (TWO_PI * tau), 'Hz'),
    ];
    const steps = [
      step(
        'tau',
        'solve',
        'Time constant',
        kind === 'rc'
          ? `τ = R C = ${formatQuantity(r, 'Ω')} × ${formatQuantity(c!, 'F')} = ${formatQuantity(tau, 's')}.`
          : `τ = L / R = ${formatQuantity(l!, 'H')} / ${formatQuantity(r, 'Ω')} = ${formatQuantity(tau, 's')}.`,
      ),
    ];

    // The circuit engine: switch a source onto the circuit and read the response.
    const final = vs ?? 1;
    const at = t !== undefined && t > 0 ? Math.min(t, 10 * tau) : tau;
    const source: Element = {
      id: 'V1',
      type: 'dc_voltage',
      nodes: { P: 'a', N: GROUND_NODE },
      params: { voltage: final },
    };
    const elements: Element[] =
      kind === 'rc'
        ? [source, resistor('R1', 'a', 'b', r), capacitor('C1', 'b', GROUND_NODE, c!)]
        : [source, resistor('R1', 'a', 'b', r), inductor('L1', 'b', GROUND_NODE, l!)];
    const run = solveTransient(circuitOf(elements), {
      stopTime: at,
      timeStep: at / 2000,
      initial: 'zero',
    });
    const lastOf = (series: number[] | undefined): number =>
      series === undefined ? Number.NaN : series[series.length - 1]!;
    const simulated =
      run.status === 'ok'
        ? kind === 'rc'
          ? lastOf(run.elementVoltages['C1'])
          : lastOf(run.elementCurrents['L1'])
        : Number.NaN;
    const fraction = (time: number): number => 1 - Math.exp(-time / tau);
    const finalValue = kind === 'rc' ? final : final / r;
    const checks = [
      checkRelative(
        'engine',
        'The circuit engine, simulating the step response, finds the same value',
        Math.abs(simulated - finalValue * fraction(at)) / Math.abs(finalValue),
        1e-5,
      ),
      agree(
        'rise',
        'The 10%–90% rise time satisfies 1 − e^(−t/τ) = 0.9 at its end',
        fraction(tau * Math.log(10)),
        0.9,
        1e-12,
      ),
    ];

    if (t !== undefined) {
      const share = fraction(t);
      outputs.push(out('fraction', 'Fraction of the final value reached', share * 100, '%'));
      steps.push(
        step(
          'fraction',
          'result',
          'Step response',
          `After ${formatQuantity(t, 's')} (${plainNumber(t / tau)} τ) the response has reached 1 − e^(−t/τ) = ${plainNumber(share * 100)}% of its final value.`,
        ),
      );
      if (vs !== undefined) {
        outputs.push(
          kind === 'rc'
            ? out('vc', 'Capacitor voltage at that time', vs * share, 'V')
            : out('il', 'Inductor current at that time', (vs / r) * share, 'A'),
        );
        if (kind === 'rl')
          outputs.push(out('vl', 'Inductor voltage at that time', vs * (1 - share), 'V'));
        else outputs.push(out('ic', 'Circuit current at that time', (vs / r) * (1 - share), 'A'));
      }
    }
    return success({ outputs, steps, checks });
  },
};

// ---------------------------------------------------------------------------------------------
// Capacitors and inductors share the same three jobs: combine, store energy, and the physical formula.

const COMBINE_AT = 1000;

/** The capacitance or inductance of a network of one kind of part, found from its impedance at 1 kHz. */
function measuredCombination(
  part: 'capacitor' | 'inductor',
  connection: 'series' | 'parallel',
  values: number[],
): number {
  const make = (id: string, a: string, b: string, value: number): Element =>
    part === 'capacitor' ? capacitor(id, a, b, value) : inductor(id, a, b, value);
  const branches: Element[] =
    connection === 'parallel'
      ? values.map((v, i) => make(`X${i + 1}`, PORT, GROUND_NODE, v))
      : values.map((v, i) =>
          make(
            `X${i + 1}`,
            i === 0 ? PORT : `m${i}`,
            i === values.length - 1 ? GROUND_NODE : `m${i + 1}`,
            v,
          ),
        );
  const z = onePortImpedance(branches, COMBINE_AT);
  if (z === undefined) return Number.NaN;
  const w = TWO_PI * COMBINE_AT;
  return part === 'capacitor' ? -1 / (w * z.im) : z.im / w;
}

const COMBINE_MODE_CHOICES = (energyLabel: string, physicalLabel: string) =>
  [
    { value: 'combine', label: 'Series or parallel combination' },
    { value: 'energy', label: energyLabel },
    { value: 'physical', label: physicalLabel },
  ] as const;

const CAPACITOR_INPUTS: readonly FieldSpec[] = [
  {
    key: 'mode',
    label: 'What to calculate',
    kind: 'choice',
    defaultValue: 'combine',
    choices: COMBINE_MODE_CHOICES('Energy and charge', 'Parallel-plate capacitor'),
  },
  {
    key: 'connection',
    label: 'Connection',
    kind: 'choice',
    defaultValue: 'parallel',
    showWhen: { key: 'mode', in: ['combine'] },
    choices: [
      { value: 'parallel', label: 'In parallel' },
      { value: 'series', label: 'In series' },
    ],
  },
  {
    key: 'values',
    label: 'Capacitors',
    kind: 'text',
    unit: 'F',
    placeholder: '10u, 22u, 47u',
    showWhen: { key: 'mode', in: ['combine'] },
  },
  {
    key: 'capacitance',
    label: 'Capacitance',
    kind: 'number',
    unit: 'F',
    showWhen: { key: 'mode', in: ['energy'] },
  },
  {
    key: 'voltage',
    label: 'Voltage across it',
    kind: 'number',
    unit: 'V',
    showWhen: { key: 'mode', in: ['energy'] },
  },
  {
    key: 'area',
    label: 'Plate area',
    kind: 'number',
    unit: 'm²',
    showWhen: { key: 'mode', in: ['physical'] },
    placeholder: '1e-4',
  },
  {
    key: 'gap',
    label: 'Gap between the plates',
    kind: 'number',
    unit: 'm',
    showWhen: { key: 'mode', in: ['physical'] },
    placeholder: '1e-3',
  },
  {
    key: 'epsilonR',
    label: 'Relative permittivity of the insulator',
    kind: 'number',
    defaultValue: '1',
    showWhen: { key: 'mode', in: ['physical'] },
    hint: '1 for air, about 4 for glass, 2.2 for PTFE.',
  },
];

export const capacitorCalculator: Calculator = {
  id: 'capacitor',
  name: 'Capacitor',
  category: 'components',
  summary:
    'Capacitors in series or parallel, the energy and charge stored, and the capacitance of two parallel plates.',
  formulas: [
    'C_{par} = C_1 + C_2 + \\cdots, \\quad \\frac{1}{C_{ser}} = \\frac{1}{C_1} + \\frac{1}{C_2} + \\cdots',
    'E = \\tfrac{1}{2} C V^2, \\quad Q = C V',
    'C = \\frac{\\varepsilon_0 \\varepsilon_r A}{d}',
  ],
  inputs: CAPACITOR_INPUTS,
  calculate: (values) => {
    const rd = new Reader(values, CAPACITOR_INPUTS);
    const mode = rd.choice('mode', ['combine', 'energy', 'physical'] as const);
    if (mode === undefined) return rd.failed() ?? failure('Invalid input.');

    if (mode === 'combine') {
      const connection = rd.choice('connection', ['series', 'parallel'] as const);
      const list = rd.list('values', 'F', { positive: true, minCount: 2, maxCount: 50 });
      const bad = rd.failed();
      if (bad !== undefined || connection === undefined || list === undefined)
        return bad ?? failure('Invalid input.');
      const parallel = connection === 'parallel';
      const total = parallel
        ? list.reduce((a, b) => a + b, 0)
        : 1 / list.reduce((a, b) => a + 1 / b, 0);
      return success({
        outputs: [out('equivalent', 'Equivalent capacitance', total, 'F')],
        steps: [
          step(
            'combine',
            'equation',
            parallel ? 'Capacitances in parallel add' : 'Reciprocals in series add',
            parallel
              ? `C = ${list.map((v) => formatQuantity(v, 'F')).join(' + ')} = ${formatQuantity(total, 'F')}.`
              : `1/C = ${list.map((v) => `1/${formatQuantity(v, 'F')}`).join(' + ')}, so C = ${formatQuantity(total, 'F')}.`,
          ),
        ],
        checks: [
          agree(
            'engine',
            'The circuit engine, from the impedance of the network at 1 kHz, finds the same capacitance',
            total,
            measuredCombination('capacitor', connection, list),
            1e-9,
          ),
        ],
      });
    }

    if (mode === 'energy') {
      const c = rd.number('capacitance', 'F', { positive: true });
      const v = rd.number('voltage', 'V');
      const bad = rd.failed();
      if (bad !== undefined || c === undefined || v === undefined)
        return bad ?? failure('Invalid input.');
      const q = c * v;
      const e = 0.5 * c * v * v;
      return success({
        outputs: [
          out('energy', 'Stored energy', e, 'J'),
          out('charge', 'Charge on the positive plate', q, 'C'),
        ],
        steps: [
          step(
            'energy',
            'solve',
            'Energy and charge',
            `Q = C V = ${formatQuantity(q, 'C')} and E = ½ C V² = ${formatQuantity(e, 'J')}.`,
          ),
        ],
        checks: [
          agree('qv', 'E = ½ Q V', 0.5 * q * v, e),
          agree('q2c', 'E = Q² / (2C)', (q * q) / (2 * c), e),
        ],
      });
    }

    const area = rd.number('area', 'm²', { positive: true });
    const gap = rd.number('gap', 'm', { positive: true });
    const er = rd.number('epsilonR', '', { min: 1 });
    const bad = rd.failed();
    if (bad !== undefined || area === undefined || gap === undefined || er === undefined)
      return bad ?? failure('Invalid input.');
    const c = (EPSILON_0 * er * area) / gap;
    const warnings =
      gap > Math.sqrt(area) / 3
        ? [
            'The gap is not small compared with the plate size, so fringing at the edges makes the real capacitance noticeably larger than this formula.',
          ]
        : [];
    return success({
      outputs: [out('c', 'Capacitance', c, 'F')],
      steps: [
        step(
          'plates',
          'solve',
          'Parallel plates',
          `C = ε₀ εᵣ A / d = ${plainNumber(EPSILON_0)} × ${plainNumber(er)} × ${plainNumber(area)} / ${plainNumber(gap)} = ${formatQuantity(c, 'F')}.`,
        ),
      ],
      warnings,
      checks: [
        agree(
          'area',
          'Working back from C gives the plate area',
          (c * gap) / (EPSILON_0 * er),
          area,
          1e-12,
        ),
      ],
    });
  },
};

const INDUCTOR_INPUTS: readonly FieldSpec[] = [
  {
    key: 'mode',
    label: 'What to calculate',
    kind: 'choice',
    defaultValue: 'combine',
    choices: COMBINE_MODE_CHOICES('Energy and flux linkage', 'Air-cored or iron-cored solenoid'),
  },
  {
    key: 'connection',
    label: 'Connection',
    kind: 'choice',
    defaultValue: 'series',
    showWhen: { key: 'mode', in: ['combine'] },
    choices: [
      { value: 'series', label: 'In series' },
      { value: 'parallel', label: 'In parallel' },
    ],
  },
  {
    key: 'values',
    label: 'Inductors (no mutual coupling)',
    kind: 'text',
    unit: 'H',
    placeholder: '10m, 22m',
    showWhen: { key: 'mode', in: ['combine'] },
  },
  {
    key: 'inductance',
    label: 'Inductance',
    kind: 'number',
    unit: 'H',
    showWhen: { key: 'mode', in: ['energy'] },
  },
  {
    key: 'current',
    label: 'Current through it',
    kind: 'number',
    unit: 'A',
    showWhen: { key: 'mode', in: ['energy'] },
  },
  {
    key: 'turns',
    label: 'Number of turns',
    kind: 'number',
    showWhen: { key: 'mode', in: ['physical'] },
    placeholder: '500',
  },
  {
    key: 'area',
    label: 'Cross-section area of the core',
    kind: 'number',
    unit: 'm²',
    showWhen: { key: 'mode', in: ['physical'] },
    placeholder: '1e-4',
  },
  {
    key: 'length',
    label: 'Length of the coil',
    kind: 'number',
    unit: 'm',
    showWhen: { key: 'mode', in: ['physical'] },
    placeholder: '0.05',
  },
  {
    key: 'muR',
    label: 'Relative permeability of the core',
    kind: 'number',
    defaultValue: '1',
    showWhen: { key: 'mode', in: ['physical'] },
    hint: '1 for air; ferrites are 100 to 10000 and more.',
  },
];

export const inductorCalculator: Calculator = {
  id: 'inductor',
  name: 'Inductor',
  category: 'components',
  summary:
    'Inductors in series or parallel, the energy and flux linkage, and the inductance of a long solenoid.',
  formulas: [
    'L_{ser} = L_1 + L_2 + \\cdots, \\quad \\frac{1}{L_{par}} = \\frac{1}{L_1} + \\frac{1}{L_2} + \\cdots',
    'E = \\tfrac{1}{2} L I^2, \\quad \\lambda = L I',
    'L = \\frac{\\mu_0 \\mu_r N^2 A}{\\ell}',
  ],
  inputs: INDUCTOR_INPUTS,
  calculate: (values) => {
    const rd = new Reader(values, INDUCTOR_INPUTS);
    const mode = rd.choice('mode', ['combine', 'energy', 'physical'] as const);
    if (mode === undefined) return rd.failed() ?? failure('Invalid input.');

    if (mode === 'combine') {
      const connection = rd.choice('connection', ['series', 'parallel'] as const);
      const list = rd.list('values', 'H', { positive: true, minCount: 2, maxCount: 50 });
      const bad = rd.failed();
      if (bad !== undefined || connection === undefined || list === undefined)
        return bad ?? failure('Invalid input.');
      const series = connection === 'series';
      const total = series
        ? list.reduce((a, b) => a + b, 0)
        : 1 / list.reduce((a, b) => a + 1 / b, 0);
      return success({
        outputs: [out('equivalent', 'Equivalent inductance', total, 'H')],
        steps: [
          step(
            'combine',
            'equation',
            series ? 'Inductances in series add' : 'Reciprocals in parallel add',
            series
              ? `L = ${list.map((v) => formatQuantity(v, 'H')).join(' + ')} = ${formatQuantity(total, 'H')}.`
              : `1/L = ${list.map((v) => `1/${formatQuantity(v, 'H')}`).join(' + ')}, so L = ${formatQuantity(total, 'H')}.`,
          ),
        ],
        checks: [
          agree(
            'engine',
            'The circuit engine, from the impedance of the network at 1 kHz, finds the same inductance',
            total,
            measuredCombination('inductor', connection, list),
            1e-9,
          ),
        ],
      });
    }

    if (mode === 'energy') {
      const l = rd.number('inductance', 'H', { positive: true });
      const i = rd.number('current', 'A');
      const bad = rd.failed();
      if (bad !== undefined || l === undefined || i === undefined)
        return bad ?? failure('Invalid input.');
      const flux = l * i;
      const e = 0.5 * l * i * i;
      return success({
        outputs: [out('energy', 'Stored energy', e, 'J'), out('flux', 'Flux linkage', flux, 'Wb')],
        steps: [
          step(
            'energy',
            'solve',
            'Energy and flux linkage',
            `λ = L I = ${formatQuantity(flux, 'Wb')} and E = ½ L I² = ${formatQuantity(e, 'J')}.`,
          ),
        ],
        checks: [
          agree('li', 'E = ½ λ I', 0.5 * flux * i, e),
          agree('l2', 'E = λ² / (2L)', (flux * flux) / (2 * l), e),
        ],
      });
    }

    const n = rd.number('turns', '', { positive: true });
    const area = rd.number('area', 'm²', { positive: true });
    const length = rd.number('length', 'm', { positive: true });
    const mu = rd.number('muR', '', { min: 1 });
    const bad = rd.failed();
    if (
      bad !== undefined ||
      n === undefined ||
      area === undefined ||
      length === undefined ||
      mu === undefined
    )
      return bad ?? failure('Invalid input.');
    const l = (MU_0 * mu * n * n * area) / length;
    const warnings =
      length < 10 * Math.sqrt(area)
        ? [
            'The coil is short compared with its width, so the long-solenoid formula overestimates the inductance.',
          ]
        : [];
    return success({
      outputs: [out('l', 'Inductance', l, 'H')],
      steps: [
        step(
          'solenoid',
          'solve',
          'Solenoid',
          `L = μ₀ μᵣ N² A / ℓ = ${plainNumber(MU_0)} × ${plainNumber(mu)} × ${plainNumber(n)}² × ${plainNumber(area)} / ${plainNumber(length)} = ${formatQuantity(l, 'H')}.`,
        ),
      ],
      warnings,
      checks: [
        agree(
          'area',
          'Working back from L gives the core area',
          (l * length) / (MU_0 * mu * n * n),
          area,
          1e-12,
        ),
      ],
    });
  },
};

// ---------------------------------------------------------------------------------------------
// Decibels

const DB_MODES = [
  {
    value: 'voltage-to-db',
    label: 'Voltage or current ratio → dB (20 log₁₀)',
    unit: '',
    result: 'dB',
  },
  { value: 'db-to-voltage', label: 'dB → voltage or current ratio', unit: 'dB', result: '' },
  { value: 'power-to-db', label: 'Power ratio → dB (10 log₁₀)', unit: '', result: 'dB' },
  { value: 'db-to-power', label: 'dB → power ratio', unit: 'dB', result: '' },
  { value: 'watts-to-dbm', label: 'Watts → dBm', unit: 'W', result: 'dBm' },
  { value: 'dbm-to-watts', label: 'dBm → watts', unit: 'dBm', result: 'W' },
  { value: 'volts-to-dbv', label: 'Volts → dBV', unit: 'V', result: 'dBV' },
  { value: 'dbv-to-volts', label: 'dBV → volts', unit: 'dBV', result: 'V' },
] as const;

const DB_INPUTS: readonly FieldSpec[] = [
  {
    key: 'mode',
    label: 'Convert',
    kind: 'choice',
    defaultValue: 'voltage-to-db',
    choices: DB_MODES.map(({ value, label }) => ({ value, label })),
  },
  { key: 'value', label: 'Value', kind: 'number', placeholder: '10' },
];

export const decibel: Calculator = {
  id: 'decibel',
  name: 'Decibels',
  category: 'conversion',
  summary: 'Convert between ratios and decibels, watts and dBm, volts and dBV.',
  formulas: [
    'G_{dB} = 20 \\log_{10} \\frac{V_2}{V_1} = 10 \\log_{10} \\frac{P_2}{P_1}',
    'P_{dBm} = 10 \\log_{10} \\frac{P}{1\\,\\mathrm{mW}}',
    'V_{dBV} = 20 \\log_{10} \\frac{V}{1\\,\\mathrm{V}}',
  ],
  inputs: DB_INPUTS,
  calculate: (values) => {
    const rd = new Reader(values, DB_INPUTS);
    const mode = rd.choice(
      'mode',
      DB_MODES.map((m) => m.value),
    );
    if (mode === undefined) return rd.failed() ?? failure('Invalid input.');
    const spec = DB_MODES.find((m) => m.value === mode)!;
    const needsPositive = spec.unit !== 'dB' && spec.unit !== 'dBm' && spec.unit !== 'dBV';
    const x = rd.number('value', spec.unit, needsPositive ? { positive: true } : {});
    const bad = rd.failed();
    if (bad !== undefined || x === undefined) return bad ?? failure('Invalid input.');

    let result: number;
    let back: number;
    let formula: string;
    switch (mode) {
      case 'voltage-to-db':
        result = 20 * Math.log10(x);
        back = 10 ** (result / 20);
        formula = `20 log₁₀(${plainNumber(x)}) = ${plainNumber(result)} dB`;
        break;
      case 'db-to-voltage':
        result = 10 ** (x / 20);
        back = 20 * Math.log10(result);
        formula = `10^(${plainNumber(x)}/20) = ${plainNumber(result)}`;
        break;
      case 'power-to-db':
        result = 10 * Math.log10(x);
        back = 10 ** (result / 10);
        formula = `10 log₁₀(${plainNumber(x)}) = ${plainNumber(result)} dB`;
        break;
      case 'db-to-power':
        result = 10 ** (x / 10);
        back = 10 * Math.log10(result);
        formula = `10^(${plainNumber(x)}/10) = ${plainNumber(result)}`;
        break;
      case 'watts-to-dbm':
        result = 10 * Math.log10(x / 1e-3);
        back = 1e-3 * 10 ** (result / 10);
        formula = `10 log₁₀(${formatQuantity(x, 'W')} / 1 mW) = ${plainNumber(result)} dBm`;
        break;
      case 'dbm-to-watts':
        result = 1e-3 * 10 ** (x / 10);
        back = 10 * Math.log10(result / 1e-3);
        formula = `1 mW × 10^(${plainNumber(x)}/10) = ${formatQuantity(result, 'W')}`;
        break;
      case 'volts-to-dbv':
        result = 20 * Math.log10(x);
        back = 10 ** (result / 20);
        formula = `20 log₁₀(${formatQuantity(x, 'V')} / 1 V) = ${plainNumber(result)} dBV`;
        break;
      case 'dbv-to-volts':
        result = 10 ** (x / 20);
        back = 20 * Math.log10(result);
        formula = `1 V × 10^(${plainNumber(x)}/20) = ${formatQuantity(result, 'V')}`;
        break;
    }
    const extras: CalcOutput[] = [];
    if (mode === 'voltage-to-db')
      extras.push(out('power', 'The same as a power ratio of', x * x, ''));
    if (mode === 'db-to-voltage')
      extras.push(out('power', 'The same as a power ratio of', result * result, ''));
    return success({
      outputs: [out('result', 'Result', result, spec.result), ...extras],
      steps: [step('convert', 'solve', 'Conversion', `${formula}.`)],
      checks: [
        agree(
          'round-trip',
          'Converting the result back gives the value you entered',
          back,
          x,
          1e-12,
        ),
        // Zero dB or a ratio of one needs an absolute comparison.
        checkRelative(
          'finite',
          'The result is a finite number',
          Number.isFinite(result) ? 0 : 1,
          0,
        ),
      ],
    });
  },
};

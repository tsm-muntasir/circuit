import { GROUND_NODE, abs, checkRelative, solveAC } from '@eee/circuit-engine';
import type { Element } from '@eee/circuit-engine';
import { Reader, agree, failure, formatQuantity, out, plainNumber, step, success } from './core.ts';
import type { CalcOutput, Calculator, FieldSpec } from './core.ts';
import { PORT, capacitor, circuitOf, inductor, resistor, voltageSource } from './onePort.ts';

const TWO_PI = 2 * Math.PI;
const SQRT3 = Math.sqrt(3);

// ---------------------------------------------------------------------------------------------
// Three-phase power

const THREE_PHASE_INPUTS: readonly FieldSpec[] = [
  {
    key: 'connection',
    label: 'Load connection',
    kind: 'choice',
    defaultValue: 'star',
    choices: [
      { value: 'star', label: 'Star (wye)' },
      { value: 'delta', label: 'Delta' },
    ],
  },
  {
    key: 'voltage',
    label: 'Line-to-line voltage (rms)',
    kind: 'number',
    unit: 'V',
    defaultValue: '400',
  },
  { key: 'pf', label: 'Power factor', kind: 'number', defaultValue: '0.85' },
  {
    key: 'pfType',
    label: 'Power factor is',
    kind: 'choice',
    defaultValue: 'lagging',
    choices: [
      { value: 'lagging', label: 'Lagging (inductive load)' },
      { value: 'leading', label: 'Leading (capacitive load)' },
    ],
  },
  {
    key: 'known',
    label: 'Known quantity',
    kind: 'choice',
    defaultValue: 'current',
    choices: [
      { value: 'current', label: 'Line current' },
      { value: 'power', label: 'Real power' },
    ],
  },
  {
    key: 'current',
    label: 'Line current (rms)',
    kind: 'number',
    unit: 'A',
    showWhen: { key: 'known', in: ['current'] },
  },
  {
    key: 'power',
    label: 'Total real power',
    kind: 'number',
    unit: 'W',
    showWhen: { key: 'known', in: ['power'] },
  },
];

export const threePhase: Calculator = {
  id: 'three-phase',
  name: 'Three-phase power',
  category: 'power',
  summary: 'Power, current and per-phase values of a balanced three-phase load, in star or delta.',
  formulas: [
    'P = \\sqrt{3}\\, V_L I_L \\cos\\varphi',
    'Q = \\sqrt{3}\\, V_L I_L \\sin\\varphi, \\quad S = \\sqrt{3}\\, V_L I_L',
    'V_{ph} = V_L/\\sqrt{3},\\ I_{ph} = I_L \\ (\\text{star}); \\quad V_{ph} = V_L,\\ I_{ph} = I_L/\\sqrt{3} \\ (\\text{delta})',
  ],
  inputs: THREE_PHASE_INPUTS,
  calculate: (values) => {
    const rd = new Reader(values, THREE_PHASE_INPUTS);
    const connection = rd.choice('connection', ['star', 'delta'] as const);
    const vl = rd.number('voltage', 'V', { positive: true });
    const pf = rd.number('pf', '', { positive: true, max: 1 });
    const lagging = rd.choice('pfType', ['lagging', 'leading'] as const);
    const known = rd.choice('known', ['current', 'power'] as const);
    const bad0 = rd.failed();
    if (
      bad0 !== undefined ||
      connection === undefined ||
      vl === undefined ||
      pf === undefined ||
      lagging === undefined ||
      known === undefined
    ) {
      return bad0 ?? failure('Invalid input.');
    }
    let il: number;
    if (known === 'current') {
      const i = rd.number('current', 'A', { positive: true });
      const bad = rd.failed();
      if (bad !== undefined || i === undefined) return bad ?? failure('Invalid input.');
      il = i;
    } else {
      const p = rd.number('power', 'W', { positive: true });
      const bad = rd.failed();
      if (bad !== undefined || p === undefined) return bad ?? failure('Invalid input.');
      il = p / (SQRT3 * vl * pf);
    }

    const sign = lagging === 'lagging' ? 1 : -1;
    const apparent = SQRT3 * vl * il;
    const p = apparent * pf;
    const sinPhi = Math.sqrt(Math.max(0, 1 - pf * pf));
    const q = sign * apparent * sinPhi;
    const star = connection === 'star';
    const vph = star ? vl / SQRT3 : vl;
    const iph = star ? il : il / SQRT3;
    const zph = vph / iph;
    const phi = (sign * (Math.acos(pf) * 180)) / Math.PI;

    // The circuit engine: one phase of the load is R in series with L (lagging) or C (leading), on a source of
    // the phase voltage. Three times its power must equal the total.
    const f = 50;
    const w = TWO_PI * f;
    const r = zph * pf;
    const x = zph * sinPhi;
    const branch: Element[] = [resistor('R1', PORT, 'm', r)];
    if (x > 0)
      branch.push(
        sign > 0
          ? inductor('L1', 'm', GROUND_NODE, x / w)
          : capacitor('C1', 'm', GROUND_NODE, 1 / (w * x)),
      );
    else branch[0] = resistor('R1', PORT, GROUND_NODE, r);
    const solved = solveAC(
      circuitOf([voltageSource('V1', PORT, GROUND_NODE, vph * Math.SQRT2, f), ...branch]),
      { frequencyHz: f },
    );
    const phase = solved.status === 'ok' ? solved.elements['V1']!.power : undefined;
    const engineP = phase === undefined ? Number.NaN : -3 * phase.active;
    const engineQ = phase === undefined ? Number.NaN : -3 * phase.reactive;

    const outputs: CalcOutput[] = [
      out('current', 'Line current', il, 'A'),
      out('p', 'Total real power P', p, 'W'),
      out('q', 'Total reactive power Q', q, 'var'),
      out('s', 'Total apparent power S', apparent, 'VA'),
      out('vph', 'Phase voltage', vph, 'V'),
      out('iph', 'Phase current', iph, 'A'),
      out('zph', 'Impedance of each phase', zph, 'Ω'),
      out('angle', 'Phase angle of the load', phi, '°'),
      out('pPhase', 'Real power per phase', p / 3, 'W'),
    ];
    return success({
      outputs,
      steps: [
        step(
          'power',
          'equation',
          'Total power',
          `S = √3 × V_L × I_L = √3 × ${formatQuantity(vl, 'V')} × ${formatQuantity(il, 'A')} = ${formatQuantity(apparent, 'VA')}, so P = S × pf = ${formatQuantity(p, 'W')} and Q = ${formatQuantity(q, 'var')}.`,
        ),
        step(
          'phase',
          'solve',
          'Per phase',
          star
            ? `In a star connection each phase has the line current and V_L/√3 = ${formatQuantity(vph, 'V')} across it.`
            : `In a delta connection each phase has the line voltage across it and I_L/√3 = ${formatQuantity(iph, 'A')} through it.`,
        ),
      ],
      checks: [
        agree(
          'phases',
          'Three phases of V_ph × I_ph × pf make the total real power',
          3 * vph * iph * pf,
          p,
        ),
        checkRelative(
          'triangle',
          'S² = P² + Q²',
          Math.abs(Math.hypot(p, q) - apparent) / apparent,
          1e-9,
        ),
        agree(
          'engine-p',
          'The circuit engine solves one phase and finds the same real power',
          engineP,
          p,
          1e-9,
        ),
        agree(
          'engine-q',
          'The circuit engine finds the same reactive power',
          pf === 1 ? 0 : engineQ,
          pf === 1 ? 0 : q,
          1e-9,
        ),
      ],
    });
  },
};

// ---------------------------------------------------------------------------------------------
// Ideal transformer

const TRANSFORMER_INPUTS: readonly FieldSpec[] = [
  { key: 'v1', label: 'Primary voltage (rms)', kind: 'number', unit: 'V', defaultValue: '230' },
  { key: 'n1', label: 'Primary turns', kind: 'number', defaultValue: '1000' },
  { key: 'n2', label: 'Secondary turns', kind: 'number', defaultValue: '100' },
  {
    key: 'load',
    label: 'Load resistance on the secondary',
    kind: 'number',
    unit: 'Ω',
    defaultValue: '10',
  },
];

export const transformer: Calculator = {
  id: 'transformer',
  name: 'Ideal transformer',
  category: 'power',
  summary:
    'Secondary voltage and current, primary current and the load seen from the primary side.',
  formulas: [
    '\\frac{V_1}{V_2} = \\frac{N_1}{N_2} = a',
    '\\frac{I_1}{I_2} = \\frac{N_2}{N_1} = \\frac{1}{a}',
    'Z_{in} = a^2 Z_L',
  ],
  inputs: TRANSFORMER_INPUTS,
  calculate: (values) => {
    const rd = new Reader(values, TRANSFORMER_INPUTS);
    const v1 = rd.number('v1', 'V', { positive: true });
    const n1 = rd.number('n1', '', { positive: true });
    const n2 = rd.number('n2', '', { positive: true });
    const load = rd.number('load', 'Ω', { positive: true });
    const bad = rd.failed();
    if (
      bad !== undefined ||
      v1 === undefined ||
      n1 === undefined ||
      n2 === undefined ||
      load === undefined
    )
      return bad ?? failure('Invalid input.');

    const a = n1 / n2;
    const v2 = v1 / a;
    const i2 = v2 / load;
    const i1 = i2 / a;
    const p = v2 * i2;
    const zin = a * a * load;

    const f = 50;
    const elements: Element[] = [
      voltageSource('V1', PORT, GROUND_NODE, v1 * Math.SQRT2, f),
      {
        id: 'T1',
        type: 'transformer_ideal',
        nodes: { P1: PORT, P2: GROUND_NODE, S1: 's', S2: GROUND_NODE },
        params: { turnsRatio: a },
      },
      resistor('RL', 's', GROUND_NODE, load),
    ];
    const solved = solveAC(circuitOf(elements), { frequencyHz: f });
    const ok = solved.status === 'ok';
    const secondary = ok ? abs(solved.nodeVoltages['s']!) / Math.SQRT2 : Number.NaN;
    const primaryCurrent = ok ? abs(solved.elements['V1']!.current) / Math.SQRT2 : Number.NaN;

    return success({
      outputs: [
        out('ratio', 'Turns ratio a = N₁/N₂', a, ''),
        out('v2', 'Secondary voltage', v2, 'V'),
        out('i2', 'Secondary current', i2, 'A'),
        out('i1', 'Primary current', i1, 'A'),
        out('p', 'Power to the load', p, 'W'),
        out('zin', 'Load seen from the primary', zin, 'Ω'),
      ],
      notes: [{ label: 'Type', text: a > 1 ? 'Step-down' : a < 1 ? 'Step-up' : '1:1 isolation' }],
      steps: [
        step(
          'ratio',
          'equation',
          'Turns ratio',
          `a = N₁/N₂ = ${plainNumber(n1)}/${plainNumber(n2)} = ${plainNumber(a)}, so V₂ = V₁/a = ${formatQuantity(v2, 'V')}.`,
        ),
        step(
          'currents',
          'solve',
          'Currents',
          `I₂ = V₂/R_L = ${formatQuantity(i2, 'A')}, and the primary carries I₁ = I₂/a = ${formatQuantity(i1, 'A')}.`,
        ),
        step(
          'reflect',
          'result',
          'Reflected load',
          `The primary sees Z_in = a² R_L = ${formatQuantity(zin, 'Ω')}, and V₁²/Z_in = ${formatQuantity((v1 * v1) / zin, 'W')} equals the load power.`,
        ),
      ],
      checks: [
        agree(
          'power',
          'The power into the primary equals the power in the load (V₁ I₁ = V₂ I₂)',
          v1 * i1,
          p,
        ),
        agree('reflected', 'V₁ / I₁ equals the reflected load a² R_L', v1 / i1, zin),
        agree('engine-v2', 'The circuit engine finds the same secondary voltage', secondary, v2),
        agree('engine-i1', 'The circuit engine finds the same primary current', primaryCurrent, i1),
      ],
    });
  },
};

// ---------------------------------------------------------------------------------------------
// Power factor and its correction

const PF_INPUTS: readonly FieldSpec[] = [
  { key: 'p', label: 'Real power', kind: 'number', unit: 'W', defaultValue: '10k' },
  { key: 'pf', label: 'Power factor', kind: 'number', defaultValue: '0.7' },
  {
    key: 'type',
    label: 'Power factor is',
    kind: 'choice',
    defaultValue: 'lagging',
    choices: [
      { value: 'lagging', label: 'Lagging (inductive load)' },
      { value: 'leading', label: 'Leading (capacitive load)' },
    ],
  },
  { key: 'voltage', label: 'Supply voltage (rms)', kind: 'number', unit: 'V', defaultValue: '230' },
  { key: 'frequency', label: 'Frequency', kind: 'number', unit: 'Hz', defaultValue: '50' },
  {
    key: 'target',
    label: 'Target power factor',
    kind: 'number',
    optional: true,
    hint: 'Leave empty to only calculate the present values.',
  },
];

export const powerFactor: Calculator = {
  id: 'power-factor',
  name: 'Power factor and correction',
  category: 'power',
  summary:
    'Reactive and apparent power of a load, and the capacitor that corrects its power factor.',
  formulas: [
    '\\mathrm{pf} = \\cos\\varphi = \\frac{P}{S}, \\quad Q = P \\tan\\varphi',
    'Q_c = P\\,(\\tan\\varphi_1 - \\tan\\varphi_2)',
    'C = \\frac{Q_c}{\\omega V^2}',
  ],
  inputs: PF_INPUTS,
  calculate: (values) => {
    const rd = new Reader(values, PF_INPUTS);
    const p = rd.number('p', 'W', { positive: true });
    const pf = rd.number('pf', '', { positive: true, max: 1 });
    const type = rd.choice('type', ['lagging', 'leading'] as const);
    const v = rd.number('voltage', 'V', { positive: true });
    const f = rd.number('frequency', 'Hz', { positive: true });
    const target = rd.number('target', '', { positive: true, max: 1, optional: true });
    const bad = rd.failed();
    if (
      bad !== undefined ||
      p === undefined ||
      pf === undefined ||
      type === undefined ||
      v === undefined ||
      f === undefined
    )
      return bad ?? failure('Invalid input.');
    if (target !== undefined && target <= pf) {
      return failure(
        `The target power factor must be higher than the present ${plainNumber(pf)}.`,
        'target',
      );
    }

    const w = TWO_PI * f;
    const sign = type === 'lagging' ? 1 : -1;
    const tan1 = Math.tan(Math.acos(pf));
    const q = sign * p * tan1;
    const s = p / pf;
    const i = s / v;
    const outputs: CalcOutput[] = [
      out('s', 'Apparent power S', s, 'VA'),
      out('q', 'Reactive power Q', q, 'var'),
      out('i', 'Line current', i, 'A'),
      out('angle', 'Phase angle', (sign * (Math.acos(pf) * 180)) / Math.PI, '°'),
    ];
    const steps = [
      step(
        'present',
        'solve',
        'The load as it is',
        `S = P/pf = ${formatQuantity(s, 'VA')}, Q = P tan φ = ${formatQuantity(q, 'var')}, and I = S/V = ${formatQuantity(i, 'A')}.`,
      ),
    ];

    // The circuit engine: the load as a resistor in parallel with a reactance, with and without the correction.
    const load: Element[] = [resistor('R1', PORT, GROUND_NODE, (v * v) / p)];
    const reactive = Math.abs(q);
    if (reactive > 0) {
      load.push(
        sign > 0
          ? inductor('L1', PORT, GROUND_NODE, (v * v) / (w * reactive))
          : capacitor('C1', PORT, GROUND_NODE, reactive / (w * v * v)),
      );
    }
    const measure = (extra: Element[]): { p: number; q: number } | undefined => {
      const solved = solveAC(
        circuitOf([voltageSource('V1', PORT, GROUND_NODE, v * Math.SQRT2, f), ...load, ...extra]),
        { frequencyHz: f },
      );
      if (solved.status !== 'ok') return undefined;
      const delivered = solved.elements['V1']!.power;
      return { p: -delivered.active, q: -delivered.reactive };
    };
    const before = measure([]);
    const checks = [
      agree(
        'engine-p',
        'The circuit engine finds the same real power',
        before?.p ?? Number.NaN,
        p,
        1e-9,
      ),
      before !== undefined && reactive === 0
        ? checkRelative(
            'engine-q',
            'The circuit engine finds no reactive power',
            Math.abs(before.q) / p,
            1e-9,
          )
        : agree(
            'engine-q',
            'The circuit engine finds the same reactive power',
            before?.q ?? Number.NaN,
            q,
            1e-9,
          ),
    ];

    if (target !== undefined) {
      const tan2 = Math.tan(Math.acos(target));
      const qAfter = sign * p * tan2;
      const qc = q - qAfter;
      const correction: Element =
        sign > 0
          ? capacitor('Ccor', PORT, GROUND_NODE, qc / (w * v * v))
          : inductor('Lcor', PORT, GROUND_NODE, (v * v) / (w * Math.abs(qc)));
      const sAfter = Math.hypot(p, qAfter);
      const iAfter = sAfter / v;
      outputs.push(
        out(
          'qc',
          sign > 0
            ? 'Reactive power the capacitor must supply'
            : 'Reactive power the inductor must absorb',
          Math.abs(qc),
          'var',
        ),
        sign > 0
          ? out('c', 'Correction capacitor (in parallel)', qc / (w * v * v), 'F')
          : out('l', 'Correction inductor (in parallel)', (v * v) / (w * Math.abs(qc)), 'H'),
        out('sAfter', 'Apparent power after correction', sAfter, 'VA'),
        out('iAfter', 'Line current after correction', iAfter, 'A'),
        out('saving', 'Reduction in line current', (1 - iAfter / i) * 100, '%'),
      );
      steps.push(
        step(
          'correct',
          'solve',
          'Correction',
          `To go from pf ${plainNumber(pf)} to ${plainNumber(target)} the reactive power must fall from ${formatQuantity(q, 'var')} to ${formatQuantity(qAfter, 'var')}, so Q_c = ${formatQuantity(Math.abs(qc), 'var')}. ${sign > 0 ? `C = Q_c/(ωV²) = ${formatQuantity(qc / (w * v * v), 'F')}` : `L = V²/(ωQ_c) = ${formatQuantity((v * v) / (w * Math.abs(qc)), 'H')}`} in parallel with the load.`,
        ),
      );
      const after = measure([correction]);
      checks.push(
        agree(
          'engine-corrected-p',
          'The circuit engine: the real power is unchanged by the correction',
          after?.p ?? Number.NaN,
          p,
          1e-9,
        ),
        checkRelative(
          'engine-corrected-q',
          'The circuit engine: the reactive power falls to the target value (compared with the apparent power)',
          after === undefined ? Number.NaN : Math.abs(after.q - qAfter) / s,
          1e-9,
        ),
        agree(
          'engine-corrected-pf',
          'The circuit engine: the power factor reaches the target',
          after === undefined ? Number.NaN : Math.abs(after.p) / Math.hypot(after.p, after.q),
          target,
          1e-9,
        ),
      );
    }
    return success({ outputs, steps, checks });
  },
};

// ---------------------------------------------------------------------------------------------
// Efficiency

const EFFICIENCY_INPUTS: readonly FieldSpec[] = [
  {
    key: 'mode',
    label: 'What is known',
    kind: 'choice',
    defaultValue: 'powers',
    choices: [
      { value: 'powers', label: 'Input power and output power' },
      { value: 'output', label: 'Output power and efficiency' },
      { value: 'input', label: 'Input power and efficiency' },
      { value: 'cascade', label: 'The efficiency of each stage of a chain' },
    ],
  },
  {
    key: 'pin',
    label: 'Input power',
    kind: 'number',
    unit: 'W',
    showWhen: { key: 'mode', in: ['powers', 'input'] },
  },
  {
    key: 'pout',
    label: 'Output power',
    kind: 'number',
    unit: 'W',
    showWhen: { key: 'mode', in: ['powers', 'output'] },
  },
  {
    key: 'eta',
    label: 'Efficiency',
    kind: 'number',
    unit: '%',
    showWhen: { key: 'mode', in: ['output', 'input'] },
  },
  {
    key: 'stages',
    label: 'Efficiencies of the stages',
    kind: 'text',
    unit: '%',
    placeholder: '95, 90, 98',
    showWhen: { key: 'mode', in: ['cascade'] },
    hint: 'In percent, in the order the power flows.',
  },
];

export const efficiency: Calculator = {
  id: 'efficiency',
  name: 'Efficiency',
  category: 'power',
  summary: 'Efficiency, losses, and the overall efficiency of a chain of stages.',
  formulas: [
    '\\eta = \\frac{P_{out}}{P_{in}}',
    'P_{loss} = P_{in} - P_{out}',
    '\\eta_{total} = \\eta_1 \\eta_2 \\cdots \\eta_n',
  ],
  inputs: EFFICIENCY_INPUTS,
  calculate: (values) => {
    const rd = new Reader(values, EFFICIENCY_INPUTS);
    const mode = rd.choice('mode', ['powers', 'output', 'input', 'cascade'] as const);
    if (mode === undefined) return rd.failed() ?? failure('Invalid input.');

    if (mode === 'cascade') {
      const stages = rd.list('stages', '', { positive: true, minCount: 2, maxCount: 20 });
      const bad = rd.failed();
      if (bad !== undefined || stages === undefined) return bad ?? failure('Invalid input.');
      if (stages.some((e) => e > 100))
        return failure('An efficiency cannot be above 100%.', 'stages');
      const total = stages.reduce((acc, e) => acc * (e / 100), 1) * 100;
      const logTotal = Math.exp(stages.reduce((acc, e) => acc + Math.log(e / 100), 0)) * 100;
      return success({
        outputs: [
          out('eta', 'Overall efficiency', total, '%'),
          out('loss', 'Share of the input power lost', 100 - total, '%'),
          ...stages.map((_, i) =>
            out(
              `after${i + 1}`,
              `Power remaining after stage ${i + 1}`,
              stages.slice(0, i + 1).reduce((acc, e) => acc * (e / 100), 1) * 100,
              '%',
            ),
          ),
        ],
        steps: [
          step(
            'product',
            'equation',
            'Efficiencies multiply',
            `η = ${stages.map((e) => plainNumber(e / 100)).join(' × ')} = ${plainNumber(total / 100)}, so ${plainNumber(total)}% of the input reaches the output.`,
          ),
        ],
        checks: [
          agree('log', 'The product agrees with the sum of logarithms', total, logTotal, 1e-9),
        ],
      });
    }

    const pin0 =
      mode === 'powers' || mode === 'input' ? rd.number('pin', 'W', { positive: true }) : undefined;
    const pout0 =
      mode === 'powers' || mode === 'output'
        ? rd.number('pout', 'W', { nonNegative: true })
        : undefined;
    const eta0 =
      mode === 'output' || mode === 'input'
        ? rd.number('eta', '%', { positive: true, max: 100 })
        : undefined;
    const bad = rd.failed();
    if (bad !== undefined) return bad;
    let pin = pin0;
    let pout = pout0;
    let eta = eta0 === undefined ? undefined : eta0 / 100;
    if (mode === 'powers') {
      if (pin === undefined || pout === undefined)
        return failure('Enter the input and output power.');
      if (pout > pin)
        return failure(
          'The output power cannot be higher than the input power. A passive device does not create energy.',
          'pout',
        );
      eta = pout / pin;
    } else if (mode === 'output') {
      if (pout === undefined || eta === undefined)
        return failure('Enter the output power and the efficiency.');
      pin = pout / eta;
    } else {
      if (pin === undefined || eta === undefined)
        return failure('Enter the input power and the efficiency.');
      pout = pin * eta;
    }
    const loss = pin! - pout!;
    return success({
      outputs: [
        out('eta', 'Efficiency', eta! * 100, '%'),
        out('pin', 'Input power', pin!, 'W'),
        out('pout', 'Output power', pout!, 'W'),
        out('loss', 'Power lost as heat', loss, 'W'),
      ],
      steps: [
        step(
          'eta',
          'equation',
          'Efficiency',
          `η = P_out / P_in = ${formatQuantity(pout!, 'W')} / ${formatQuantity(pin!, 'W')} = ${plainNumber(eta! * 100)}%, and the loss is P_in − P_out = ${formatQuantity(loss, 'W')}.`,
        ),
      ],
      checks: [
        agree('ratio', 'η × P_in = P_out', eta! * pin!, pout!),
        agree('balance', 'Output + loss = input', pout! + loss, pin!),
      ],
    });
  },
};

export const POWER_CALCULATORS = [threePhase, transformer, powerFactor, efficiency];

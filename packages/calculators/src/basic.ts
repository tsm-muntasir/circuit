import { GROUND_NODE, checkRelative, solveDC, solveFundamental } from '@eee/circuit-engine';
import type { Element, Quantity, Step } from '@eee/circuit-engine';
import { Reader, agree, failure, formatQuantity, out, plainNumber, step, success } from './core.ts';
import type { CalcOutput, Calculator, FieldSpec } from './core.ts';
import { PORT, circuitOf, resistor } from './onePort.ts';

/** "totalResistance" becomes "Total resistance". */
function labelOf(key: string): string {
  const spaced = key.replace(/([A-Z])/g, ' $1').toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function outputsOf(answer: Record<string, Quantity>): CalcOutput[] {
  return Object.entries(answer).map(([key, q]) => out(key, labelOf(key), q.value, q.unit));
}

// ---------------------------------------------------------------------------------------------
// Ohm's law

const OHM_INPUTS: readonly FieldSpec[] = [
  { key: 'voltage', label: 'Voltage', kind: 'number', unit: 'V', optional: true },
  { key: 'current', label: 'Current', kind: 'number', unit: 'A', optional: true },
  { key: 'resistance', label: 'Resistance', kind: 'number', unit: 'Ω', optional: true },
  { key: 'power', label: 'Power', kind: 'number', unit: 'W', optional: true },
];

export const ohm: Calculator = {
  id: 'ohm',
  name: "Ohm's law and power",
  category: 'basic',
  summary: 'Enter any two of voltage, current, resistance and power. The other two are found.',
  formulas: ['V = I R', 'P = V I = I^2 R = \\frac{V^2}{R}'],
  inputs: OHM_INPUTS,
  calculate: (values) => {
    const r = new Reader(values, OHM_INPUTS);
    const voltage = r.number('voltage', 'V', { optional: true });
    const current = r.number('current', 'A', { optional: true });
    const resistance = r.number('resistance', 'Ω', { optional: true });
    const power = r.number('power', 'W', { optional: true });
    const bad = r.failed();
    if (bad !== undefined) return bad;
    const result = solveFundamental({
      topic: 'ohm',
      ...(voltage !== undefined && { voltage }),
      ...(current !== undefined && { current }),
      ...(resistance !== undefined && { resistance }),
      ...(power !== undefined && { power }),
    });
    if (result.status !== 'ok') {
      return { ok: false, errors: result.reasons.map((message) => ({ message })) };
    }
    return success({
      outputs: outputsOf(result.answer),
      steps: result.steps,
      checks: result.verification.checks,
    });
  },
};

// ---------------------------------------------------------------------------------------------
// Series and parallel resistors

const COMBINE_INPUTS: readonly FieldSpec[] = [
  {
    key: 'mode',
    label: 'Connection',
    kind: 'choice',
    defaultValue: 'series',
    choices: [
      { value: 'series', label: 'In series' },
      { value: 'parallel', label: 'In parallel' },
    ],
  },
  {
    key: 'values',
    label: 'Resistors',
    kind: 'text',
    unit: 'Ω',
    placeholder: '100, 220, 4.7k',
    hint: 'Separate the values with commas or spaces.',
  },
];

export const resistorCombination: Calculator = {
  id: 'resistor-combination',
  name: 'Series and parallel resistors',
  category: 'basic',
  summary: 'The single resistance equal to several resistors in series or in parallel.',
  formulas: [
    'R_{eq} = R_1 + R_2 + \\cdots',
    '\\frac{1}{R_{eq}} = \\frac{1}{R_1} + \\frac{1}{R_2} + \\cdots',
  ],
  inputs: COMBINE_INPUTS,
  calculate: (values) => {
    const r = new Reader(values, COMBINE_INPUTS);
    const mode = r.choice('mode', ['series', 'parallel'] as const);
    const ohms = r.list('values', 'Ω', { positive: true, minCount: 2, maxCount: 50 });
    const bad = r.failed();
    if (bad !== undefined || mode === undefined || ohms === undefined)
      return bad ?? failure('Invalid input.');

    const series = mode === 'series';
    const total = series
      ? ohms.reduce((a, b) => a + b, 0)
      : 1 / ohms.reduce((a, b) => a + 1 / b, 0);
    const shares = ohms.map((value) => (series ? value / total : total / value));

    // Check with the circuit engine: push 1 A into the network and read the voltage.
    const elements: Element[] = series
      ? ohms.map((value, i) =>
          resistor(
            `R${i + 1}`,
            i === 0 ? PORT : `m${i}`,
            i === ohms.length - 1 ? GROUND_NODE : `m${i + 1}`,
            value,
          ),
        )
      : ohms.map((value, i) => resistor(`R${i + 1}`, PORT, GROUND_NODE, value));
    const measured = solveDC(
      circuitOf([
        ...elements,
        {
          id: 'I1',
          type: 'dc_current',
          nodes: { A: GROUND_NODE, B: PORT },
          params: { current: 1 },
        },
      ]),
    );
    const engineValue = measured.status === 'ok' ? measured.nodeVoltages[PORT]! : Number.NaN;

    const steps: Step[] = [
      step(
        'formula',
        'equation',
        series ? 'Resistors in series add' : 'Conductances in parallel add',
        series
          ? `The same current flows through every resistor, so the resistances add: R_eq = ${ohms.map((v) => formatQuantity(v, 'Ω')).join(' + ')} = ${formatQuantity(total, 'Ω')}.`
          : `The same voltage is across every resistor, so the conductances add: 1/R_eq = ${ohms.map((v) => `1/${formatQuantity(v, 'Ω')}`).join(' + ')}, so R_eq = ${formatQuantity(total, 'Ω')}.`,
      ),
    ];
    return success({
      outputs: [
        out('equivalent', 'Equivalent resistance', total, 'Ω'),
        out('conductance', 'Equivalent conductance', 1 / total, 'S'),
        ...ohms.map((_, i) =>
          out(
            `share${i + 1}`,
            series ? `Share of the voltage across R${i + 1}` : `Share of the current in R${i + 1}`,
            shares[i]! * 100,
            '%',
          ),
        ),
      ],
      steps,
      checks: [
        agree('engine', 'The circuit engine measures the same resistance', total, engineValue),
        checkRelative(
          'shares',
          'The shares add up to 100%',
          Math.abs(shares.reduce((a, b) => a + b, 0) - 1),
          1e-9,
        ),
      ],
    });
  },
};

// ---------------------------------------------------------------------------------------------
// Resistor colour code

const DIGIT_COLORS = [
  ['black', 'Black'],
  ['brown', 'Brown'],
  ['red', 'Red'],
  ['orange', 'Orange'],
  ['yellow', 'Yellow'],
  ['green', 'Green'],
  ['blue', 'Blue'],
  ['violet', 'Violet'],
  ['grey', 'Grey'],
  ['white', 'White'],
] as const;

const colorChoice = (
  colors: readonly (readonly [string, string])[],
): { value: string; label: string }[] => colors.map(([value, label]) => ({ value, label }));

/** Multiplier colours and their power of ten. */
const MULTIPLIER_EXPONENT: Record<string, number> = {
  black: 0,
  brown: 1,
  red: 2,
  orange: 3,
  yellow: 4,
  green: 5,
  blue: 6,
  violet: 7,
  grey: 8,
  white: 9,
  gold: -1,
  silver: -2,
};
const MULTIPLIER_COLORS = [...DIGIT_COLORS, ['gold', 'Gold'], ['silver', 'Silver']] as const;

/** Tolerance colours and their value in percent. */
const TOLERANCE_PERCENT: Record<string, number> = {
  brown: 1,
  red: 2,
  green: 0.5,
  blue: 0.25,
  violet: 0.1,
  grey: 0.05,
  gold: 5,
  silver: 10,
  none: 20,
};
const TOLERANCE_COLORS = [
  ['gold', 'Gold, ±5%'],
  ['silver', 'Silver, ±10%'],
  ['brown', 'Brown, ±1%'],
  ['red', 'Red, ±2%'],
  ['green', 'Green, ±0.5%'],
  ['blue', 'Blue, ±0.25%'],
  ['violet', 'Violet, ±0.1%'],
  ['grey', 'Grey, ±0.05%'],
  ['none', 'No band, ±20%'],
] as const;

/** Temperature coefficient colours and their value in ppm per kelvin. */
const TEMPCO_PPM: Record<string, number> = {
  black: 250,
  brown: 100,
  red: 50,
  orange: 15,
  yellow: 25,
  blue: 10,
  violet: 5,
};
const TEMPCO_COLORS = [
  ['brown', 'Brown, 100 ppm/K'],
  ['red', 'Red, 50 ppm/K'],
  ['orange', 'Orange, 15 ppm/K'],
  ['yellow', 'Yellow, 25 ppm/K'],
  ['blue', 'Blue, 10 ppm/K'],
  ['violet', 'Violet, 5 ppm/K'],
  ['black', 'Black, 250 ppm/K'],
] as const;

const COLOR_INPUTS: readonly FieldSpec[] = [
  {
    key: 'mode',
    label: 'What to do',
    kind: 'choice',
    defaultValue: 'decode',
    choices: [
      { value: 'decode', label: 'Read the bands' },
      { value: 'encode', label: 'Find the bands for a value' },
    ],
  },
  {
    key: 'bands',
    label: 'Number of bands',
    kind: 'choice',
    defaultValue: '4',
    choices: [
      { value: '4', label: '4 bands' },
      { value: '5', label: '5 bands' },
      { value: '6', label: '6 bands' },
    ],
  },
  {
    key: 'd1',
    label: 'Band 1 (first digit)',
    kind: 'choice',
    defaultValue: 'brown',
    choices: colorChoice(DIGIT_COLORS),
    showWhen: { key: 'mode', in: ['decode'] },
  },
  {
    key: 'd2',
    label: 'Band 2 (second digit)',
    kind: 'choice',
    defaultValue: 'black',
    choices: colorChoice(DIGIT_COLORS),
    showWhen: { key: 'mode', in: ['decode'] },
  },
  {
    key: 'd3',
    label: 'Band 3 (third digit)',
    kind: 'choice',
    defaultValue: 'black',
    choices: colorChoice(DIGIT_COLORS),
    showWhen: { key: 'bands', in: ['5', '6'] },
  },
  {
    key: 'mult',
    label: 'Multiplier band',
    kind: 'choice',
    defaultValue: 'red',
    choices: colorChoice(MULTIPLIER_COLORS),
    showWhen: { key: 'mode', in: ['decode'] },
  },
  {
    key: 'tol',
    label: 'Tolerance band',
    kind: 'choice',
    defaultValue: 'gold',
    choices: colorChoice(TOLERANCE_COLORS),
  },
  {
    key: 'tempco',
    label: 'Temperature coefficient band',
    kind: 'choice',
    defaultValue: 'brown',
    choices: colorChoice(TEMPCO_COLORS),
    showWhen: { key: 'bands', in: ['6'] },
  },
  {
    key: 'value',
    label: 'Resistance',
    kind: 'number',
    unit: 'Ω',
    showWhen: { key: 'mode', in: ['encode'] },
    placeholder: '4.7k',
  },
];

const titleCase = (color: string): string =>
  color === 'none' ? 'No band' : color.charAt(0).toUpperCase() + color.slice(1);

/** The colour for a digit, or for a multiplier exponent. */
function digitColor(digit: number): string {
  return DIGIT_COLORS[digit]![0];
}
function multiplierColor(exponent: number): string | undefined {
  return Object.entries(MULTIPLIER_EXPONENT).find(([, e]) => e === exponent)?.[0];
}

export const colorCode: Calculator = {
  id: 'color-code',
  name: 'Resistor colour code',
  category: 'basic',
  summary: 'Read the value of a resistor from its colour bands, or find the bands for a value.',
  formulas: ['R = (10 d_1 + d_2) \\times 10^{m}', 'R = (100 d_1 + 10 d_2 + d_3) \\times 10^{m}'],
  inputs: COLOR_INPUTS,
  calculate: (values) => {
    const r = new Reader(values, COLOR_INPUTS);
    const mode = r.choice('mode', ['decode', 'encode'] as const);
    const bandCount = r.choice('bands', ['4', '5', '6'] as const);
    const tolColor = r.choice('tol', Object.keys(TOLERANCE_PERCENT));
    if (mode === undefined || bandCount === undefined || tolColor === undefined)
      return r.failed() ?? failure('Invalid input.');
    const digitCount = bandCount === '4' ? 2 : 3;
    const tolerance = TOLERANCE_PERCENT[tolColor]!;
    const tempcoColor = bandCount === '6' ? r.choice('tempco', Object.keys(TEMPCO_PPM)) : undefined;

    let digits: number;
    let exponent: number;
    const warnings: string[] = [];
    let bands: string[];

    if (mode === 'decode') {
      const keys = ['d1', 'd2', ...(digitCount === 3 ? ['d3'] : [])];
      const colors = keys.map((k) =>
        r.choice(
          k,
          DIGIT_COLORS.map(([c]) => c),
        ),
      );
      const multiplier = r.choice('mult', Object.keys(MULTIPLIER_EXPONENT));
      const bad = r.failed();
      if (bad !== undefined || multiplier === undefined) return bad ?? failure('Invalid input.');
      digits = colors.reduce(
        (acc, c) => acc * 10 + DIGIT_COLORS.findIndex(([name]) => name === c),
        0,
      );
      exponent = MULTIPLIER_EXPONENT[multiplier]!;
      bands = [
        ...(colors as string[]),
        multiplier,
        tolColor,
        ...(tempcoColor === undefined ? [] : [tempcoColor]),
      ];
    } else {
      const wanted = r.number('value', 'Ω', { positive: true });
      const bad = r.failed();
      if (bad !== undefined || wanted === undefined) return bad ?? failure('Invalid input.');
      const e = Math.floor(Math.log10(wanted));
      let multExp = e - (digitCount - 1);
      let mantissa = Math.round(wanted / Number(`1e${multExp}`));
      if (mantissa >= 10 ** digitCount) {
        mantissa = Math.round(mantissa / 10);
        multExp += 1;
      }
      if (multiplierColor(multExp) === undefined) {
        return failure(
          `${formatQuantity(wanted, 'Ω')} is outside what ${bandCount} bands can show (0.01 Ω to ${formatQuantity((10 ** digitCount - 1) * 1e9, 'Ω')}).`,
          'value',
        );
      }
      digits = mantissa;
      exponent = multExp;
      const digitText = String(mantissa).padStart(digitCount, '0');
      bands = [
        ...[...digitText].map((d) => digitColor(Number(d))),
        multiplierColor(multExp)!,
        tolColor,
        ...(tempcoColor === undefined ? [] : [tempcoColor]),
      ];
      const nearest = digits * Number(`1e${exponent}`);
      if (Math.abs(nearest - wanted) > 1e-9 * wanted) {
        warnings.push(
          `${formatQuantity(wanted, 'Ω')} cannot be shown exactly with ${digitCount} digits. The nearest value is ${formatQuantity(nearest, 'Ω')}.`,
        );
      }
    }

    const nominal = digits * 10 ** exponent;
    const lower = nominal * (1 - tolerance / 100);
    const upper = nominal * (1 + tolerance / 100);
    const decodedAgain = Number(`${digits}e${exponent}`);

    const outputs = [
      out('resistance', 'Resistance', nominal, 'Ω'),
      out('tolerance', 'Tolerance', tolerance, '%'),
      out('lower', 'Lowest value in tolerance', lower, 'Ω'),
      out('upper', 'Highest value in tolerance', upper, 'Ω'),
      ...(tempcoColor === undefined
        ? []
        : [out('tempco', 'Temperature coefficient', TEMPCO_PPM[tempcoColor]!, 'ppm')]),
    ];
    return success({
      outputs,
      notes: [{ label: 'Bands', text: bands.map(titleCase).join(' – ') }],
      steps: [
        step(
          'digits',
          'equation',
          'Significant digits and multiplier',
          `The digits are ${String(digits).padStart(digitCount, '0')} and the multiplier is 10^${exponent}, so R = ${digits} × 10^${exponent} = ${formatQuantity(nominal, 'Ω')}.`,
        ),
        step(
          'tolerance',
          'result',
          'Tolerance',
          `The tolerance band is ±${plainNumber(tolerance)}%, so the resistor lies between ${formatQuantity(lower, 'Ω')} and ${formatQuantity(upper, 'Ω')}.`,
        ),
      ],
      warnings,
      checks: [
        agree(
          'decimal',
          'The value agrees when the digits and exponent are read as a decimal number',
          nominal,
          decodedAgain,
          1e-12,
        ),
        checkRelative(
          'order',
          'The lower limit is below the value and the upper limit above it',
          lower <= nominal && nominal <= upper ? 0 : 1,
          0,
        ),
      ],
    });
  },
};

// ---------------------------------------------------------------------------------------------
// Voltage and current dividers (the engine does the work)

const DIVIDER_INPUTS = (source: 'voltage' | 'current'): readonly FieldSpec[] => [
  source === 'voltage'
    ? { key: 'source', label: 'Input voltage', kind: 'number', unit: 'V' }
    : { key: 'source', label: 'Input current', kind: 'number', unit: 'A' },
  {
    key: 'resistors',
    label: 'Resistors',
    kind: 'text',
    unit: 'Ω',
    placeholder: '1k, 2k, 3.3k',
    hint: 'Separate the values with commas or spaces.',
  },
  {
    key: 'target',
    label: 'Find it for resistor number',
    kind: 'number',
    defaultValue: '1',
    hint: 'Counting from 1, in the order typed.',
  },
];

function dividerCalculator(kind: 'voltage' | 'current'): Calculator {
  const inputs = DIVIDER_INPUTS(kind);
  return {
    id: `${kind}-divider`,
    name: `${kind === 'voltage' ? 'Voltage' : 'Current'} divider`,
    category: 'basic',
    summary:
      kind === 'voltage'
        ? 'How a voltage divides across resistors in series.'
        : 'How a current divides between resistors in parallel.',
    formulas:
      kind === 'voltage'
        ? ['V_k = V_{in} \\, \\frac{R_k}{R_1 + R_2 + \\cdots}']
        : ['I_k = I_{in} \\, \\frac{1/R_k}{1/R_1 + 1/R_2 + \\cdots}'],
    inputs,
    calculate: (values) => {
      const r = new Reader(values, inputs);
      const source = r.number('source', kind === 'voltage' ? 'V' : 'A');
      const resistances = r.list('resistors', 'Ω', { positive: true, minCount: 2, maxCount: 50 });
      const target = r.number('target', '', { integer: true, min: 1 });
      const bad = r.failed();
      if (
        bad !== undefined ||
        source === undefined ||
        resistances === undefined ||
        target === undefined
      ) {
        return bad ?? failure('Invalid input.');
      }
      if (target > resistances.length) {
        return failure(`There are only ${resistances.length} resistors.`, 'target');
      }
      const result = solveFundamental(
        kind === 'voltage'
          ? { topic: 'voltage-divider', voltage: source, resistances, target: target - 1 }
          : { topic: 'current-divider', current: source, resistances, target: target - 1 },
      );
      if (result.status !== 'ok')
        return { ok: false, errors: result.reasons.map((message) => ({ message })) };

      // The shares of every resistor must add up to the input.
      const total = resistances.reduce((a, b) => a + b, 0);
      const conductance = resistances.reduce((a, b) => a + 1 / b, 0);
      const shares = resistances.map((value) =>
        kind === 'voltage' ? (source * value) / total : (source * (1 / value)) / conductance,
      );
      return success({
        outputs: [
          ...outputsOf(result.answer),
          ...shares.map((share, i) =>
            out(
              `all${i + 1}`,
              `${kind === 'voltage' ? 'Voltage across' : 'Current in'} R${i + 1}`,
              share,
              kind === 'voltage' ? 'V' : 'A',
            ),
          ),
        ],
        steps: result.steps,
        checks: [
          ...result.verification.checks,
          agree(
            'sum',
            `The ${kind === 'voltage' ? 'voltages add up to the input voltage' : 'currents add up to the input current'}`,
            shares.reduce((a, b) => a + b, 0),
            source,
          ),
        ],
      });
    },
  };
}

export const voltageDivider = dividerCalculator('voltage');
export const currentDivider = dividerCalculator('current');

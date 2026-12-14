import {
  GROUND_NODE,
  abs,
  add,
  checkRelative,
  conj,
  div,
  fromPolar,
  mul,
  scale,
  solveAC,
  sub,
} from '@eee/circuit-engine';
import type { Complex, Element, Step } from '@eee/circuit-engine';
import { formatPolar, formatRectangular, degrees, parseComplex } from './complexText.ts';
import {
  Reader,
  agree,
  failure,
  formatQuantity,
  out,
  plainNumber,
  relativeError,
  step,
  success,
} from './core.ts';
import type { CalcOutput, Calculator, FieldSpec } from './core.ts';
import {
  PORT,
  capacitor,
  circuitOf,
  inductor,
  onePortImpedance,
  resistor,
  voltageSource,
} from './onePort.ts';

const TWO_PI = 2 * Math.PI;
const complexError = (a: Complex, b: Complex): number => {
  const scaleOf = Math.max(abs(a), abs(b));
  return scaleOf === 0 ? 0 : abs(sub(a, b)) / scaleOf;
};

const FREQUENCY: FieldSpec = {
  key: 'frequency',
  label: 'Frequency',
  kind: 'number',
  unit: 'Hz',
  defaultValue: '1k',
};
const CONNECTION: FieldSpec = {
  key: 'connection',
  label: 'Connection',
  kind: 'choice',
  defaultValue: 'series',
  choices: [
    { value: 'series', label: 'In series' },
    { value: 'parallel', label: 'In parallel' },
  ],
};
const RLC_PARTS: readonly FieldSpec[] = [
  { key: 'resistance', label: 'Resistance', kind: 'number', unit: 'Ω', optional: true },
  { key: 'inductance', label: 'Inductance', kind: 'number', unit: 'H', optional: true },
  { key: 'capacitance', label: 'Capacitance', kind: 'number', unit: 'F', optional: true },
];

// ---------------------------------------------------------------------------------------------
// Reactance

const REACTANCE_INPUTS: readonly FieldSpec[] = [
  FREQUENCY,
  { key: 'inductance', label: 'Inductance', kind: 'number', unit: 'H', optional: true },
  { key: 'capacitance', label: 'Capacitance', kind: 'number', unit: 'F', optional: true },
];

export const reactance: Calculator = {
  id: 'reactance',
  name: 'Reactance',
  category: 'ac',
  summary: 'The reactance of an inductor and a capacitor at a frequency.',
  formulas: ['X_L = \\omega L = 2\\pi f L', 'X_C = \\frac{1}{\\omega C} = \\frac{1}{2\\pi f C}'],
  inputs: REACTANCE_INPUTS,
  calculate: (values) => {
    const r = new Reader(values, REACTANCE_INPUTS);
    const f = r.number('frequency', 'Hz', { positive: true });
    const l = r.number('inductance', 'H', { positive: true, optional: true });
    const c = r.number('capacitance', 'F', { positive: true, optional: true });
    if (l === undefined && c === undefined && r.errors.length === 0) {
      r.fail(undefined, 'Enter an inductance, a capacitance, or both.');
    }
    const bad = r.failed();
    if (bad !== undefined || f === undefined) return bad ?? failure('Invalid input.');

    const w = TWO_PI * f;
    const xl = l === undefined ? undefined : w * l;
    const xc = c === undefined ? undefined : 1 / (w * c);
    const outputs: CalcOutput[] = [out('omega', 'Angular frequency', w, 'rad/s')];
    const steps: Step[] = [];
    const checks = [];
    if (xl !== undefined && l !== undefined) {
      outputs.push(out('xl', 'Inductive reactance X_L', xl, 'Ω'));
      steps.push(
        step(
          'xl',
          'solve',
          'Inductive reactance',
          `X_L = 2π f L = 2π × ${formatQuantity(f, 'Hz')} × ${formatQuantity(l, 'H')} = ${formatQuantity(xl, 'Ω')}.`,
        ),
      );
      const z = onePortImpedance([inductor('L1', PORT, GROUND_NODE, l)], f);
      checks.push(
        agree(
          'engine-xl',
          'The circuit engine finds the same inductive reactance',
          xl,
          z?.im ?? Number.NaN,
        ),
      );
    }
    if (xc !== undefined && c !== undefined) {
      outputs.push(out('xc', 'Capacitive reactance X_C', xc, 'Ω'));
      steps.push(
        step(
          'xc',
          'solve',
          'Capacitive reactance',
          `X_C = 1 / (2π f C) = 1 / (2π × ${formatQuantity(f, 'Hz')} × ${formatQuantity(c, 'F')}) = ${formatQuantity(xc, 'Ω')}.`,
        ),
      );
      const z = onePortImpedance([capacitor('C1', PORT, GROUND_NODE, c)], f);
      checks.push(
        agree(
          'engine-xc',
          'The circuit engine finds the same capacitive reactance',
          xc,
          -(z?.im ?? Number.NaN),
        ),
      );
    }
    if (xl !== undefined && xc !== undefined) {
      const net = xl - xc;
      outputs.push(out('net', 'Net series reactance X_L − X_C', net, 'Ω'));
      steps.push(
        step(
          'net',
          'result',
          'Net reactance',
          `In series the reactances combine as X = X_L − X_C = ${formatQuantity(net, 'Ω')}, so the combination is ${net > 0 ? 'inductive' : net < 0 ? 'capacitive' : 'purely resistive (resonance)'}.`,
        ),
      );
    }
    return success({ outputs, steps, checks });
  },
};

// ---------------------------------------------------------------------------------------------
// Impedance of R, L and C

const IMPEDANCE_INPUTS: readonly FieldSpec[] = [FREQUENCY, CONNECTION, ...RLC_PARTS];

function rlcBranches(
  connection: 'series' | 'parallel',
  r?: number,
  l?: number,
  c?: number,
): Element[] {
  const parts: ((a: string, b: string) => Element)[] = [];
  if (r !== undefined) parts.push((a, b) => resistor('R1', a, b, r));
  if (l !== undefined) parts.push((a, b) => inductor('L1', a, b, l));
  if (c !== undefined) parts.push((a, b) => capacitor('C1', a, b, c));
  if (connection === 'parallel') return parts.map((make) => make(PORT, GROUND_NODE));
  return parts.map((make, i) =>
    make(i === 0 ? PORT : `m${i}`, i === parts.length - 1 ? GROUND_NODE : `m${i + 1}`),
  );
}

export const impedance: Calculator = {
  id: 'impedance',
  name: 'Impedance of R, L and C',
  category: 'ac',
  summary:
    'The impedance and admittance of a resistor, inductor and capacitor in series or in parallel.',
  formulas: [
    'Z = R + j\\left(\\omega L - \\frac{1}{\\omega C}\\right)',
    'Y = \\frac{1}{R} + j\\left(\\omega C - \\frac{1}{\\omega L}\\right), \\quad Z = \\frac{1}{Y}',
  ],
  inputs: IMPEDANCE_INPUTS,
  calculate: (values) => {
    const rd = new Reader(values, IMPEDANCE_INPUTS);
    const f = rd.number('frequency', 'Hz', { positive: true });
    const connection = rd.choice('connection', ['series', 'parallel'] as const);
    const r = rd.number('resistance', 'Ω', { positive: true, optional: true });
    const l = rd.number('inductance', 'H', { positive: true, optional: true });
    const c = rd.number('capacitance', 'F', { positive: true, optional: true });
    if (r === undefined && l === undefined && c === undefined && rd.errors.length === 0) {
      rd.fail(undefined, 'Enter at least one of resistance, inductance and capacitance.');
    }
    const bad = rd.failed();
    if (bad !== undefined || f === undefined || connection === undefined)
      return bad ?? failure('Invalid input.');

    const w = TWO_PI * f;
    const series = connection === 'series';
    // Each part as an impedance and as an admittance.
    const zl: Complex = { re: 0, im: l === undefined ? 0 : w * l };
    const zc: Complex = { re: 0, im: c === undefined ? 0 : -1 / (w * c) };
    let z: Complex;
    if (series) {
      z = { re: r ?? 0, im: zl.im + zc.im };
    } else {
      const y: Complex = {
        re: r === undefined ? 0 : 1 / r,
        im: (c === undefined ? 0 : w * c) - (l === undefined ? 0 : 1 / (w * l)),
      };
      if (
        abs(y) <=
        1e-12 *
          Math.max(
            1 / (r ?? Infinity),
            c === undefined ? 0 : w * c,
            l === undefined ? 0 : 1 / (w * l),
          )
      ) {
        return failure(
          'The admittance is zero: the impedance is infinite. This is parallel resonance without any resistance in the circuit.',
        );
      }
      z = div({ re: 1, im: 0 }, y);
    }
    const y = div({ re: 1, im: 0 }, z);
    const magnitude = abs(z);
    const phase = degrees(z);
    const nature =
      Math.abs(z.im) <= 1e-9 * magnitude
        ? 'resistive'
        : z.im > 0
          ? 'inductive (current lags the voltage)'
          : 'capacitive (current leads the voltage)';

    const measured = onePortImpedance(rlcBranches(connection, r, l, c), f);
    return success({
      outputs: [
        out('re', 'Resistance part R', z.re, 'Ω'),
        out('im', 'Reactance part X', z.im, 'Ω'),
        out('magnitude', 'Magnitude |Z|', magnitude, 'Ω'),
        out('phase', 'Phase angle', phase, '°'),
        out('g', 'Conductance G', y.re, 'S'),
        out('b', 'Susceptance B', y.im, 'S'),
      ],
      notes: [
        { label: 'Z (rectangular)', text: `${formatRectangular(z)} Ω` },
        { label: 'Z (polar)', text: `${plainNumber(magnitude)} Ω ∠ ${plainNumber(phase)}°` },
        { label: 'Nature', text: nature },
      ],
      steps: [
        step(
          'impedance',
          'equation',
          series ? 'Impedances in series add' : 'Admittances in parallel add',
          series
            ? `Z = R + jωL + 1/(jωC) = ${formatRectangular(z)} Ω.`
            : `Y = 1/R + 1/(jωL) + jωC, and Z = 1/Y = ${formatRectangular(z)} Ω.`,
        ),
      ],
      checks: [
        checkRelative(
          'engine',
          'The circuit engine measures the same impedance',
          measured === undefined ? Number.NaN : complexError(z, measured),
          1e-9,
        ),
      ],
    });
  },
};

// ---------------------------------------------------------------------------------------------
// Resonance

const RESONANCE_INPUTS: readonly FieldSpec[] = [
  CONNECTION,
  { key: 'inductance', label: 'Inductance', kind: 'number', unit: 'H' },
  { key: 'capacitance', label: 'Capacitance', kind: 'number', unit: 'F' },
  {
    key: 'resistance',
    label: 'Resistance',
    kind: 'number',
    unit: 'Ω',
    optional: true,
    hint: 'In series with the inductor and capacitor, or across them in the parallel circuit. Needed for Q and bandwidth.',
  },
];

export const resonance: Calculator = {
  id: 'resonance',
  name: 'Resonance',
  category: 'ac',
  summary:
    'The resonant frequency, quality factor and bandwidth of a series or parallel RLC circuit.',
  formulas: [
    'f_0 = \\frac{1}{2\\pi\\sqrt{LC}}',
    'Q_{series} = \\frac{\\omega_0 L}{R}, \\quad Q_{parallel} = \\frac{R}{\\omega_0 L}',
    'BW = \\frac{f_0}{Q}',
  ],
  inputs: RESONANCE_INPUTS,
  calculate: (values) => {
    const rd = new Reader(values, RESONANCE_INPUTS);
    const connection = rd.choice('connection', ['series', 'parallel'] as const);
    const l = rd.number('inductance', 'H', { positive: true });
    const c = rd.number('capacitance', 'F', { positive: true });
    const r = rd.number('resistance', 'Ω', { positive: true, optional: true });
    const bad = rd.failed();
    if (bad !== undefined || connection === undefined || l === undefined || c === undefined)
      return bad ?? failure('Invalid input.');

    const w0 = 1 / Math.sqrt(l * c);
    const f0 = w0 / TWO_PI;
    const z0 = Math.sqrt(l / c);
    const series = connection === 'series';
    const outputs: CalcOutput[] = [
      out('f0', 'Resonant frequency', f0, 'Hz'),
      out('omega0', 'Angular resonant frequency', w0, 'rad/s'),
      out('z0', 'Characteristic impedance √(L/C)', z0, 'Ω'),
    ];
    const steps: Step[] = [
      step(
        'f0',
        'solve',
        'Resonant frequency',
        `At resonance X_L = X_C, so ω₀ = 1/√(LC) = ${formatQuantity(w0, 'rad/s')} and f₀ = ${formatQuantity(f0, 'Hz')}.`,
      ),
    ];
    const checks = [
      agree(
        'reactances',
        'The inductive and capacitive reactances are equal at f₀',
        w0 * l,
        1 / (w0 * c),
        1e-12,
      ),
    ];

    if (r !== undefined) {
      const q = series ? (w0 * l) / r : r / (w0 * l);
      const bandwidth = f0 / q;
      // Half-power frequencies, exact for both circuits: f = f0 (sqrt(1 + 1/(4Q²)) ± 1/(2Q)).
      const root = Math.sqrt(1 + 1 / (4 * q * q));
      const f1 = f0 * (root - 1 / (2 * q));
      const f2 = f0 * (root + 1 / (2 * q));
      outputs.push(
        out('q', 'Quality factor Q', q, ''),
        out('bandwidth', 'Bandwidth', bandwidth, 'Hz'),
        out('f1', 'Lower half-power frequency', f1, 'Hz'),
        out('f2', 'Upper half-power frequency', f2, 'Hz'),
        out('zres', series ? 'Impedance at resonance' : 'Impedance at resonance', r, 'Ω'),
      );
      steps.push(
        step(
          'q',
          'solve',
          'Quality factor and bandwidth',
          `Q = ${series ? 'ω₀L / R' : 'R / (ω₀L)'} = ${plainNumber(q)}, so BW = f₀ / Q = ${formatQuantity(bandwidth, 'Hz')}.`,
        ),
        step(
          'half',
          'result',
          'Half-power frequencies',
          `The gain is down 3 dB at ${formatQuantity(f1, 'Hz')} and ${formatQuantity(f2, 'Hz')}. Their geometric mean is f₀ and their difference is the bandwidth.`,
        ),
      );
      checks.push(
        agree(
          'bandwidth',
          'The half-power frequencies are a bandwidth BW apart',
          f2 - f1,
          bandwidth,
          1e-9,
        ),
        agree(
          'geometric',
          'The geometric mean of the half-power frequencies is f₀',
          Math.sqrt(f1 * f2),
          f0,
          1e-9,
        ),
      );

      // The circuit engine: at f0 the impedance is R, and at the half-power frequencies |Z| is √2 R (series)
      // or R / √2 (parallel).
      const branches = rlcBranches(connection, r, l, c);
      const atF0 = onePortImpedance(branches, f0);
      const at1 = onePortImpedance(branches, f1);
      const at2 = onePortImpedance(branches, f2);
      const expected = series ? r * Math.SQRT2 : r / Math.SQRT2;
      checks.push(
        checkRelative(
          'engine-f0',
          'The circuit engine finds a purely resistive impedance R at f₀',
          atF0 === undefined ? Number.NaN : complexError(atF0, { re: r, im: 0 }),
          1e-9,
        ),
        checkRelative(
          'engine-half',
          'The circuit engine finds |Z| = ' +
            (series ? '√2 R' : 'R/√2') +
            ' at both half-power frequencies',
          at1 === undefined || at2 === undefined
            ? Number.NaN
            : Math.max(relativeError(abs(at1), expected), relativeError(abs(at2), expected)),
          1e-9,
        ),
      );
    } else {
      steps.push(
        step(
          'noR',
          'note',
          'No resistance given',
          'Without a resistance the circuit is lossless, so Q and the bandwidth are not defined. Enter one to find them.',
        ),
      );
    }
    return success({ outputs, steps, checks });
  },
};

// ---------------------------------------------------------------------------------------------
// Series or parallel RLC driven by a source

const RLC_INPUTS: readonly FieldSpec[] = [
  { key: 'voltage', label: 'Source voltage (rms)', kind: 'number', unit: 'V', defaultValue: '10' },
  FREQUENCY,
  CONNECTION,
  ...RLC_PARTS,
];

export const rlc: Calculator = {
  id: 'rlc',
  name: 'RLC circuit response',
  category: 'ac',
  summary:
    'Current, voltages, power and power factor of a series or parallel RLC circuit driven by a sine wave.',
  formulas: ['S = V I^* = P + jQ', '\\mathrm{pf} = \\frac{P}{|S|}', 'I = \\frac{V}{Z}'],
  inputs: RLC_INPUTS,
  calculate: (values) => {
    const rd = new Reader(values, RLC_INPUTS);
    const vrms = rd.number('voltage', 'V', { positive: true });
    const f = rd.number('frequency', 'Hz', { positive: true });
    const connection = rd.choice('connection', ['series', 'parallel'] as const);
    const r = rd.number('resistance', 'Ω', { positive: true, optional: true });
    const l = rd.number('inductance', 'H', { positive: true, optional: true });
    const c = rd.number('capacitance', 'F', { positive: true, optional: true });
    if (r === undefined && l === undefined && c === undefined && rd.errors.length === 0) {
      rd.fail(undefined, 'Enter at least one of resistance, inductance and capacitance.');
    }
    const bad = rd.failed();
    if (bad !== undefined || vrms === undefined || f === undefined || connection === undefined)
      return bad ?? failure('Invalid input.');

    const series = connection === 'series';
    const w = TWO_PI * f;
    const peak = vrms * Math.SQRT2;
    const parts = rlcBranches(connection, r, l, c);
    // Re-anchor the chain on the source: the source drives node `p`, and the chain ends at ground.
    const circuit = circuitOf([voltageSource('V1', PORT, GROUND_NODE, peak, f), ...parts]);
    const solved = solveAC(circuit, { frequencyHz: f });
    if (solved.status !== 'ok') {
      return failure(
        `The circuit has no solution at this frequency: ${solved.diagnostics.map((d) => d.message).join(' ')} This happens at the resonance of an undamped parallel circuit, where the current is infinite.`,
      );
    }

    // The same circuit worked by hand with complex arithmetic.
    const jwl: Complex = { re: 0, im: l === undefined ? 0 : w * l };
    const zc: Complex = { re: 0, im: c === undefined ? 0 : -1 / (w * c) };
    const v: Complex = { re: peak, im: 0 };
    let iHand: Complex;
    if (series) {
      iHand = div(v, { re: r ?? 0, im: jwl.im + zc.im });
    } else {
      let y: Complex = { re: 0, im: 0 };
      if (r !== undefined) y = add(y, { re: 1 / r, im: 0 });
      if (l !== undefined) y = add(y, div({ re: 1, im: 0 }, jwl));
      if (c !== undefined) y = add(y, div({ re: 1, im: 0 }, zc));
      iHand = mul(v, y);
    }

    // The source delivers current out of its positive terminal, the opposite of the current into it.
    const source = solved.elements['V1']!;
    // At the resonance of an undamped parallel circuit the branch currents cancel and the source delivers
    // nothing. What is left is rounding noise, which must not be reported as a current or turned into an impedance.
    let largestBranch = 0;
    for (const element of Object.values(solved.elements)) {
      for (const current of Object.values(element.terminalCurrents)) {
        largestBranch = Math.max(largestBranch, abs(current));
      }
    }
    const noise = 1e-9 * largestBranch;
    const open = abs(source.current) <= noise;
    const iTotal: Complex = open ? { re: 0, im: 0 } : scale(source.current, -1);
    const sDelivered: Complex = open ? { re: 0, im: 0 } : scale(source.power.complex, -1);
    const apparent = abs(sDelivered);
    const pf = apparent === 0 ? 0 : sDelivered.re / apparent;
    const rms = (z: Complex): number => abs(z) / Math.SQRT2;

    const outputs: CalcOutput[] = [out('current', 'Total current (rms)', rms(iTotal), 'A')];
    if (!open) {
      const zTotal = div(v, iTotal);
      outputs.push(
        out('currentPhase', 'Current phase relative to the voltage', degrees(iTotal), '°'),
        out('impedance', 'Impedance magnitude |Z|', abs(zTotal), 'Ω'),
        out('impedancePhase', 'Impedance phase angle', degrees(zTotal), '°'),
      );
    }
    outputs.push(
      out('p', 'Real power P', sDelivered.re, 'W'),
      out('q', 'Reactive power Q', sDelivered.im, 'var'),
      out('s', 'Apparent power S', apparent, 'VA'),
    );
    if (!open) outputs.push(out('pf', 'Power factor', pf, ''));
    for (const [id, label] of [
      ['R1', 'resistor'],
      ['L1', 'inductor'],
      ['C1', 'capacitor'],
    ] as const) {
      const element = solved.elements[id];
      if (element === undefined) continue;
      outputs.push(
        series
          ? out(`v${id}`, `Voltage across the ${label} (rms)`, rms(element.voltage), 'V')
          : out(`i${id}`, `Current in the ${label} (rms)`, rms(element.current), 'A'),
      );
    }
    const lead = open
      ? 'open'
      : Math.abs(sDelivered.im) <= 1e-9 * apparent
        ? 'unity'
        : sDelivered.im > 0
          ? 'lagging'
          : 'leading';
    return success({
      outputs,
      notes: [
        open
          ? {
              label: 'Resonance',
              text: 'The branch currents cancel, so the source delivers no current and the impedance seen by the source is infinite.',
            }
          : {
              label: 'Power factor is',
              text:
                lead === 'unity'
                  ? 'unity (resistive)'
                  : `${lead} (${lead === 'lagging' ? 'inductive' : 'capacitive'})`,
            },
      ],
      steps: [
        step(
          'solve',
          'solve',
          'Solve the circuit',
          open
            ? `The ${connection} circuit at ${formatQuantity(f, 'Hz')} is at resonance: the source delivers no current.`
            : `The ${connection} circuit at ${formatQuantity(f, 'Hz')} with ${formatQuantity(vrms, 'V')} rms: I = ${formatQuantity(rms(iTotal), 'A')} rms, ${lead === 'unity' ? 'in phase with' : `${Math.abs(degrees(iTotal)).toFixed(2)}° ${lead === 'lagging' ? 'behind' : 'ahead of'}`} the voltage.`,
        ),
        step(
          'power',
          'result',
          'Power',
          open
            ? 'The source delivers no current, so no power.'
            : `S = V I* = ${formatQuantity(sDelivered.re, 'W')} + j${formatQuantity(sDelivered.im, 'var')}, so the power factor is ${plainNumber(pf)} ${lead}.`,
        ),
      ],
      checks: [
        ...solved.verification.checks,
        checkRelative(
          'hand',
          'Working the circuit by hand with complex numbers gives the same current',
          abs(sub(iHand, iTotal)) / Math.max(abs(iHand), abs(iTotal), noise, 1e-300),
          1e-9,
        ),
        agree(
          'power',
          'The power delivered equals the power absorbed by the resistor',
          sDelivered.re,
          solved.elements['R1'] === undefined ? 0 : solved.elements['R1'].power.active,
          1e-9,
        ),
      ],
    });
  },
};

// ---------------------------------------------------------------------------------------------
// Frequency, angular frequency, period and wavelength

const FREQ_UNITS = { frequency: 'Hz', angular: 'rad/s', period: 's', wavelength: 'm' } as const;
const FREQUENCY_INPUTS: readonly FieldSpec[] = [
  {
    key: 'from',
    label: 'Known quantity',
    kind: 'choice',
    defaultValue: 'frequency',
    choices: [
      { value: 'frequency', label: 'Frequency (Hz)' },
      { value: 'angular', label: 'Angular frequency (rad/s)' },
      { value: 'period', label: 'Period (s)' },
      { value: 'wavelength', label: 'Wavelength (m)' },
    ],
  },
  { key: 'value', label: 'Value', kind: 'number', placeholder: '50' },
  {
    key: 'velocityFactor',
    label: 'Wave speed as a fraction of the speed of light',
    kind: 'number',
    defaultValue: '1',
    hint: '1 in vacuum, about 0.66 in coaxial cable, 0.67 for a signal on a circuit board.',
  },
];

const SPEED_OF_LIGHT = 299_792_458;

export const frequencyConversion: Calculator = {
  id: 'frequency-conversion',
  name: 'Frequency, period and wavelength',
  category: 'conversion',
  summary: 'Convert between frequency, angular frequency, period and wavelength.',
  formulas: ['\\omega = 2\\pi f', 'T = \\frac{1}{f}', '\\lambda = \\frac{v}{f}'],
  inputs: FREQUENCY_INPUTS,
  calculate: (values) => {
    const rd = new Reader(values, FREQUENCY_INPUTS);
    const from = rd.choice('from', ['frequency', 'angular', 'period', 'wavelength'] as const);
    const factor = rd.number('velocityFactor', '', { positive: true, max: 1 });
    const bad0 = rd.failed();
    if (bad0 !== undefined || from === undefined || factor === undefined)
      return bad0 ?? failure('Invalid input.');
    const known = rd.number('value', FREQ_UNITS[from], { positive: true });
    const bad = rd.failed();
    if (bad !== undefined || known === undefined) return bad ?? failure('Invalid input.');

    const speed = SPEED_OF_LIGHT * factor;
    const f =
      from === 'frequency'
        ? known
        : from === 'angular'
          ? known / TWO_PI
          : from === 'period'
            ? 1 / known
            : speed / known;
    const w = TWO_PI * f;
    const period = 1 / f;
    const wavelength = speed / f;
    const back = {
      frequency: f,
      angular: w,
      period,
      wavelength,
    }[from];
    return success({
      outputs: [
        out('frequency', 'Frequency', f, 'Hz'),
        out('angular', 'Angular frequency', w, 'rad/s'),
        out('period', 'Period', period, 's'),
        out('wavelength', 'Wavelength', wavelength, 'm'),
        out('speed', 'Wave speed', speed, 'm/s'),
      ],
      steps: [
        step(
          'convert',
          'solve',
          'Convert',
          `f = ${formatQuantity(f, 'Hz')}, ω = 2πf = ${formatQuantity(w, 'rad/s')}, T = 1/f = ${formatQuantity(period, 's')}, λ = v/f = ${formatQuantity(wavelength, 'm')} (with v = ${formatQuantity(speed, 'm/s')}).`,
        ),
      ],
      checks: [
        agree('given', 'The quantity you entered is recovered', back, known, 1e-12),
        agree('period', 'f × T = 1', f * period, 1, 1e-12),
        agree('wavelength', 'λ × f = wave speed', wavelength * f, speed, 1e-12),
        agree('angular', 'ω × T = 2π', w * period, TWO_PI, 1e-12),
      ],
    });
  },
};

// ---------------------------------------------------------------------------------------------
// Complex numbers

const COMPLEX_INPUTS: readonly FieldSpec[] = [
  {
    key: 'operation',
    label: 'Operation',
    kind: 'choice',
    defaultValue: 'multiply',
    choices: [
      { value: 'add', label: 'a + b' },
      { value: 'subtract', label: 'a − b' },
      { value: 'multiply', label: 'a × b' },
      { value: 'divide', label: 'a ÷ b' },
      { value: 'conjugate', label: 'Conjugate of a' },
      { value: 'reciprocal', label: 'Reciprocal of a' },
      { value: 'sqrt', label: 'Square root of a' },
    ],
  },
  { key: 'a', label: 'Number a', kind: 'text', placeholder: '3+4j or 5∠53.13°' },
  {
    key: 'b',
    label: 'Number b',
    kind: 'text',
    placeholder: '1-2j or 2∠-30°',
    showWhen: { key: 'operation', in: ['add', 'subtract', 'multiply', 'divide'] },
  },
];

export const complexNumbers: Calculator = {
  id: 'complex-numbers',
  name: 'Complex numbers',
  category: 'ac',
  summary: 'Add, subtract, multiply and divide complex numbers in rectangular or polar form.',
  formulas: [
    'z = x + jy = r\\angle\\theta',
    'r = \\sqrt{x^2 + y^2}, \\quad \\theta = \\operatorname{atan2}(y, x)',
    'z_1 z_2 = r_1 r_2 \\angle(\\theta_1 + \\theta_2)',
  ],
  inputs: COMPLEX_INPUTS,
  calculate: (values) => {
    const rd = new Reader(values, COMPLEX_INPUTS);
    const operation = rd.choice('operation', [
      'add',
      'subtract',
      'multiply',
      'divide',
      'conjugate',
      'reciprocal',
      'sqrt',
    ] as const);
    if (operation === undefined) return rd.failed() ?? failure('Invalid input.');
    const readComplex = (key: string, label: string): Complex | undefined => {
      const text = rd.raw(key);
      if (text === '') {
        rd.fail(key, `Enter ${label}.`);
        return undefined;
      }
      const parsed = parseComplex(text);
      if (!parsed.ok) {
        rd.fail(key, `${label.charAt(0).toUpperCase()}${label.slice(1)} ${parsed.error}.`);
        return undefined;
      }
      return parsed.value;
    };
    const a = readComplex('a', 'number a');
    const binary =
      operation === 'add' ||
      operation === 'subtract' ||
      operation === 'multiply' ||
      operation === 'divide';
    const b = binary ? readComplex('b', 'number b') : undefined;
    const bad = rd.failed();
    if (bad !== undefined || a === undefined) return bad ?? failure('Invalid input.');
    if (binary && b === undefined) return failure('Enter number b.', 'b');

    let result: Complex;
    let verifyError: number;
    let verifyLabel: string;
    switch (operation) {
      case 'add':
        result = add(a, b!);
        verifyError = complexError(sub(result, b!), a);
        verifyLabel = 'Subtracting b from the result gives back a';
        break;
      case 'subtract':
        result = sub(a, b!);
        verifyError = complexError(add(result, b!), a);
        verifyLabel = 'Adding b to the result gives back a';
        break;
      case 'multiply':
        result = mul(a, b!);
        verifyError = abs(b!) === 0 ? 0 : complexError(div(result, b!), a);
        verifyLabel = 'Dividing the result by b gives back a';
        break;
      case 'divide':
        if (abs(b!) === 0) return failure('Cannot divide by zero.', 'b');
        result = div(a, b!);
        verifyError = complexError(mul(result, b!), a);
        verifyLabel = 'Multiplying the result by b gives back a';
        break;
      case 'conjugate':
        result = conj(a);
        verifyError = complexError(conj(result), a);
        verifyLabel = 'The conjugate of the result is a';
        break;
      case 'reciprocal':
        if (abs(a) === 0) return failure('Zero has no reciprocal.', 'a');
        result = div({ re: 1, im: 0 }, a);
        verifyError = complexError(mul(result, a), { re: 1, im: 0 });
        verifyLabel = 'The result times a is 1';
        break;
      case 'sqrt': {
        const magnitude = Math.sqrt(abs(a));
        result = fromPolar(magnitude, Math.atan2(a.im, a.re) / 2);
        verifyError = complexError(mul(result, result), a);
        verifyLabel = 'The result squared is a';
        break;
      }
    }
    return success({
      outputs: [
        out('re', 'Real part', result.re, ''),
        out('im', 'Imaginary part', result.im, ''),
        out('magnitude', 'Magnitude', abs(result), ''),
        out('angle', 'Angle', degrees(result), '°'),
      ],
      notes: [
        { label: 'a', text: `${formatRectangular(a)}  =  ${formatPolar(a)}` },
        ...(b === undefined
          ? []
          : [{ label: 'b', text: `${formatRectangular(b)}  =  ${formatPolar(b)}` }]),
        { label: 'Result (rectangular)', text: formatRectangular(result) },
        { label: 'Result (polar)', text: formatPolar(result) },
      ],
      steps: [
        step(
          'result',
          'result',
          'Result',
          `${formatRectangular(result)} = ${formatPolar(result)}.`,
        ),
      ],
      checks: [checkRelative('inverse', verifyLabel, verifyError, 1e-9)],
    });
  },
};

// ---------------------------------------------------------------------------------------------
// Phasors

const PHASOR_INPUTS: readonly FieldSpec[] = [
  {
    key: 'waves',
    label: 'Sinusoids to add',
    kind: 'text',
    multiline: true,
    placeholder: '10∠30°; 5∠-60°',
    hint: 'One per line or separated by semicolons, as amplitude∠phase in degrees. A single entry converts it.',
  },
  {
    key: 'function',
    label: 'Written as',
    kind: 'choice',
    defaultValue: 'cos',
    choices: [
      { value: 'cos', label: 'A cos(ωt + φ)' },
      { value: 'sin', label: 'A sin(ωt + φ)' },
    ],
  },
  {
    key: 'kind',
    label: 'Amplitudes are',
    kind: 'choice',
    defaultValue: 'peak',
    choices: [
      { value: 'peak', label: 'Peak values' },
      { value: 'rms', label: 'RMS values' },
    ],
  },
  {
    key: 'frequency',
    label: 'Frequency',
    kind: 'number',
    unit: 'Hz',
    optional: true,
    hint: 'Optional. Gives ω and the period.',
  },
];

export const phasors: Calculator = {
  id: 'phasors',
  name: 'Phasors and sinusoids',
  category: 'ac',
  summary:
    'Convert sinusoids to phasors and add them: the amplitude and phase of a sum of sine waves of the same frequency.',
  formulas: [
    'A\\cos(\\omega t + \\varphi) \\leftrightarrow A\\angle\\varphi',
    'A\\sin(\\omega t + \\varphi) = A\\cos(\\omega t + \\varphi - 90^\\circ)',
    'V_{rms} = \\frac{V_m}{\\sqrt{2}}',
  ],
  inputs: PHASOR_INPUTS,
  calculate: (values) => {
    const rd = new Reader(values, PHASOR_INPUTS);
    const fn = rd.choice('function', ['cos', 'sin'] as const);
    const kind = rd.choice('kind', ['peak', 'rms'] as const);
    const f = rd.number('frequency', 'Hz', { positive: true, optional: true });
    const lines = rd
      .raw('waves')
      .split(/[\n;]+/)
      .map((t) => t.trim())
      .filter((t) => t !== '');
    if (lines.length === 0) rd.fail('waves', 'Enter at least one sinusoid.');
    if (lines.length > 50) rd.fail('waves', 'Enter at most 50 sinusoids.');
    const parsed: Complex[] = [];
    for (const [index, line] of lines.entries()) {
      const z = parseComplex(line);
      if (!z.ok) rd.fail('waves', `Sinusoid ${index + 1} ${z.error}.`);
      else parsed.push(z.value);
    }
    const bad = rd.failed();
    if (bad !== undefined || fn === undefined || kind === undefined)
      return bad ?? failure('Invalid input.');

    // Work with peak amplitudes and the cosine reference.
    const toPeak = kind === 'rms' ? Math.SQRT2 : 1;
    const j: Complex = { re: 0, im: 1 };
    const minusJ: Complex = { re: 0, im: -1 };
    const cosPhasors = parsed.map((z) => {
      const peak = scale(z, toPeak);
      return fn === 'sin' ? mul(peak, minusJ) : peak;
    });
    const sumCos = cosPhasors.reduce((a, b) => add(a, b), { re: 0, im: 0 });
    const shown = fn === 'sin' ? mul(sumCos, j) : sumCos;
    const peakAmplitude = abs(shown);
    const phase = degrees(shown);
    const inUnits = (peak: number): number => (kind === 'rms' ? peak / Math.SQRT2 : peak);

    // Independent check in the time domain: add the waveforms at eight instants over one period.
    const wave = (z: Complex, angle: number): number => {
      const peak = abs(z) * toPeak;
      const p = Math.atan2(z.im, z.re);
      return fn === 'cos' ? peak * Math.cos(angle + p) : peak * Math.sin(angle + p);
    };
    const total = parsed.reduce((a, z) => a + abs(z) * toPeak, 0);
    let worst = 0;
    for (let k = 0; k < 8; k += 1) {
      const angle = 0.3 + (k * TWO_PI) / 8;
      const direct = parsed.reduce((a, z) => a + wave(z, angle), 0);
      const fromPhasor =
        fn === 'cos'
          ? peakAmplitude * Math.cos(angle + (phase * Math.PI) / 180)
          : peakAmplitude * Math.sin(angle + (phase * Math.PI) / 180);
      worst = Math.max(worst, Math.abs(direct - fromPhasor));
    }
    const timeError = total === 0 ? 0 : worst / total;

    const w = f === undefined ? undefined : TWO_PI * f;
    const symbol = kind === 'rms' ? 'rms' : 'peak';
    const outputs: CalcOutput[] = [
      out('peak', 'Peak amplitude', peakAmplitude, ''),
      out('rms', 'RMS value', peakAmplitude / Math.SQRT2, ''),
      out('phase', 'Phase', phase, '°'),
      out('re', 'Phasor, real part (cosine reference, peak)', sumCos.re, ''),
      out('im', 'Phasor, imaginary part (cosine reference, peak)', sumCos.im, ''),
    ];
    if (f !== undefined && w !== undefined) {
      outputs.push(
        out('omega', 'Angular frequency', w, 'rad/s'),
        out('period', 'Period', 1 / f, 's'),
      );
    }
    return success({
      outputs,
      notes: [
        {
          label: 'Sum as a sinusoid',
          text: `${plainNumber(inUnits(peakAmplitude))} ${fn}(${w === undefined ? 'ωt' : `${plainNumber(w)} t`} ${phase < 0 ? '−' : '+'} ${plainNumber(Math.abs(phase))}°)  (${symbol} amplitude)`,
        },
        {
          label: 'Phasor (peak, cosine reference)',
          text: `${formatPolar(sumCos)}  =  ${formatRectangular(sumCos)}`,
        },
      ],
      steps: [
        step(
          'convert',
          'equation',
          'Phasors',
          `Each sinusoid becomes a phasor${fn === 'sin' ? ' (a sine lags a cosine by 90°, so it is first turned into a cosine)' : ''}${kind === 'rms' ? ', and rms values are scaled by √2 to peak values' : ''}.`,
        ),
        step(
          'add',
          'result',
          'Add the phasors',
          `The sum is ${formatPolar(sumCos)} (peak), which is ${plainNumber(peakAmplitude)} peak and ${plainNumber(peakAmplitude / Math.SQRT2)} rms at ${plainNumber(phase)}°.`,
        ),
      ],
      checks: [
        checkRelative(
          'time-domain',
          'Adding the waveforms point by point at eight instants gives the same wave',
          timeError,
          1e-9,
        ),
      ],
    });
  },
};

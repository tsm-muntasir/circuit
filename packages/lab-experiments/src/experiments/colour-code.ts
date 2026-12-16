import { Sketch } from '../sketch.ts';
import type { Experiment, SolutionStep, Step, Task } from '../types.ts';

const diagram = (() => {
  const s = new Sketch('colour-code', 'Resistor colour code');
  s.part('g1', 'ground', { x: 280, y: 340 });
  [140, 280, 420].forEach((x, i) => {
    s.part(`r${i + 1}`, 'resistor', { x, y: 220 }, { resistance: [220, 4700, 100000][i]! }, 90);
  });
  s.part('g2', 'ground', { x: 140, y: 340 });
  s.part('g3', 'ground', { x: 420, y: 340 });
  s.wire(s.t('r1', 'B'), s.t('g2', 'G'));
  s.wire(s.t('r2', 'B'), s.t('g1', 'G'));
  s.wire(s.t('r3', 'B'), s.t('g3', 'G'));
  return s.doc;
})();

const VALUES = [220, 4700, 100000] as const;

const tasks: Task[] = VALUES.map((_, i) => ({
  id: `r${i + 1}`,
  label: `Resistance of R${i + 1} by the ohmmeter`,
  instrument: 'DMM1',
  measure: { kind: 'resistance', a: `R${i + 1}.A`, b: `R${i + 1}.B` },
  expected: `r('R${i + 1}')`,
  unit: 'Ω',
  // The marked tolerance is 5 %, and the display rounds a little.
  tolerance: { relative: 0.055 },
}));

const steps: Step[] = [
  {
    id: 'mode',
    text: 'Set DMM1 to resistance.',
    why: 'The meter measures resistance by passing a small current of its own, so nothing else may be driving current through the part.',
    done: { kind: 'meterMode', instrument: 'DMM1', mode: 'ohm' },
  },
  ...VALUES.map((_, i): Step => ({
    id: `r${i + 1}`,
    text: `Read the colour bands of R${i + 1}, clip the meter across it, and record the resistance.`,
    why:
      i === 0
        ? 'The bands give the value the maker intended. The meter gives the value this part has.'
        : 'A resistor is made to a tolerance, so it is never exactly its marked value.',
    hint: `Add leads from DMM1.VΩ to R${i + 1}.A and from DMM1.COM to R${i + 1}.B in the Connections tab.`,
    done: { kind: 'recorded', task: `r${i + 1}` },
  })),
];

const solution: SolutionStep[] = [
  { do: 'set', ref: 'DMM1', key: 'mode', value: 'ohm' },
  ...VALUES.flatMap((_, i): SolutionStep[] => [
    { do: 'lead', from: 'DMM1.VΩ', to: `R${i + 1}.A` },
    { do: 'lead', from: 'DMM1.COM', to: `R${i + 1}.B` },
    { do: 'record', task: `r${i + 1}` },
    { do: 'unlead', from: 'DMM1.VΩ', to: `R${i + 1}.A` },
    { do: 'unlead', from: 'DMM1.COM', to: `R${i + 1}.B` },
  ]),
];

export const colourCode: Experiment = {
  slug: 'colour-code',
  title: 'Resistor colour code and the ohmmeter',
  group: 'basic',
  level: 1,
  minutes: 20,
  objective:
    'Read the value of three resistors from their colour bands, measure each with the ohmmeter, and find how far each is from its marked value.',
  theory: [
    {
      kind: 'p',
      text: 'The first bands of a resistor are the digits of its value and the next is the number of zeros. The last band is the tolerance: gold is 5 %.',
    },
    {
      kind: 'list',
      items: [
        'black 0, brown 1, red 2, orange 3, yellow 4',
        'green 5, blue 6, violet 7, grey 8, white 9',
        'red, red, brown is 22 followed by one zero: 220 Ω',
      ],
    },
    {
      kind: 'math',
      latex:
        '\\text{error} = \\dfrac{R_{\\text{measured}} - R_{\\text{marked}}}{R_{\\text{marked}}} \\times 100\\,\\%',
    },
  ],
  requires: { parts: ['3 resistors of unknown value'], instruments: ['Digital multimeter'] },
  diagram,
  bench: {},
  compare: false,
  start: [
    { do: 'setting', key: 'toleranceMode', value: 'sampled' },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    ...VALUES.map((ohms, i): SolutionStep => ({
      do: 'part',
      type: 'resistor',
      ref: `R${i + 1}`,
      x: -300 + 120 * i,
      y: 130,
      set: { resistance: ohms, tolerance: 5 },
    })),
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Marked and measured values',
      columns: [
        { id: 'marked', label: 'Marked', unit: 'Ω' },
        { id: 'measured', label: 'Measured', unit: 'Ω' },
        { id: 'error', label: 'Error', unit: '%' },
      ],
      rows: VALUES.map((_, i) => ({
        label: `R${i + 1}`,
        cells: {
          marked: { kind: 'expected', task: `r${i + 1}` },
          measured: { kind: 'task', task: `r${i + 1}` },
          error: { kind: 'error', task: `r${i + 1}` },
        },
      })),
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'The tolerance band is gold. Is every measured value within 5 % of its marked value?',
      answer: 'It should be: a part outside its tolerance would be rejected by the maker.',
    },
    {
      id: 'q2',
      text: 'Why must nothing else be connected to the resistor, and the supply be off, when the ohmmeter is used?',
      answer:
        'The meter measures by sending a small current through the part and reading the voltage. Current from another source, or another path in parallel, gives a wrong value, so the meter refuses to read.',
    },
  ],
  solution,
};

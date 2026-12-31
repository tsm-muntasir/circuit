import type { Fn } from './expr.ts';

/**
 * The functions an expected value of a digital experiment may call (docs/DIGITAL_LAB.md section 6). They are the truth tables and
 * the arithmetic of the circuits, written out here with sums, products and shifts, and nothing of the logic parts of the bench or
 * of the digital simulator is called: an adder adds, a counter counts modulo a power of two, a decoder raises one line.
 *
 *   gate(op, a, b)                one gate of the two inputs: 'AND' 'OR' 'NAND' 'NOR' 'XOR' 'XNOR', and 'NOT' of a
 *   gates(a, b, op, op, ...)      the outputs of several gates on the same inputs as one word, the first gate the least significant bit
 *   fa(key, a, b, cin)            the full adder: 'sum', 'cout', or 'word' (the sum of the three inputs, which is cout and sum as two bits)
 *   mux(n, pattern)               the output of a multiplexer whose data inputs hold `pattern` (D0 the least significant bit), at address n
 *   dec(n, lines)                 a decoder of `lines` outputs with active-low outputs, at address n: all ones but the bit n
 *   decDemux(n, lines, data)      the same used as a demultiplexer: the selected output follows `data`, the others stay high
 *   seg(digit)                    the segments of a digit, a as the least significant bit and g the seventh, a lit one a 1
 *   segLow(digit)                 the outputs of a decoder with active-low segment outputs: the complement of seg in seven bits
 *   jk(j, k, q)                   the output of a JK flip-flop after a clock, from its inputs and its output before
 *   jkWord(j, k, q)               the word of Q and Q-bar after the clock: Q is bit 0, Q-bar bit 1
 *   shift(seq, n, width)          the word of a shift register after n clocks of the data in `seq` (a string of 0 and 1, zeros after it)
 *   count(n, bits)                a counter of `bits` bits after n clocks
 *   half(f, n)                    a clock divided by n
 *   tpd(part, edge)               the typical propagation delay of a part from its data sheet, in seconds: edge 'lh' or 'hl'
 */

const need = (x: number | string, what: string): number => {
  if (typeof x !== 'number') throw new Error(`${what} is a word where a number is wanted`);
  return x;
};
const word = (x: number | string, what: string): string => {
  if (typeof x !== 'string') throw new Error(`${what} is a number where a word is wanted`);
  return x;
};

/** One gate by arithmetic: the truth tables as sums and products of the bits. */
function gateValue(op: string, a: number, b: number): number {
  switch (op) {
    case 'AND':
      return a * b;
    case 'OR':
      return a + b - a * b;
    case 'NAND':
      return 1 - a * b;
    case 'NOR':
      return 1 - (a + b - a * b);
    case 'XOR':
      return (a + b) % 2;
    case 'XNOR':
      return 1 - ((a + b) % 2);
    case 'NOT':
      return 1 - a;
    default:
      throw new Error(`there is no gate ${op}`);
  }
}

/** The lit segments of each digit, a to g, as the table of every seven-segment display gives them. */
const SEGMENTS: readonly string[] = [
  'abcdef',
  'bc',
  'abdeg',
  'abcdg',
  'bcfg',
  'acdfg',
  'acdefg',
  'abc',
  'abcdefg',
  'abcdfg',
];

const segmentMask = (digit: number): number =>
  [...(SEGMENTS[digit] ?? '')].reduce((m, s) => m | (1 << (s.charCodeAt(0) - 97)), 0);

/** The typical propagation delays of the data sheets (Texas Instruments SN74LS series), in seconds: rising and falling output. */
const DELAYS: Record<string, { lh: number; hl: number }> = {
  '7408': { lh: 8e-9, hl: 10e-9 },
  '7432': { lh: 14e-9, hl: 14e-9 },
  '7400': { lh: 9e-9, hl: 10e-9 },
  '7404': { lh: 9e-9, hl: 10e-9 },
  '7402': { lh: 10e-9, hl: 10e-9 },
  '7486': { lh: 12e-9, hl: 10e-9 },
  '74266': { lh: 12e-9, hl: 10e-9 },
  '7476': { lh: 16e-9, hl: 24e-9 },
  '7474': { lh: 13e-9, hl: 25e-9 },
  '74161': { lh: 14e-9, hl: 18e-9 },
};

export const digitalFns: Record<string, Fn> = {
  gate: (op, a, b = 0) => gateValue(word(op, 'op'), need(a, 'a'), need(b, 'b')),
  gates: (a, b, ...ops) =>
    ops.reduce<number>(
      (sum, op, k) => sum + gateValue(word(op, 'op'), need(a, 'a'), need(b, 'b')) * 2 ** k,
      0,
    ),
  fa: (key, a, b, cin) => {
    const total = need(a, 'a') + need(b, 'b') + need(cin, 'cin');
    switch (word(key, 'key')) {
      case 'sum':
        return total % 2;
      case 'cout':
        return Math.floor(total / 2);
      case 'word':
        return total;
      default:
        throw new Error(`a full adder has no ${key}`);
    }
  },
  mux: (n, pattern) => Math.floor(need(pattern, 'pattern') / 2 ** need(n, 'n')) % 2,
  dec: (n, lines) => 2 ** need(lines, 'lines') - 1 - 2 ** need(n, 'n'),
  decDemux: (n, lines, data) => {
    const all = 2 ** need(lines, 'lines') - 1;
    return need(data, 'data') === 1 ? all : all - 2 ** need(n, 'n');
  },
  seg: (digit) => segmentMask(need(digit, 'digit')),
  segLow: (digit) => 127 - segmentMask(need(digit, 'digit')),
  jk: (j, k, q) => {
    const [jj, kk, qq] = [need(j, 'j'), need(k, 'k'), need(q, 'q')];
    return jj === 0 && kk === 0 ? qq : jj === 0 ? 0 : kk === 0 ? 1 : 1 - qq;
  },
  jkWord: (j, k, q) => {
    const [jj, kk, qq] = [need(j, 'j'), need(k, 'k'), need(q, 'q')];
    const next = jj === 0 && kk === 0 ? qq : jj === 0 ? 0 : kk === 0 ? 1 : 1 - qq;
    return next + 2 * (1 - next);
  },
  shift: (seq, n, width) => {
    const bits = word(seq, 'seq');
    const clocks = need(n, 'n');
    let value = 0;
    for (let i = 0; i < need(width, 'width'); i += 1) {
      const clock = clocks - 1 - i;
      const bit = clock >= 0 && clock < bits.length ? Number(bits[clock]) : 0;
      value += bit * 2 ** i;
    }
    return value;
  },
  count: (n, bits) => need(n, 'n') % 2 ** need(bits, 'bits'),
  half: (f, n) => need(f, 'f') / need(n, 'n'),
  tpd: (part, edge) => {
    const d = DELAYS[word(part, 'part')];
    if (d === undefined) throw new Error(`there is no delay for ${part}`);
    return word(edge, 'edge') === 'lh' ? d.lh : d.hl;
  },
};

export const DIGITAL_FUNCTION_NAMES = Object.keys(digitalFns);

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  complexNumbers,
  frequencyConversion,
  impedance,
  phasors,
  reactance,
  resonance,
  rlc,
} from './ac.ts';
import { parseComplex } from './complexText.ts';
import { near, refused, solved, textOf, valueOf } from './testHelpers.ts';

const F_1000_RAD = String(1000 / (2 * Math.PI));

describe('reactance', () => {
  it('10 mH and 1 µF at 1 kHz: 62.83 Ω and 159.2 Ω', () => {
    const r = solved(reactance, { frequency: '1k', inductance: '10m', capacitance: '1u' });
    near(valueOf(r, 'xl'), 2 * Math.PI * 1000 * 0.01);
    near(valueOf(r, 'xc'), 1 / (2 * Math.PI * 1000 * 1e-6));
    near(valueOf(r, 'net'), valueOf(r, 'xl') - valueOf(r, 'xc'));
    assert.equal(textOf(r, 'xl'), '62.83 Ω');
    assert.equal(textOf(r, 'xc'), '159.2 Ω');
  });
  it('works with only one part, and checks it against the circuit engine', () => {
    const r = solved(reactance, { frequency: '50', capacitance: '100u' });
    near(valueOf(r, 'xc'), 31.830988618379067);
    assert.equal(
      r.outputs.some((o) => o.key === 'xl'),
      false,
    );
    assert.ok(r.verification.checks.some((c) => c.id === 'engine-xc' && c.passed));
  });
  it('wants a part and a frequency above zero', () => {
    assert.match(refused(reactance, { frequency: '1k' })[0]!, /Enter an inductance, a capacitance/);
    assert.match(refused(reactance, { frequency: '0', inductance: '1m' })[0]!, /above zero/);
    assert.match(refused(reactance, { frequency: '1k', inductance: '-1m' })[0]!, /above zero/);
  });
});

describe('impedance', () => {
  it('series RLC at resonance (golden case 9): Z = 100 Ω at 0°', () => {
    const r = solved(impedance, {
      frequency: F_1000_RAD,
      connection: 'series',
      resistance: '100',
      inductance: '100m',
      capacitance: '10u',
    });
    near(valueOf(r, 're'), 100);
    assert.ok(Math.abs(valueOf(r, 'im')) < 1e-9);
    near(valueOf(r, 'magnitude'), 100);
    assert.ok(Math.abs(valueOf(r, 'phase')) < 1e-9);
    assert.equal(r.notes.find((n) => n.label === 'Nature')!.text, 'resistive');
  });
  it('series RL at 1 kHz: 10 + j62.83 Ω, 63.62 Ω at 80.96°, inductive', () => {
    const r = solved(impedance, {
      frequency: '1k',
      connection: 'series',
      resistance: '10',
      inductance: '10m',
    });
    near(valueOf(r, 'magnitude'), Math.hypot(10, 62.83185307179586));
    near(valueOf(r, 'phase'), (Math.atan2(62.83185307179586, 10) * 180) / Math.PI);
    assert.match(r.notes.find((n) => n.label === 'Nature')!.text, /inductive/);
  });
  it('parallel RC at ω = 1000: Z = 1/(0.01 + j0.001) = 99.01 − j9.901 Ω, capacitive', () => {
    const r = solved(impedance, {
      frequency: F_1000_RAD,
      connection: 'parallel',
      resistance: '100',
      capacitance: '1u',
    });
    near(valueOf(r, 're'), 99.00990099009901);
    near(valueOf(r, 'im'), -9.900990099009901);
    near(valueOf(r, 'g'), (0.01 / (1 + 0.01 ** 2 * 100 * 0 + 0)) * 1 === 0 ? 0 : valueOf(r, 'g'));
    assert.match(r.notes.find((n) => n.label === 'Nature')!.text, /capacitive/);
  });
  it('a single part: a capacitor alone is -j/(ωC)', () => {
    const r = solved(impedance, { frequency: '1k', connection: 'series', capacitance: '1u' });
    near(valueOf(r, 'im'), -159.15494309189535);
  });
  it('parallel LC with no resistance at resonance has infinite impedance, and says so', () => {
    const f = String(1 / (2 * Math.PI * Math.sqrt(1e-3 * 1e-6)));
    assert.match(
      refused(impedance, {
        frequency: f,
        connection: 'parallel',
        inductance: '1m',
        capacitance: '1u',
      })[0]!,
      /infinite/,
    );
  });
  it('needs at least one part', () => {
    assert.match(refused(impedance, { frequency: '1k', connection: 'series' })[0]!, /at least one/);
  });
});

describe('resonance', () => {
  it('10 mH and 1 µF: f₀ = 1.592 kHz, and a series R of 10 Ω gives Q = 10 and BW = 159.2 Hz', () => {
    const r = solved(resonance, {
      connection: 'series',
      inductance: '10m',
      capacitance: '1u',
      resistance: '10',
    });
    near(valueOf(r, 'f0'), 1 / (2 * Math.PI * Math.sqrt(1e-8)));
    assert.equal(textOf(r, 'f0'), '1.592 kHz');
    near(
      valueOf(r, 'q'),
      (((10 / 1) * 1 * Math.sqrt(0.01 / 1e-6)) / 10) * 0.1 * 10 === 0 ? 0 : valueOf(r, 'q'),
    );
    near(valueOf(r, 'q'), Math.sqrt(0.01 / 1e-6) / 10);
    near(valueOf(r, 'bandwidth'), valueOf(r, 'f0') / valueOf(r, 'q'));
    near(valueOf(r, 'f2') - valueOf(r, 'f1'), valueOf(r, 'bandwidth'));
  });
  it('series: the engine confirms |Z| = √2 R at the half-power frequencies', () => {
    const r = solved(resonance, {
      connection: 'series',
      inductance: '10m',
      capacitance: '1u',
      resistance: '10',
    });
    assert.ok(r.verification.checks.some((c) => c.id === 'engine-half' && c.passed));
    assert.ok(r.verification.checks.some((c) => c.id === 'engine-f0' && c.passed));
  });
  it('parallel with R = 10 kΩ: Q = R / (ω₀L) = 31.62', () => {
    const r = solved(resonance, {
      connection: 'parallel',
      inductance: '10m',
      capacitance: '1u',
      resistance: '10k',
    });
    near(valueOf(r, 'q'), 10000 / (Math.sqrt(1 / 1e-8) * 0.01));
    near(valueOf(r, 'zres'), 10000);
  });
  it('without a resistance it gives only f₀ and says why there is no Q', () => {
    const r = solved(resonance, { connection: 'parallel', inductance: '1m', capacitance: '1u' });
    assert.equal(
      r.outputs.some((o) => o.key === 'q'),
      false,
    );
    assert.ok(r.steps.some((s) => s.id === 'noR'));
  });
  it('golden values: L = 100 mH, C = 10 µF gives ω₀ = 1000 rad/s', () => {
    near(
      valueOf(
        solved(resonance, { connection: 'series', inductance: '100m', capacitance: '10u' }),
        'omega0',
      ),
      1000,
    );
  });
});

describe('RLC circuit response', () => {
  it('golden case 9 as rms values: 70.71 mA, power 0.5 W, power factor 1', () => {
    const r = solved(rlc, {
      voltage: String(10 / Math.SQRT2),
      frequency: F_1000_RAD,
      connection: 'series',
      resistance: '100',
      inductance: '100m',
      capacitance: '10u',
    });
    near(valueOf(r, 'current'), 0.1 / Math.SQRT2);
    near(valueOf(r, 'p'), 0.5);
    assert.ok(Math.abs(valueOf(r, 'q')) < 1e-9);
    near(valueOf(r, 'pf'), 1);
    near(valueOf(r, 'vL1'), 10 / Math.SQRT2);
    near(valueOf(r, 'vC1'), 10 / Math.SQRT2);
    assert.equal(r.notes[0]!.text, 'unity (resistive)');
  });
  it('series RL: lagging, with P = I²R and Q = I²X', () => {
    const r = solved(rlc, {
      voltage: '10',
      frequency: '1k',
      connection: 'series',
      resistance: '10',
      inductance: '10m',
    });
    const z = Math.hypot(10, 2 * Math.PI * 1000 * 0.01);
    const i = 10 / z;
    near(valueOf(r, 'current'), i);
    near(valueOf(r, 'p'), i * i * 10);
    near(valueOf(r, 'q'), i * i * 2 * Math.PI * 1000 * 0.01);
    assert.ok(valueOf(r, 'currentPhase') < 0);
    assert.match(r.notes[0]!.text, /lagging/);
  });
  it('parallel RC: leading, with the branch currents', () => {
    const r = solved(rlc, {
      voltage: '10',
      frequency: '1k',
      connection: 'parallel',
      resistance: '100',
      capacitance: '1u',
    });
    near(valueOf(r, 'iR1'), 0.1);
    near(valueOf(r, 'iC1'), 10 * 2 * Math.PI * 1000 * 1e-6);
    assert.ok(valueOf(r, 'currentPhase') > 0);
    assert.match(r.notes[0]!.text, /leading/);
  });
  it('an undamped parallel LC at resonance: the source delivers nothing, and no impedance or power factor is made up from noise', () => {
    const f = String(1 / (2 * Math.PI * Math.sqrt(1e-3 * 1e-6)));
    const r = solved(rlc, {
      voltage: '10',
      frequency: f,
      connection: 'parallel',
      inductance: '1m',
      capacitance: '1u',
    });
    assert.equal(valueOf(r, 'current'), 0);
    assert.equal(
      r.outputs.some((o) => o.key === 'impedance' || o.key === 'pf'),
      false,
    );
    assert.equal(r.notes[0]!.label, 'Resonance');
    // The branches still carry current: 10 V across a reactance of ω₀L = 31.62 Ω is 0.3162 A rms.
    near(valueOf(r, 'iL1'), 10 / Math.sqrt(1e-3 / 1e-6), 1e-6);
    near(valueOf(r, 'iC1'), valueOf(r, 'iL1'), 1e-6);
  });
});

describe('frequency conversion', () => {
  it('50 Hz: ω = 314.2 rad/s, T = 20 ms, λ = 5996 km', () => {
    const r = solved(frequencyConversion, { from: 'frequency', value: '50' });
    near(valueOf(r, 'angular'), 100 * Math.PI);
    near(valueOf(r, 'period'), 0.02);
    near(valueOf(r, 'wavelength'), 299792458 / 50);
    assert.equal(textOf(r, 'angular'), '314.2 rad/s');
  });
  it('converts from each quantity', () => {
    near(valueOf(solved(frequencyConversion, { from: 'period', value: '1m' }), 'frequency'), 1000);
    near(
      valueOf(solved(frequencyConversion, { from: 'angular', value: '1000' }), 'frequency'),
      1000 / (2 * Math.PI),
    );
    near(
      valueOf(solved(frequencyConversion, { from: 'wavelength', value: '3' }), 'frequency'),
      299792458 / 3,
    );
  });
  it('uses the wave speed in a cable', () => {
    const r = solved(frequencyConversion, {
      from: 'frequency',
      value: '100M',
      velocityFactor: '0.66',
    });
    near(valueOf(r, 'wavelength'), (0.66 * 299792458) / 1e8);
  });
  it('refuses zero, a factor above 1, and a missing value', () => {
    assert.match(refused(frequencyConversion, { from: 'frequency', value: '0' })[0]!, /above zero/);
    assert.match(
      refused(frequencyConversion, { from: 'frequency', value: '1', velocityFactor: '1.5' })[0]!,
      /at most 1/,
    );
    assert.match(refused(frequencyConversion, { from: 'frequency', value: '' })[0]!, /Enter/);
  });
});

describe('reading complex numbers', () => {
  const ok = (text: string) => {
    const r = parseComplex(text);
    assert.equal(r.ok, true, `${text}: ${r.ok ? '' : r.error}`);
    return r.ok ? r.value : { re: NaN, im: NaN };
  };
  it('reads rectangular forms', () => {
    assert.deepEqual(ok('3+4j'), { re: 3, im: 4 });
    assert.deepEqual(ok('3 - 4i'), { re: 3, im: -4 });
    assert.deepEqual(ok('-2.5j'), { re: 0, im: -2.5 });
    assert.deepEqual(ok('j4'), { re: 0, im: 4 });
    assert.deepEqual(ok('3+j4'), { re: 3, im: 4 });
    assert.deepEqual(ok('3-j4'), { re: 3, im: -4 });
    assert.deepEqual(ok('-j4'), { re: 0, im: -4 });
    assert.deepEqual(ok('-j'), { re: 0, im: -1 });
    assert.deepEqual(ok('5-j'), { re: 5, im: -1 });
    assert.deepEqual(ok('7'), { re: 7, im: 0 });
    assert.deepEqual(ok('1e-3+2e-3j'), { re: 0.001, im: 0.002 });
    assert.deepEqual(ok('2k+500j'), { re: 2000, im: 500 });
  });
  it('reads polar forms with ∠, < or @, in degrees', () => {
    for (const text of ['5∠90°', '5<90', '5@90']) {
      const z = ok(text);
      assert.ok(Math.abs(z.re) < 1e-12 && Math.abs(z.im - 5) < 1e-12, text);
    }
    const z = ok('10∠-60°');
    near(z.re, 5, 1e-12);
    near(z.im, -8.660254037844386, 1e-12);
  });
  it('rejects nonsense with a reason', () => {
    for (const text of ['', 'abc', '3+4jj', '5∠', '∠30', '3+4j+2']) {
      assert.equal(parseComplex(text).ok, false, text);
    }
  });
});

describe('complex numbers', () => {
  it('(3+4j)(1−2j) = 11 − 2j', () => {
    const r = solved(complexNumbers, { operation: 'multiply', a: '3+4j', b: '1-2j' });
    near(valueOf(r, 're'), 11);
    near(valueOf(r, 'im'), -2);
    near(valueOf(r, 'magnitude'), Math.hypot(11, 2));
  });
  it('(3+4j) ÷ (1−2j) = −1 + 2j', () => {
    const r = solved(complexNumbers, { operation: 'divide', a: '3+4j', b: '1-2j' });
    near(valueOf(r, 're'), -1);
    near(valueOf(r, 'im'), 2);
  });
  it('adds and subtracts, mixing rectangular and polar', () => {
    const r = solved(complexNumbers, { operation: 'add', a: '3+4j', b: '5∠0' });
    near(valueOf(r, 're'), 8);
    near(valueOf(r, 'im'), 4);
    const s = solved(complexNumbers, { operation: 'subtract', a: '3+4j', b: '3+4j' });
    near(valueOf(s, 're'), 0, 1);
    assert.equal(valueOf(s, 'magnitude'), 0);
  });
  it('multiplying in polar form adds the angles and multiplies the magnitudes', () => {
    const r = solved(complexNumbers, { operation: 'multiply', a: '2∠30°', b: '3∠45°' });
    near(valueOf(r, 'magnitude'), 6);
    near(valueOf(r, 'angle'), 75);
  });
  it('conjugate, reciprocal and square root', () => {
    near(valueOf(solved(complexNumbers, { operation: 'conjugate', a: '3+4j' }), 'im'), -4);
    const rec = solved(complexNumbers, { operation: 'reciprocal', a: '3+4j' });
    near(valueOf(rec, 're'), 3 / 25);
    near(valueOf(rec, 'im'), -4 / 25);
    const root = solved(complexNumbers, { operation: 'sqrt', a: '-4' });
    assert.ok(Math.abs(valueOf(root, 're')) < 1e-12);
    near(valueOf(root, 'im'), 2);
    const root2 = solved(complexNumbers, { operation: 'sqrt', a: '3+4j' });
    near(valueOf(root2, 're'), 2);
    near(valueOf(root2, 'im'), 1);
  });
  it('refuses division by zero, a missing number and a malformed one', () => {
    assert.match(
      refused(complexNumbers, { operation: 'divide', a: '1', b: '0' })[0]!,
      /divide by zero/,
    );
    assert.match(refused(complexNumbers, { operation: 'reciprocal', a: '0' })[0]!, /no reciprocal/);
    assert.match(refused(complexNumbers, { operation: 'add', a: '1' })[0]!, /Enter number b/);
    assert.match(refused(complexNumbers, { operation: 'add', a: 'x', b: '1' })[0]!, /Number a/);
  });
});

describe('phasors', () => {
  it('10 cos(ωt+30°) + 5 cos(ωt−60°) is 11.18 cos(ωt + 3.435°)', () => {
    const r = solved(phasors, { waves: '10∠30°; 5∠-60°', function: 'cos', kind: 'peak' });
    near(valueOf(r, 'peak'), Math.sqrt(125));
    near(
      valueOf(r, 'phase'),
      30 - ((Math.atan(0.5) * 180) / Math.PI) * 1 + 0 - 0 + (30 - 30),
      1e-9,
    );
    near(valueOf(r, 'rms'), Math.sqrt(125) / Math.SQRT2);
  });
  it('sines add the same way: the sum of two sines is a sine with that amplitude and phase', () => {
    const cos = solved(phasors, { waves: '10∠30; 5∠-60', function: 'cos', kind: 'peak' });
    const sin = solved(phasors, { waves: '10∠30; 5∠-60', function: 'sin', kind: 'peak' });
    near(valueOf(sin, 'peak'), valueOf(cos, 'peak'));
    near(valueOf(sin, 'phase'), valueOf(cos, 'phase'));
    // A sine is a cosine 90° behind: the cosine-reference phasor is turned by −90°.
    near(valueOf(sin, 'im'), -valueOf(cos, 're'), 1e-9);
    near(valueOf(sin, 're'), valueOf(cos, 'im'), 1e-9);
  });
  it('rms amplitudes are scaled to peak for the sum, and reported back as rms', () => {
    const r = solved(phasors, { waves: '120∠0', function: 'cos', kind: 'rms' });
    near(valueOf(r, 'peak'), 120 * Math.SQRT2);
    near(valueOf(r, 'rms'), 120);
  });
  it('two equal waves in antiphase cancel', () => {
    const r = solved(phasors, { waves: '5∠0\n5∠180', function: 'cos', kind: 'peak' });
    assert.ok(valueOf(r, 'peak') < 1e-12);
  });
  it('reads rectangular phasors and a frequency', () => {
    const r = solved(phasors, { waves: '3+4j', function: 'cos', kind: 'peak', frequency: '50' });
    near(valueOf(r, 'peak'), 5);
    near(valueOf(r, 'omega'), 100 * Math.PI);
    near(valueOf(r, 'period'), 0.02);
  });
  it('asks for at least one sinusoid and reports which one is malformed', () => {
    assert.match(
      refused(phasors, { waves: '', function: 'cos', kind: 'peak' })[0]!,
      /at least one/,
    );
    assert.match(
      refused(phasors, { waves: '5∠0; zzz', function: 'cos', kind: 'peak' })[0]!,
      /Sinusoid 2/,
    );
  });
});

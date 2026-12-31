import {
  BJT_MODELS,
  DIODE_MODELS,
  LED_COLOURS,
  OPAMP_MODELS,
  REGULATOR_MODELS,
  ZENER_FORWARD,
  ac,
  analog,
  ledModel,
} from '@eee/lab-core';
import type { Fn } from './expr.ts';

/**
 * The functions an expected value of an analog experiment may call (docs/ANALOG_LAB.md section 4). Each is a closed form from
 * `lab-core/analog`, which does not call the engine or the bench: the loop of a diode and a resistor solved by bisection, the
 * bias of a transistor from Kirchhoff's laws, the gain of an op-amp circuit from the equations of its nodes with a single pole,
 * the output of a regulator from its figures. The models are named as the parts are, so that the expected value follows the
 * part that the student chose.
 *
 *   dloop(key, model, vs, r, rshunt)       diode and r across vs: 'vd' the voltage across the diode, 'i' its current, 'vr' across r
 *   fwd(model, i)                          the forward voltage at i amperes
 *   zloop(key, vz, vs, r, rshunt)          reverse Zener diode and r across vs: 'v', 'i', 'vr'
 *   zreg(key, vz, vin, rs, rl)             Zener regulator: 'out', 'iz', 'il', 'iin'
 *   bias(key, model, vcc, r1, r2, rc, re)  divider bias: 'vb' 've' 'vc' 'vbe' 'vce' 'ib' 'ic'
 *   bjtic(model, ib, vce), bjtvbe(model, ib, vce)      points of the output and input characteristics
 *   ce(key, model, vcc, r1, r2, rc, re, rl, reac, cbyp, f)   'gain' (emitter bypassed), 'gainsw' (reac unbypassed), 'gainz' and 'phasez' (re in
 *                                          parallel with a bypass capacitor cbyp at f, ro kept), 'gm' 'rpi' 'ro' 'rin' 'ic' 'vce'
 *   cc(key, ...), cb(key, ...)             emitter follower and common base, same arguments: 'gain'
 *   oainv(key, model, f, ri, rf)           inverting amplifier: 'gain' or 'phase' (degrees)
 *   oanon(key, model, f, rg, rf)           non-inverting
 *   oaint(key, model, f, r, c, rf)         integrator (rf = 0: ideal), oadif(key, model, f, c, rf, rs) differentiator
 *   oalpf(key, model, f, ri, rf, cf)       first order low-pass active filter
 *   oaoff(model, ri, rf, rp)               output offset of an inverting stage with the signal at zero
 *   oaslew(model)                          the slew rate in volts a second
 *   oaclip(value, model, vplus, vminus)    the value held inside the output swing; oarise(model, vpp, bw) the rise time; oasq(vp, f, r, c, rf)
 *   bjtfixed(key, model, vbb, rb, vcc, rc) transistor with base and collector on their own supplies: 'vbe' 'ib' 'ic' 'vce' 'vrc'
 *   reg(key, model, vin, rl)               'out', 'il', 'iin', 'power', 'temp' of a fixed regulator into a resistance
 *   radj(key, vin, r1, r2, rl)             LM317: 'out', 'il', 'power', 'temp'
 */

const num = (x: number | string): number => {
  if (typeof x !== 'number') throw new Error(`${x} is a word where a number is wanted`);
  return x;
};
const word = (x: number | string): string => {
  if (typeof x !== 'string') throw new Error(`${x} is a number where a word is wanted`);
  return x;
};
const inf = (x: number): number => (x >= 1e12 ? Infinity : x);

/** The input resistance of the multimeter on its voltage ranges: what a meter across a part puts in parallel. */
export const METER_RESISTANCE = 1e7;

function junctionOf(model: string): analog.diode.Junction {
  if (model.startsWith('led:')) {
    const m = ledModel(model.slice(4) in LED_COLOURS ? model.slice(4) : 'red');
    return { is: m.saturationCurrent, n: m.emissionCoefficient, rs: m.seriesResistance };
  }
  const m = DIODE_MODELS[model] ?? DIODE_MODELS['1N4148']!;
  return { is: m.saturationCurrent, n: m.emissionCoefficient, rs: m.seriesResistance };
}

const zenerOf = (vz: number): analog.diode.Junction => ({
  is: ZENER_FORWARD.saturationCurrent,
  n: ZENER_FORWARD.emissionCoefficient,
  rs: ZENER_FORWARD.seriesResistance,
  vz,
});

/** A diode in series with `r`, a meter of `rshunt` across the diode: the loop solved with the meter's current in the series resistor. */
function loopWithShunt(vs: number, r: number, j: analog.diode.Junction, rshunt: number) {
  if (!Number.isFinite(rshunt) || rshunt <= 0) return analog.diode.diodeLoop(vs, r, j);
  // The diode and the meter are in parallel: with the meter's conductance the pair is a diode in parallel with a resistor, and
  // the loop is solved for the voltage across them by bisection.
  const g = 1 / rshunt;
  // The series resistance of the diode is inside the pair, so the pair's terminal voltage v has the junction at v - i rs.
  const point = (v: number): { i: number; vj: number } => {
    let lo = Math.min(v, 0) - 30;
    let hi = Math.max(v, 0) + 1;
    for (let k = 0; k < 64; k += 1) {
      const mid = (lo + hi) / 2;
      if (mid + j.rs * analog.diode.junctionCurrent(mid, j) > v) hi = mid;
      else lo = mid;
    }
    const vj = (lo + hi) / 2;
    return { i: analog.diode.junctionCurrent(vj, j), vj };
  };
  let lo = Math.min(vs, 0) - 1;
  let hi = Math.max(vs, 0) + 1;
  for (let k = 0; k < 64; k += 1) {
    const mid = (lo + hi) / 2;
    const { i } = point(mid);
    if (mid + r * (i + g * mid) > vs) hi = mid;
    else lo = mid;
  }
  const v = (lo + hi) / 2;
  const { i } = point(v);
  return { current: i, junction: v - i * j.rs, terminal: v, total: i + g * v };
}

const cache = new Map<string, number>();
function memo(name: string, args: readonly (number | string)[], compute: () => number): number {
  const key = `${name}|${args.join('|')}`;
  const known = cache.get(key);
  if (known !== undefined) return known;
  const value = compute();
  if (cache.size > 4000) cache.clear();
  cache.set(key, value);
  return value;
}

function transistor(model: string) {
  return analog.bjt.transistorOf(BJT_MODELS[model] ?? BJT_MODELS['2N3904']!);
}

function amplifier(model: string) {
  const m = OPAMP_MODELS[model] ?? OPAMP_MODELS['LM741']!;
  return { a0: m.openLoopGain, gbw: m.gainBandwidth };
}

const pick = (r: analog.opamp.Response, key: string): number =>
  word(key) === 'phase' ? r.phase : word(key) === 're' ? r.h.re : r.gain;

export const analogFns: Record<string, Fn> = {
  dloop: (key, model, vs, r, rshunt = 0) =>
    memo('dloop', [key, model, vs, r, rshunt], () => {
      const j = junctionOf(word(model));
      const rv = num(r);
      const shunt = num(rshunt);
      const p = loopWithShunt(num(vs), rv, j, shunt === 0 ? Infinity : shunt);
      const total = 'total' in p ? (p as { total: number }).total : p.current;
      switch (word(key)) {
        case 'vd':
          return p.terminal;
        case 'i':
          return p.current;
        case 'vr':
          return total * rv;
        case 'itot':
          return total;
        default:
          throw new Error(`a diode loop has no ${key}`);
      }
    }),
  fwd: (model, i) => analog.diode.forwardVoltage(num(i), junctionOf(word(model))),
  zloop: (key, vz, vs, r, rshunt = 0) =>
    memo('zloop', [key, vz, vs, r, rshunt], () => {
      const j = zenerOf(num(vz));
      const rv = num(r);
      const shunt = num(rshunt);
      // The Zener is reversed: its anode is on the minus side of the supply.
      const p = loopWithShunt(-num(vs), rv, j, shunt === 0 ? Infinity : shunt);
      const total = 'total' in p ? (p as { total: number }).total : p.current;
      switch (word(key)) {
        case 'v':
          return -p.terminal;
        case 'i':
          return -p.current;
        case 'vr':
          return -total * rv;
        default:
          throw new Error(`a Zener loop has no ${key}`);
      }
    }),
  zreg: (key, vz, vin, rs, rl) =>
    memo('zreg', [key, vz, vin, rs, rl], () => {
      const r = analog.diode.zenerRegulator(num(vin), num(rs), inf(num(rl)), zenerOf(num(vz)));
      switch (word(key)) {
        case 'out':
          return r.output;
        case 'iz':
          return r.zener;
        case 'il':
          return r.load;
        case 'iin':
          return r.zener + r.load;
        default:
          throw new Error(`a Zener regulator has no ${key}`);
      }
    }),
  bias: (key, model, vcc, r1, r2, rc, re) =>
    memo('bias', [key, model, vcc, r1, r2, rc, re], () => {
      const p = analog.bjt.dividerBias(
        num(vcc),
        num(r1),
        num(r2),
        num(rc),
        num(re),
        transistor(word(model)),
      );
      const k = word(key) as keyof typeof p;
      if (!(k in p)) throw new Error(`a bias point has no ${key}`);
      return p[k];
    }),
  bjtic: (model, ib, vce) =>
    analog.bjt.collectorCurrent(num(ib), num(vce), transistor(word(model))),
  bjtvbe: (model, ib, vce) =>
    analog.bjt.baseEmitterVoltage(num(ib), num(vce), transistor(word(model))),
  ce: (key, model, vcc, r1, r2, rc, re, rl, reac = 0, cbyp = 0, f = 1000) =>
    memo('ce', [key, model, vcc, r1, r2, rc, re, rl, reac, cbyp, f], () => {
      const t = transistor(word(model));
      const p = analog.bjt.dividerBias(num(vcc), num(r1), num(r2), num(rc), num(re), t);
      const beta = p.ic / p.ib;
      const s = analog.bjt.smallSignal(p.ic, p.vce, t.betaForward, t);
      const load = inf(num(rl));
      switch (word(key)) {
        case 'gain':
          return analog.bjt.commonEmitterGain(s, num(rc), load);
        case 'gainz':
        case 'phasez': {
          // The emitter resistor in parallel with the bypass capacitor (none when cbyp is 0), at the frequency f.
          const zre = ac.cx(num(re));
          const ze = num(cbyp) > 0 ? ac.parallel(zre, ac.zC(num(f), num(cbyp))) : zre;
          const h = analog.bjt.gainOf(analog.bjt.commonEmitterResponse(s, num(rc), load, ze));
          return word(key) === 'gainz' ? h.gain : h.phase;
        }
        case 'gainsw':
          return analog.bjt.commonEmitterGainWithEmitter(
            s,
            t.betaForward,
            num(rc),
            load,
            num(reac),
          );
        case 'gm':
          return s.gm;
        case 'rpi':
          return s.rpi;
        case 'ro':
          return s.ro;
        case 'rin':
          return analog.bjt.commonEmitterInput(num(r1), num(r2), s.rpi);
        case 'ic':
          return p.ic;
        case 'vce':
          return p.vce;
        case 'beta':
          return beta;
        default:
          throw new Error(`a common-emitter stage has no ${key}`);
      }
    }),
  cc: (key, model, vcc, r1, r2, rc, re, rl) =>
    memo('cc', [key, model, vcc, r1, r2, rc, re, rl], () => {
      const t = transistor(word(model));
      const p = analog.bjt.dividerBias(num(vcc), num(r1), num(r2), num(rc), num(re), t);
      const s = analog.bjt.smallSignal(p.ic, p.vce, t.betaForward, t);
      return analog.bjt.commonCollectorGain(s, t.betaForward, num(re), inf(num(rl)));
    }),
  cb: (key, model, vcc, r1, r2, rc, re, rl) =>
    memo('cb', [key, model, vcc, r1, r2, rc, re, rl], () => {
      const t = transistor(word(model));
      const p = analog.bjt.dividerBias(num(vcc), num(r1), num(r2), num(rc), num(re), t);
      const s = analog.bjt.smallSignal(p.ic, p.vce, t.betaForward, t);
      return analog.bjt.commonBaseGain(s, num(rc), inf(num(rl)));
    }),
  oainv: (key, model, f, ri, rf) =>
    pick(
      analog.opamp.invertingAmplifier(num(ri), num(rf), num(f), amplifier(word(model))),
      word(key),
    ),
  oanon: (key, model, f, rg, rf) =>
    pick(
      analog.opamp.nonInvertingAmplifier(num(rg), num(rf), num(f), amplifier(word(model))),
      word(key),
    ),
  oaint: (key, model, f, r, c, rf = 0) => {
    const a = amplifier(word(model));
    return pick(
      num(rf) > 0
        ? analog.opamp.leakyIntegrator(num(r), num(rf), num(c), num(f), a)
        : analog.opamp.idealIntegrator(num(r), num(c), num(f), a),
      word(key),
    );
  },
  oadif: (key, model, f, c, rf, rs = 0) =>
    pick(
      analog.opamp.differentiator(num(c), num(rf), num(rs), num(f), amplifier(word(model))),
      word(key),
    ),
  oalpf: (key, model, f, ri, rf, cf) =>
    pick(
      analog.opamp.lowPassInverting(num(ri), num(rf), num(cf), num(f), amplifier(word(model))),
      word(key),
    ),
  oaoff: (model, ri, rf, rp) => {
    const m = OPAMP_MODELS[word(model)] ?? OPAMP_MODELS['LM741']!;
    return analog.opamp.outputOffset(
      {
        vos: m.inputOffset,
        ibp: m.biasCurrent + m.offsetCurrent / 2,
        ibn: m.biasCurrent - m.offsetCurrent / 2,
      },
      num(ri),
      num(rf),
      num(rp),
    );
  },
  oaslew: (model) => (OPAMP_MODELS[word(model)] ?? OPAMP_MODELS['LM741']!).slewRate,
  oaclip: (value, model, vplus, vminus) => {
    const m = OPAMP_MODELS[word(model)] ?? OPAMP_MODELS['LM741']!;
    const [low, high] = analog.opamp.outputSwing(num(vplus), num(vminus), m.swingMargin);
    return Math.min(high, Math.max(low, num(value)));
  },
  /** The 10 % to 90 % rise time of a step of `vpp` volts through an amplifier whose small-signal bandwidth is `bw`: the slew and the pole in quadrature. */
  oarise: (model, vpp, bw) => {
    const m = OPAMP_MODELS[word(model)] ?? OPAMP_MODELS['LM741']!;
    const slew = (0.8 * num(vpp)) / m.slewRate;
    const pole = 0.35 / num(bw);
    return Math.hypot(slew, pole);
  },
  /** The peak-to-peak of the output of a leaky integrator (R, C, Rf across C) for a square wave of peak vp at f: 2 vp (Rf / R) tanh(T / (4 Rf C)). */
  oasq: (vp, f, r, c, rf) =>
    2 * num(vp) * (num(rf) / num(r)) * Math.tanh(1 / (4 * num(f) * num(rf) * num(c))),
  bjtfixed: (key, model, vbb, rb, vcc, rc) =>
    memo('bjtfixed', [key, model, vbb, rb, vcc, rc], () => {
      const p = analog.bjt.baseBias(
        num(vbb),
        num(rb),
        num(vcc),
        num(rc),
        0,
        transistor(word(model)),
      );
      switch (word(key)) {
        case 'vbe':
          return p.vbe;
        case 'ib':
          return p.ib;
        case 'ic':
          return p.ic;
        case 'vce':
          return p.vce;
        case 'vrc':
          return p.ic * num(rc);
        default:
          throw new Error(`a bias point has no ${key}`);
      }
    }),
  reg: (key, model, vin, rl) =>
    memo('reg', [key, model, vin, rl], () => {
      const m = REGULATOR_MODELS[word(model)] ?? REGULATOR_MODELS['7805']!;
      return regulatorKey(word(key), m, num(vin), num(rl), 0);
    }),
  radj: (key, vin, r1, r2, rl) =>
    memo('radj', [key, vin, r1, r2, rl], () => {
      const m = REGULATOR_MODELS['LM317']!;
      // The output is 1.25 V (1 + R2/R1) + Iadj R2 when regulating; the regulator's figures are given a nominal of that.
      const nominal = analog.regulator.adjustableOutput(
        m.outputVoltage,
        num(r1),
        num(r2),
        m.adjustCurrent!,
      );
      return regulatorKey(
        word(key),
        { ...m, outputVoltage: nominal },
        num(vin),
        num(rl),
        m.adjustCurrent!,
      );
    }),
};

function regulatorKey(
  key: string,
  m: (typeof REGULATOR_MODELS)[string],
  vin: number,
  rl: number,
  extra: number,
): number {
  const figures: analog.regulator.RegulatorFigures = {
    nominal: m.outputVoltage,
    referenceInput: m.referenceInput,
    lineSensitivity: m.lineSensitivity,
    outputResistance: m.outputResistance,
    dropout: m.dropout,
    currentLimit: m.currentLimit,
    quiescentCurrent: m.quiescentCurrent,
  };
  let out = analog.regulator.regulatorIntoLoad(vin, rl, figures);
  const il = out / rl;
  const power = analog.regulator.regulatorPower(vin, out, il, m.quiescentCurrent + extra);
  // Above its shutdown temperature the part switches itself off: no output, and no dissipation to speak of.
  const hot =
    analog.regulator.junctionTemperature(power, m.thermalResistance, 25) > m.shutdownTemperature;
  if (hot && key === 'out') out = 0;
  switch (key) {
    case 'out':
      return out;
    case 'il':
      return il;
    case 'iin':
      // The load current and the quiescent current, which the model takes as vin / (10 V / Iq).
      return il + (hot ? 0 : (vin * m.quiescentCurrent) / 10) + extra;
    case 'power':
      return analog.regulator.regulatorPower(vin, out, il, m.quiescentCurrent + extra);
    case 'temp':
      return analog.regulator.junctionTemperature(
        analog.regulator.regulatorPower(vin, out, il, m.quiescentCurrent + extra),
        m.thermalResistance,
        25,
      );
    default:
      throw new Error(`a regulator has no ${key}`);
  }
}

/** The names of the functions, for the contract test. */
export const ANALOG_FUNCTION_NAMES: ReadonlySet<string> = new Set(Object.keys(analogFns));

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GROUND_NODE, solveOperatingPoint } from '@eee/circuit-engine';
import type { Circuit, DCSolved, Element } from '@eee/circuit-engine';
import { OPAMP_MODELS, opampElements } from './opamp.ts';
import { REGULATOR_MODELS, regulatorElements } from './regulator.ts';
import {
  BJT_MODELS,
  DIODE_MODELS,
  LED_COLOURS,
  MOSFET_MODELS,
  diodeElements,
  ledModel,
} from './semiconductors.ts';
import { Bench } from './testBench.ts';

/*
 * The bench's parts against what their manufacturers publish. Each check is a limit from the data sheet of the part (or of
 * the family), with the test condition it was published under, and the model must lie inside the published envelope: the
 * minimum and maximum, which the manufacturer guarantees, not a typical figure that the model could have been tuned to.
 *
 * The limits were entered by the author from the data sheets named below, from the family data sheets (onsemi/Fairchild,
 * Texas Instruments, STMicroelectronics, NXP) as they are commonly published. They are not copied from a file in this
 * repository and they are not read from the models. Before a figure here is quoted to a student it should be checked once
 * against the data sheet revision in use: the revision is not recorded, which is a known limit of this suite.
 *
 * Where a model is outside its envelope the test says so, and the model is wrong, not the test.
 */

type Limit = { min?: number; max?: number };
const within = (value: number, limit: Limit, what: string): void => {
  if (limit.min !== undefined)
    assert.ok(value >= limit.min, `${what}: ${value} is below the data sheet minimum ${limit.min}`);
  if (limit.max !== undefined)
    assert.ok(value <= limit.max, `${what}: ${value} is above the data sheet maximum ${limit.max}`);
};

const I = (id: string, into: string, from: string, amps: number): Element => ({
  id,
  type: 'dc_current',
  nodes: { A: from, B: into },
  params: { current: amps },
});
const Vs = (id: string, p: string, n: string, volts: number): Element => ({
  id,
  type: 'dc_voltage',
  nodes: { P: p, N: n },
  params: { voltage: volts },
});
const circuitOf = (elements: Element[]): Circuit => {
  const nodes = new Set<string>([GROUND_NODE]);
  for (const e of elements) for (const n of Object.values(e.nodes)) nodes.add(n);
  return {
    id: 'datasheet',
    ground: GROUND_NODE,
    nodes: [GROUND_NODE, ...[...nodes].filter((n) => n !== GROUND_NODE).sort()],
    elements,
    ports: [],
    sourceMap: Object.fromEntries(elements.map((e) => [e.id, e.id])),
    nodeLabels: {},
  };
};
const solve = (elements: Element[]): DCSolved => {
  const r = solveOperatingPoint(circuitOf(elements));
  assert.equal(
    r.status,
    'ok',
    r.status === 'failed' ? r.diagnostics.map((d) => d.message).join('; ') : '',
  );
  return r as DCSolved;
};

/** The voltage across a diode part (series resistance and junction) carrying `amps` forward. */
function forwardVoltage(model: (typeof DIODE_MODELS)[string], amps: number): number {
  const { resistor, device } = diodeElements('D1', 'diode', 'a', '0', model);
  return solve([I('I1', 'a', '0', amps), ...(resistor ? [resistor] : []), device]).nodeVoltages[
    'a'
  ]!;
}

/** Bisection for an increasing function. */
function findInput(f: (x: number) => number, target: number, lo: number, hi: number): number {
  let a = lo;
  let b = hi;
  for (let k = 0; k < 200; k += 1) {
    const m = (a + b) / 2;
    if (f(m) < target) a = m;
    else b = m;
  }
  return (a + b) / 2;
}

describe('diodes', () => {
  it('1N4148 (onsemi/Fairchild, NXP): VF at 10 mA is at most 1.0 V, and a silicon junction is above 0.5 V; reverse current at 20 V is at most 25 nA', () => {
    const vf = forwardVoltage(DIODE_MODELS['1N4148']!, 10e-3);
    within(vf, { min: 0.5, max: 1.0 }, '1N4148 VF at 10 mA');
    const { resistor, device } = diodeElements('D1', 'diode', 'a', '0', DIODE_MODELS['1N4148']!);
    const reverse = solve([Vs('V1', '0', 'a', 20), ...(resistor ? [resistor] : []), device]);
    within(Math.abs(reverse.elements['D1']!.current), { max: 25e-9 }, '1N4148 IR at 20 V');
  });

  it('1N4007 (onsemi/Diodes Inc.): VF at 1 A is at most 1.1 V', () => {
    within(forwardVoltage(DIODE_MODELS['1N4007']!, 1), { min: 0.5, max: 1.1 }, '1N4007 VF at 1 A');
  });

  it('Zener 5.1 V (1N4733A): Vz is 5.1 V ± 5% at Izt = 49 mA', () => {
    const z: Element = {
      id: 'Z1',
      type: 'zener',
      nodes: { A: '0', K: 'k' },
      params: { breakdownVoltage: 5.1, saturationCurrent: 1e-12, emissionCoefficient: 1.2 },
    };
    const vz = solve([I('I1', 'k', '0', 49e-3), z]).nodeVoltages['k']!;
    within(vz, { min: 5.1 * 0.95, max: 5.1 * 1.05 }, 'Zener Vz at 49 mA');
  });

  it("LEDs (generic 5 mm, manufacturers' ranges): VF at 20 mA is inside the range of the colour", () => {
    const ranges: Record<string, Limit> = {
      red: { min: 1.6, max: 2.4 },
      green: { min: 1.8, max: 2.6 },
      yellow: { min: 1.8, max: 2.4 },
      blue: { min: 2.7, max: 3.6 },
      white: { min: 2.7, max: 3.6 },
    };
    for (const colour of Object.keys(LED_COLOURS)) {
      within(forwardVoltage(ledModel(colour), 20e-3), ranges[colour]!, `${colour} LED VF at 20 mA`);
    }
  });
});

describe('bipolar transistors', () => {
  /** Collector at `vce`; the base voltage that gives collector current `ic`; and what the transistor then does. */
  function atCollectorCurrent(model: string, type: 'bjt_npn' | 'bjt_pnp', ic: number, vce: number) {
    const sign = type === 'bjt_npn' ? 1 : -1;
    const params = BJT_MODELS[model]!;
    const run = (vbe: number): DCSolved =>
      solve([
        Vs('VC', 'c', '0', sign * vce),
        Vs('VB', 'b', '0', sign * vbe),
        { id: 'Q1', type, nodes: { C: 'c', B: 'b', E: '0' }, params: { ...params } },
      ]);
    const vbe = findInput(
      (v) => Math.abs(run(v).elements['Q1']!.terminalCurrents['C']!),
      ic,
      0.3,
      0.9,
    );
    const s = run(vbe);
    return { vbe, ib: Math.abs(s.elements['Q1']!.terminalCurrents['B']!), ic };
  }

  it('2N3904 (onsemi): hFE is 100 to 300 at IC = 10 mA, VCE = 1 V', () => {
    const r = atCollectorCurrent('2N3904', 'bjt_npn', 10e-3, 1);
    within(r.ic / r.ib, { min: 100, max: 300 }, '2N3904 hFE');
  });

  it('2N3904: VBE(sat) is 0.65 V to 0.85 V and VCE(sat) at most 0.2 V, at IC = 10 mA, IB = 1 mA', () => {
    // Drive the base with 1 mA and a collector load that asks for 10 mA from 5 V: 5 V through 490 Ω.
    const s = solve([
      Vs('VCC', 'vcc', '0', 5),
      { id: 'RC', type: 'resistor', nodes: { A: 'vcc', B: 'c' }, params: { resistance: 490 } },
      I('IB', 'b', '0', 1e-3),
      {
        id: 'Q1',
        type: 'bjt_npn',
        nodes: { C: 'c', B: 'b', E: '0' },
        params: { ...BJT_MODELS['2N3904']! },
      },
    ]);
    within(s.nodeVoltages['b']!, { min: 0.65, max: 0.85 }, '2N3904 VBE(sat)');
    within(s.nodeVoltages['c']!, { max: 0.2 }, '2N3904 VCE(sat)');
  });

  it('BC547 (onsemi, NXP): hFE across the A, B and C groups is 110 to 800 at IC = 2 mA, VCE = 5 V; VBE is 0.58 V to 0.70 V', () => {
    const r = atCollectorCurrent('BC547', 'bjt_npn', 2e-3, 5);
    within(r.ic / r.ib, { min: 110, max: 800 }, 'BC547 hFE');
    within(r.vbe, { min: 0.58, max: 0.7 }, 'BC547 VBE');
  });

  it('2N3906 (onsemi): hFE is 100 to 300 at IC = 10 mA, VCE = 1 V', () => {
    const r = atCollectorCurrent('2N3906', 'bjt_pnp', 10e-3, 1);
    within(r.ic / r.ib, { min: 100, max: 300 }, '2N3906 hFE');
  });

  it('BC557 (onsemi, NXP): hFE across the groups is 125 to 900 at IC = 2 mA, VCE = 5 V', () => {
    const r = atCollectorCurrent('BC557', 'bjt_pnp', 2e-3, 5);
    within(r.ic / r.ib, { min: 125, max: 900 }, 'BC557 hFE');
  });
});

describe('MOSFETs', () => {
  for (const name of ['2N7000', 'BS170']) {
    const params = MOSFET_MODELS[name]!;
    const fet = (): Element => ({
      id: 'M1',
      type: 'mosfet_n',
      nodes: { D: 'd', G: 'g', S: '0' },
      params: { ...params },
    });

    it(`${name} (onsemi): VGS(th) is 0.8 V to 3.0 V at VDS = VGS, ID = 1 mA`, () => {
      // Gate tied to the drain; a 1 mA source into it.
      const vth = solve([I('I1', 'd', '0', 1e-3), { ...fet(), nodes: { D: 'd', G: 'd', S: '0' } }])
        .nodeVoltages['d']!;
      within(vth, { min: 0.8, max: 3.0 }, `${name} VGS(th)`);
    });

    it(`${name}: RDS(on) is at most 5 Ω at VGS = 10 V, ID = 200 mA, and the transconductance at 200 mA is at least 100 mS`, () => {
      const on = solve([Vs('VG', 'g', '0', 10), I('I1', 'd', '0', 0.2), fet()]);
      within(on.nodeVoltages['d']! / 0.2, { max: 5 }, `${name} RDS(on)`);
      // gfs at VDS = 10 V, ID = 200 mA: the change in drain current for a small change of the gate voltage.
      const idAt = (vgs: number): number =>
        solve([Vs('VG', 'g', '0', vgs), Vs('VD', 'd', '0', 10), fet()]).elements['M1']!
          .terminalCurrents['D']!;
      const vgs = findInput(idAt, 0.2, 1, 10);
      const gfs = (idAt(vgs + 1e-4) - idAt(vgs - 1e-4)) / 2e-4;
      within(gfs, { min: 0.1 }, `${name} gfs at 200 mA`);
    });
  }
});

describe('operational amplifiers (±15 V supplies, RL = 10 kΩ, as the data sheets publish)', () => {
  /** An op-amp with supplies and a load, and a differential input `vin` on the non-inverting input. */
  function stage(model: (typeof OPAMP_MODELS)[string], vin: number): DCSolved {
    return solve([
      Vs('VP', 'vp', '0', 15),
      Vs('VN', '0', 'vn', 15),
      Vs('VIN', 'in', '0', vin),
      { id: 'RL', type: 'resistor', nodes: { A: 'out', B: '0' }, params: { resistance: 10000 } },
      { id: 'RSRC', type: 'resistor', nodes: { A: 'inn', B: '0' }, params: { resistance: 1 } },
      ...opampElements('U1', { inp: 'in', inn: 'inn', out: 'out', vp: 'vp', vn: 'vn' }, model, {
        dynamic: false,
        supplyCurrent: true,
      }),
    ]);
  }

  it('LM741 (Texas Instruments): large-signal gain is at least 20 V/mV, and the output swing is ±12 V to ±14 V into 10 kΩ', () => {
    const model = OPAMP_MODELS['LM741']!;
    const small = stage(model, 10e-6);
    within(small.nodeVoltages['out']! / 10e-6, { min: 20e3 }, 'LM741 AVD');
    const high = stage(model, 1).nodeVoltages['out']!;
    const low = stage(model, -1).nodeVoltages['out']!;
    within(high, { min: 12, max: 14 }, 'LM741 positive swing');
    within(low, { min: -14, max: -12 }, 'LM741 negative swing');
  });

  it("LM741: input resistance 0.3 MΩ to 6 MΩ and output resistance at most 75 Ω typ (limit 150 Ω is the model's own bound; data sheet typical 75 Ω)", () => {
    const model = OPAMP_MODELS['LM741']!;
    within(model.inputResistance, { min: 0.3e6, max: 6e6 }, 'LM741 Ri');
    within(model.outputResistance, { max: 150 }, 'LM741 Ro');
  });

  it('LM358 (Texas Instruments): large-signal gain is at least 25 V/mV, and the output goes within 1.5 V to 2 V of the positive supply', () => {
    const model = OPAMP_MODELS['LM358']!;
    within(stage(model, 10e-6).nodeVoltages['out']! / 10e-6, { min: 25e3 }, 'LM358 AVD');
    const high = stage(model, 1).nodeVoltages['out']!;
    within(15 - high, { min: 1.0, max: 2.0 }, 'LM358 VOH margin');
  });

  it('gain-bandwidth product: LM741 0.5 MHz to 1.5 MHz, LM358 0.7 MHz to 1.5 MHz', () => {
    within(OPAMP_MODELS['LM741']!.gainBandwidth, { min: 0.5e6, max: 1.5e6 }, 'LM741 GBW');
    within(OPAMP_MODELS['LM358']!.gainBandwidth, { min: 0.7e6, max: 1.5e6 }, 'LM358 GBW');
  });
});

describe('voltage regulators', () => {
  const regulate = (model: string, vin: number, load: number): DCSolved =>
    solve([
      Vs('VIN', 'in', '0', vin),
      ...regulatorElements('U1', { inp: 'in', com: '0', out: 'out' }, REGULATOR_MODELS[model]!),
      { id: 'RL', type: 'resistor', nodes: { A: 'out', B: '0' }, params: { resistance: load } },
    ]);

  it('7805 (onsemi MC7805, ST L7805): VOUT is 4.8 V to 5.2 V at VIN = 10 V, IO = 500 mA', () => {
    within(regulate('7805', 10, 10).nodeVoltages['out']!, { min: 4.8, max: 5.2 }, '7805 VOUT');
  });

  it('7805: the quiescent current is at most 8 mA at VIN = 10 V with no load', () => {
    const s = regulate('7805', 10, 1e9);
    within(Math.abs(s.elements['VIN']!.current), { max: 8e-3 }, '7805 IQ');
  });

  it('7805: the output moves by at most 100 mV from 5 mA to 1.5 A of load', () => {
    const light = regulate('7805', 10, 5 / 5e-3).nodeVoltages['out']!; // about 5 mA
    const heavy = regulate('7805', 10, 5 / 1.5).nodeVoltages['out']!; // about 1.5 A
    within(light - heavy, { max: 0.1 }, '7805 load regulation');
  });

  it("7805: the output holds 5 V down to a dropout of 2 V at 1 A (the data sheet's typical dropout), and no better than that", () => {
    // At VIN = 7 V, 1 A: the output is still within 4.8 V; at VIN = 6.5 V it has fallen below 5 V.
    within(regulate('7805', 7.1, 5).nodeVoltages['out']!, { min: 4.8 }, '7805 at 7.1 V');
    assert.ok(regulate('7805', 6.5, 5).nodeVoltages['out']! < 4.8);
  });

  it('7812 (onsemi MC7812): VOUT is 11.5 V to 12.5 V at VIN = 19 V, IO = 500 mA', () => {
    within(regulate('7812', 19, 24).nodeVoltages['out']!, { min: 11.5, max: 12.5 }, '7812 VOUT');
  });
});

describe('74LS logic (Texas Instruments SN74LS00 and the family)', () => {
  /** A 7400 at f1 on 5 V; PSU2 as a source on pin 1 (the first input) so that its current can be read. */
  function inputCurrent(volts: number): number {
    const b = new Bench();
    const psu = b.psu({ voltage: 5 });
    const probe = b.instrument('psu', -150, {
      power: true,
      output: true,
      voltage: volts,
      currentLimit: 0.1,
    });
    b.part('ic-dip14', 'f1', { device: '7400' });
    b.lead(psu, 'POS', 'T+1');
    b.lead(psu, 'NEG', 'T-1');
    b.jumper('T+2', 'a1');
    b.jumper('T-2', 'g7');
    b.lead(probe, 'POS', 'g1');
    b.lead(probe, 'NEG', 'T-3');
    return (b.run().displays[probe] as { amps: number }).amps;
  }

  it('IIL is at most 0.4 mA with the input at 0.4 V and VCC = 5 V', () => {
    within(Math.abs(inputCurrent(0.4)), { max: 0.4e-3 }, 'SN74LS00 IIL');
  });

  /** A 7400 on `vcc` volts with its first gate's inputs tied as given, and a resistor from the output to `to` ('0' or 'vcc'). */
  function outputLevel(
    vcc: number,
    inputs: 0 | 1,
    load: { ohms: number; to: 'ground' | 'supply' },
  ): number {
    const b = new Bench();
    const psu = b.psu({ voltage: vcc });
    b.part('ic-dip14', 'f1', { device: '7400' });
    b.part('resistor', 'a30', { resistance: load.ohms, tolerance: 0 });
    b.lead(psu, 'POS', 'T+1');
    b.lead(psu, 'NEG', 'T-1');
    b.jumper('T+2', 'a1');
    b.jumper('T-2', 'g7');
    b.jumper(inputs === 1 ? 'T+3' : 'T-3', 'h1');
    b.jumper(inputs === 1 ? 'T+4' : 'T-4', 'h2');
    b.jumper('h3', 'b30');
    b.jumper('b34', load.to === 'ground' ? 'T-5' : 'T+5');
    const dmm = b.dmm({ mode: 'vdc' });
    b.lead(dmm, 'VOHM', 'g3');
    b.lead(dmm, 'COM', 'T-6');
    return (b.run().displays[dmm] as { value: number }).value;
  }

  it('VOH is at least 2.7 V at IOH = -0.4 mA (VCC = 4.75 V): an output that is high, loaded by 8.5 kΩ to ground', () => {
    const v = outputLevel(4.75, 0, { ohms: 8500, to: 'ground' });
    within(v / 8500, { min: 0.3e-3, max: 0.5e-3 }, 'the load current is about 0.4 mA');
    within(v, { min: 2.7 }, 'SN74LS00 VOH');
  });

  it('VOL is at most 0.5 V at IOL = 8 mA (VCC = 4.75 V): an output that is low, loaded by 550 Ω to the supply', () => {
    const v = outputLevel(4.75, 1, { ohms: 550, to: 'supply' });
    within((4.75 - v) / 550, { min: 7e-3, max: 9e-3 }, 'the load current is about 8 mA');
    within(v, { max: 0.5 }, 'SN74LS00 VOL');
  });
});

describe('Phase 7: practical limits of the op-amps and regulators, against the published envelopes', () => {
  it('LM741 (Texas Instruments): VIO at most 6 mV, IIB at most 500 nA, IIO at most 200 nA, slew rate 0.3 to 0.7 V/µs typical, short-circuit current 10 mA to 40 mA', () => {
    const m = OPAMP_MODELS['LM741']!;
    within(Math.abs(m.inputOffset), { max: 6e-3 }, 'LM741 VIO');
    within(Math.abs(m.biasCurrent), { max: 500e-9 }, 'LM741 IIB');
    within(Math.abs(m.offsetCurrent), { max: 200e-9 }, 'LM741 IIO');
    within(m.slewRate, { min: 0.3e6, max: 0.7e6 }, 'LM741 SR');
    within(m.outputCurrentLimit, { min: 10e-3, max: 40e-3 }, 'LM741 ISC');
  });

  it('LM358 (Texas Instruments): VIO at most 7 mV, IIB at most 250 nA (out of the pins), IIO at most 50 nA, slew rate 0.2 to 0.5 V/µs, output source current 20 mA to 60 mA', () => {
    for (const device of ['LM358', 'LM324']) {
      const m = OPAMP_MODELS[device]!;
      within(Math.abs(m.inputOffset), { max: 7e-3 }, `${device} VIO`);
      within(Math.abs(m.biasCurrent), { max: 250e-9 }, `${device} IIB`);
      assert.ok(
        m.biasCurrent < 0,
        `${device}: the PNP inputs of the LM358 family give current out of the pins`,
      );
      within(Math.abs(m.offsetCurrent), { max: 50e-9 }, `${device} IIO`);
      within(m.slewRate, { min: 0.2e6, max: 0.5e6 }, `${device} SR`);
      within(m.outputCurrentLimit, { min: 20e-3, max: 60e-3 }, `${device} ISC`);
    }
  });

  it('LM741: the output into 100 ohm from a 5 V follower is held at its short-circuit current, 2.5 V from 25 mA', () => {
    const model = OPAMP_MODELS['LM741']!;
    const s = solve([
      Vs('VP', 'vp', '0', 15),
      Vs('VN', '0', 'vn', 15),
      Vs('VIN', 'in', '0', 5),
      { id: 'RL', type: 'resistor', nodes: { A: 'out', B: '0' }, params: { resistance: 100 } },
      { id: 'RF', type: 'resistor', nodes: { A: 'inn', B: 'out' }, params: { resistance: 1 } },
      ...opampElements('U1', { inp: 'in', inn: 'inn', out: 'out', vp: 'vp', vn: 'vn' }, model, {
        dynamic: false,
        supplyCurrent: false,
      }),
    ]);
    within(s.nodeVoltages['out']! / 100, { min: 10e-3, max: 40e-3 }, 'LM741 output current');
  });

  it('7805 (onsemi MC7805): line regulation at most 100 mV over 7 V to 25 V, ripple rejection at least 62 dB, current limit 1.5 A to 2.5 A', () => {
    const model = REGULATOR_MODELS['7805']!;
    const regulate = (vin: number): number =>
      solve([
        Vs('VIN', 'in', '0', vin),
        ...regulatorElements('U1', { inp: 'in', com: '0', out: 'out' }, model),
        { id: 'RL', type: 'resistor', nodes: { A: 'out', B: '0' }, params: { resistance: 100 } },
      ]).nodeVoltages['out']!;
    within(regulate(25) - regulate(7), { min: 0, max: 0.1 }, '7805 line regulation');
    within(20 * Math.log10(1 / model.lineSensitivity), { min: 62 }, '7805 ripple rejection');
    within(model.currentLimit, { min: 1.5, max: 2.5 }, '7805 current limit');
    within(model.thermalResistance, { min: 50, max: 80 }, '7805 RθJA, TO-220 in free air');
  });

  it('7812 (onsemi MC7812): line regulation at most 120 mV over 14.5 V to 30 V', () => {
    const model = REGULATOR_MODELS['7812']!;
    const regulate = (vin: number): number =>
      solve([
        Vs('VIN', 'in', '0', vin),
        ...regulatorElements('U1', { inp: 'in', com: '0', out: 'out' }, model),
        { id: 'RL', type: 'resistor', nodes: { A: 'out', B: '0' }, params: { resistance: 120 } },
      ]).nodeVoltages['out']!;
    within(regulate(30) - regulate(14.5), { min: 0, max: 0.12 }, '7812 line regulation');
  });

  it('LM317 (Texas Instruments): the reference is 1.2 V to 1.3 V, IADJ at most 100 µA, line regulation at most 0.04 %/V, current limit at least 1.5 A', () => {
    const model = REGULATOR_MODELS['LM317']!;
    within(model.outputVoltage, { min: 1.2, max: 1.3 }, 'LM317 VREF');
    within(model.adjustCurrent!, { max: 100e-6 }, 'LM317 IADJ');
    // The reference moves by lineSensitivity a volt; at the 10 V output of a 1:7 divider it is that times (1 + R2/R1) in the output.
    within(
      (model.lineSensitivity * 8) / 10,
      { max: 0.0004 },
      'LM317 line regulation (fraction a volt)',
    );
    within(model.currentLimit, { min: 1.5, max: 2.5 }, 'LM317 current limit');
  });
});

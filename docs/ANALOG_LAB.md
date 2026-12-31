# Analog electronics and semiconductor laboratory

Phase 7 of the engineering plan. The Virtual Lab can now build and measure the circuits of a first course in analog electronics: diodes and Zener diodes, the bipolar transistor biased and amplifying, the op-amp in its main circuits with its practical limits, and the fixed and adjustable regulators. Ten experiments use them, a frequency-response tab sweeps any bench, and every number the experiments expect is a closed form that does not call the simulator.

## 1. What was built

| Part                    | Where                                                       | What                                                                                                                                                                                                                                                                                                              |
| ----------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Op-amp practical limits | `lab-core` `opamp.ts`, `macro.ts`                           | Input offset voltage, bias and offset currents, finite gain and gain-bandwidth, slew rate, output swing and an output current limit, built from the engine's existing elements. Section 3.                                                                                                                        |
| Regulators              | `lab-core` `regulator.ts`, `simulate.ts`                    | Line regulation, dropout, a current limit, thermal shutdown from the power in the part, and a new adjustable regulator, the LM317 (`regulator-adj`, library entry `reg-lm317`). Section 3.                                                                                                                        |
| Closed forms            | `lab-core` `analog/` (`diode`, `bjt`, `opamp`, `regulator`) | Diode and Zener loops, the Zener regulator, the clipper and clamper; the Ebers-Moll bias point, the load line and the small-signal gains; the op-amp circuits with a finite gain and a single pole; the regulators. They do not import the engine, the bench or the netlist.                                      |
| Frequency response      | `lab-core` `response.ts`, web `ResponsePanel.tsx`           | Gain and phase of one voltage probe against another over a sweep of the generator, the passband gain, the -3 dB frequencies, bandwidth, gain-bandwidth product, peaking and roll-off. A tab of the bottom panel with a Bode plot.                                                                                 |
| Expected values         | `lab-experiments` `analogFns.ts`, `progress.ts`             | The functions that an expected value calls (section 5) and `part('R1', 'resistance')`, which reads the part as it is set on the bench, so that a student who changes a value sees the expected value follow. The expected value is stored with each reading, so a reading is never compared with a later setting. |
| Experiments             | `lab-experiments` `experiments/*`                           | Ten, listed in section 4.                                                                                                                                                                                                                                                                                         |
| Scope start             | `lab-core` `dynamic.ts`                                     | The start of a time solve from the DC point, run until the capacitors settle. Section 3.                                                                                                                                                                                                                          |

## 2. How an analog reading is checked

An experiment says what the reading should be as an expression in the functions of `analogFns.ts` (`bias('vc', model, vcc, r1, r2, rc, re)`, `oainv('gain', 'LM741', f, ri, rf)`, `zreg('out', vz, vin, rs, rl)`, `reg('out', model, vin, rl)`, ...). Those call `lab-core/analog`, which solves the diode and transistor equations by bisection on the junction voltage, the op-amp feedback algebra with complex impedances and the amplifier's single pole, and the regulators from their published figures. The reading comes from the bench. Nothing is accepted because the simulator agrees with itself.

Checks that hold the closed forms to something else:

- `lab-core/src/analog/analog.test.ts` (16): the Lambert W solution of the diode loop against the bisection, Kirchhoff's laws at the solved bias point, the textbook gains against the Ebers-Moll solution, the integrator, differentiator, summing, difference and Schmitt forms, the Sallen-Key corner and Q.
- `lab-core/src/analogBench.test.ts` (11) and `analogCircuits.test.ts` (12): circuits built in the breadboard and run: the offset with and without a compensating resistor, the output current limit, the slew rate (within a tenth of 0.5 V/us), the frequency response of a gain-11 amplifier against the closed form (corner GBW/11 and the product within 6 %), the regulators, summing, difference and comparator, the first-order and Sallen-Key filters, the clipper and clamper, an LED, a PNP stage, and the common-collector and common-base gains.
- `lab-core/src/datasheet.reference.test.ts` (6 new tests): the model figures against published envelopes (section 7).

The reference of these experiments is the connections only (`reference: 'topology'`): the diagram is compared with the bench by terminal identity. The op-amp experiments are not compared (`compare: false`): the op-amp is an eight-pin part and the diagram's ideal amplifier has three. The diode and regulator experiments are not compared either, because the supply is reversed on purpose.

A reading is checked against the part values as they are when it is taken. Two meters on one bench change the circuit they measure: the multimeter is 10 megohm across what it reads (1 gigaohm on the 400 mV range), the scope 1 megohm in 15 pF. The expected values leave them out, as a calculation of the circuit does, and say where the difference shows (section 6).

## 3. The models

**Op-amp** (`opamp.ts`). A macro-model of the engine's own elements. The gain stage is a controlled source with the open-loop gain, a 1 megohm and a capacitor that make the single pole at GBW / A0, and two diodes that clamp the stage to the supply less the swing margin (1.5 V). Added in this phase:

| Figure               | LM741        | LM358, LM324   | How                                                                                                                                                        |
| -------------------- | ------------ | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Input offset voltage | 1 mV         | 2 mV           | A source in series with the non-inverting input.                                                                                                           |
| Bias current         | 80 nA (into) | 45 nA (out of) | A current source at each input, built only on an input that is wired.                                                                                      |
| Offset current       | 20 nA        | 5 nA           | The two bias currents differ by it.                                                                                                                        |
| Slew rate            | 0.5 V/us     | 0.3 V/us       | The differential input is clamped to SR / (2 pi GBW) (a controlled source, 10 kilohm and a diode pair): the output then rises at SR. Only in a time solve. |
| Output current limit | 25 mA        | 40 mA          | The output stage is a sensing source, a diode clamp and a controlled current source. The current is taken from the negative supply pin.                    |

**Regulator** (`regulator.ts`). The reference is a source with the output voltage, a line sensitivity (7805 1.7e-4, 7812 2.6e-4, LM317 1e-4, as the fraction of the input change that appears at the output), the current limit of 2.2 A and a dropout of 2 V. The output current is taken from the input pin, so the input current is the load current. Thermal shutdown: in the settle loop the power in the part is worked out (its input-output voltage times the load current plus its quiescent power), the junction temperature is that times 65 K/W above 25 C, and above 150 C the regulator is added to the failed parts and is an open circuit, with the finding `REGULATOR_SHUTDOWN`; from 100 C the finding `REGULATOR_HOT` says so. A 7805 in free air shuts down above about 1.9 W, so 1 A from 10 V is a shutdown. The LM317 has a 1.25 V reference between OUT and ADJ and 50 uA from ADJ: V_out = 1.25 (1 + R2 / R1) + I_adj R2.

**Transistors and diodes.** Unchanged since Phase 2: the Ebers-Moll transport model with the Early voltage of 100 V, and the diode equation with a series resistance. The 2N3906 and BC557 are the PNP models.

**Scope start.** Phase 6 ran a circuit for 12 periods of its slowest source before the window. A circuit whose time constant is longer than that was not settled: a 1 megohm and 10 nF integrator at 1 kHz read 10 percent high, and an amplifier with 10 uF coupling capacitors began with its coupling capacitors at nothing and read nothing like its gain. The start now takes the DC operating point (each capacitor charged to its bias voltage; each has a 1 gigaohm across it for that solve, so that a capacitor with one lead loose does not leave a node without a DC path) and runs on in chunks of 12 periods until no capacitor or inductor has moved by 0.02 percent of the largest of its kind, to at most 16 chunks. `scope.test.ts` has the test for it (the 10 ms time constant at 1 kHz).

## 4. The experiments

All are in the group "Electronics". Each has an objective, theory, circuit diagram, parts and instruments, steps, tasks, observation tables, expected observations, equations, analysis of results and viva questions with answers.

| #   | Experiment                                       | Measured                                                                                                                                 | Instruments                              |
| --- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| 1   | Diode V-I characteristics                        | Forward voltage and current at several points, two diodes, the drop against the current, reverse leakage                                 | Supply, 2 multimeters                    |
| 2   | Zener diode characteristics                      | Reverse voltage below the knee, at the knee and above it, the dynamic resistance from two readings, a second Zener voltage               | Supply, 2 multimeters                    |
| 3   | Zener voltage regulator                          | Line regulation at 9, 12 and 15 V, load regulation at 470, 220 and 100 ohm, where regulation stops                                       | Supply, 2 multimeters                    |
| 4   | Transistor input and output characteristics      | V_BE and I_C at two base currents and four collector voltages, saturation, a second model (BC547)                                        | 2 supplies, 3 multimeters                |
| 5   | Common-emitter amplifier                         | Bias point, DC load line, gain and phase at 10 kHz and 1 kHz bypassed, the gain without the bypass, current gain                         | Supply, generator, scope, 3 multimeters  |
| 6   | Op-amp inverting amplifier                       | DC gain, saturation, gain and phase at 1 kHz and at the corner, the offset at a gain of 100                                              | 3 supplies, generator, scope, multimeter |
| 7   | Op-amp non-inverting amplifier and follower      | DC gain, gain and phase at 1 kHz and the corner, the follower at 1 kHz and 1 MHz, rise time (slew rate)                                  | 3 supplies, generator, scope, multimeter |
| 8   | Op-amp integrator                                | Gain and phase at 1 kHz and 10 kHz, the triangle from a square wave, the DC gain of the leaky integrator                                 | 3 supplies, generator, scope, multimeter |
| 9   | Op-amp differentiator                            | Gain and phase at 1 kHz and 10 kHz, the gain at 100 kHz where the series resistor takes over, the square wave from a triangle            | 2 supplies, generator, scope             |
| 10  | Voltage regulator characteristics: 7805 and 7812 | Line and load regulation, dropout, input current, the current limit and thermal shutdown on a short circuit, against a 5.000 V reference | 2 supplies, 2 multimeters                |

Covered by a bench test, not an experiment: the PNP transistor, the common-collector and common-base stages, the summing and difference amplifiers, the comparator, the Schmitt trigger and the active filters, the clipper and the clamper, and the LED (`analogCircuits.test.ts`, `analogBench.test.ts`, section 9).

## 5. Closed forms used

V_T = 25.852 mV. Series resistance r_s, saturation current I_S, ideality n.

- Diode loop: V_S = V_D + I R, with I = I_S (exp(V_D - I r_s) / (n V_T) - 1) solved by bisection on V_D; exactly, V_D = V_S - R I with I = (n V_T / R) W((R I_S / (n V_T)) exp(V_S / (n V_T))) (Lambert W, in `diode.ts`, the two agree). Reverse: I = -I_S plus the 1 gigaohm of the meter.
- Zener regulator: V_out from the loop of R_S, the load and the Zener's reverse knee with its slope r_z = 1.5 V_T / I_Z + 1 ohm; line regulation dV_out/dV_in and load regulation.
- Clipper: V_out = V_in - R I with I the diode current at V_in - V_ref. Clamper: V_out is shifted by the peak less the diode drop at the small current that keeps up with the load.
- Transistor, base bias: the Thevenin divider V_th = V_CC R_2 / (R_1 + R_2), R_th = R_1 || R_2, and V_th - I_B R_th = V_BE + (I_B + I_C) R_E, with I_C = beta I_B (1 + V_CE / V_A) (Ebers-Moll, so that saturation is included), V_CE = V_CC - I_C R_C - (I_C + I_B) R_E, by bisection on V_CE. The load line runs from V_CC at cutoff to V_CC / (R_C + R_E) at saturation.
- Small signal: g_m = I_C / V_T, r_pi = beta / g_m, r_o = (V_A + V_CE) / I_C. Common emitter A_v = -g_m (R_C || R_L || r_o); with an unbypassed emitter resistor, -beta R_L' / (r_pi + (beta + 1) R_E). With the emitter resistor in parallel with the bypass capacitor the two nodes (collector and emitter) are solved with complex admittances, r_o kept (`commonEmitterResponse`). Common collector (beta + 1) R_E' / (r_pi + (beta + 1) R_E'), common base g_m R_C'. Current gain A_i = A_v R_in / R_L, R_in = R_1 || R_2 || r_pi.
- Op-amp: A(f) = A_0 / (1 + j f / f_p), f_p = GBW / A_0. Inverting: -(Z_f / Z_i) / (1 + (1 + Z_f / Z_i) / A). Non-inverting: (1 + Z_f / Z_g) / (1 + (1 + Z_f / Z_g) / A). Integrator Z_i = R, Z_f = R_f || 1 / (j w C); differentiator Z_i = R_s + 1 / (j w C), Z_f = R_f. Output offset V_os (1 + R_f / R_i) + I_B- R_f - I_B+ R_p (1 + R_f / R_i). Rise time (10 to 90 percent) of a large step: the slew-limited 0.8 V_pp / SR and the bandwidth-limited 0.35 / BW added in quadrature. Swing: the supplies less the 1.5 V margin. Output current: the limit times the load.
- Summing -R_f sum(V_k / R_k); difference (R_4 / (R_3 + R_4)) (1 + R_2 / R_1) V_2 - (R_2 / R_1) V_1; Schmitt thresholds +/- V_sat R_1 / (R_1 + R_2); first-order filter f_c = 1 / (2 pi R_f C_f); Sallen-Key f_0 = 1 / (2 pi sqrt(R_1 R_2 C_1 C_2)), Q = sqrt(R_1 R_2 C_1 C_2) / (C_2 (R_1 + R_2)).
- Regulator: V_out = V_nom + k (V_in - V_ref) (the line sensitivity k), the dropout at V_in - V_out = 2 V, the current limit at 2.2 A, the power (V_in - V_out) I + V_in I_q, T_j = 25 + 65 P, and for the LM317 1.25 (1 + R_2 / R_1) + I_adj R_2.

## 6. Accuracy: simulated against closed form

Each table is the result of the scripted solution of the experiment: the reading is the simulator's, the closed form is evaluated from the part values as they are, the error is (reading - closed form) / closed form, and the tolerance is what the experiment accepts. They are generated by `lab-experiments`; the tolerances are the experiment's own and a student's reading is accepted inside them.

Two things are in the differences. The meters across a node take current: in the common-emitter amplifier the scope's 1 megohm and the multimeter's 10 megohm are both across the base, and together take 2 uA from a divider of 200 uA, so the base, emitter and collector voltages are about 1 percent below the closed form and the gain follows the collector current (-1.5 percent). The model of the output stage clamps at a diode drop, so the output of an op-amp that is driven hard is within 0.15 V of the supply less 1.5 V, depending on the drive.

#### Diode V-I characteristics: forward and reverse bias

| Reading                                                                         | Simulated | Closed form | Error   | Tolerance |
| ------------------------------------------------------------------------------- | --------- | ----------- | ------- | --------- |
| Voltage across D1 with the supply at 1 V                                        | 0.548 V   | 548.2 mV    | -0.03 % | 2 %       |
| Voltage across R1 with the supply at 1 V                                        | 0.452 V   | 451.8 mV    | 0.03 %  | 2 %       |
| Voltage across D1 with the supply at 2 V                                        | 0.600 V   | 599.9 mV    | 0.01 %  | 2 %       |
| Voltage across R1 with the supply at 2 V                                        | 1.400 V   | 1.4 V       | -0.01 % | 2 %       |
| Voltage across D1 with the supply at 5 V                                        | 0.653 V   | 652.9 mV    | 0.01 %  | 2 %       |
| Voltage across R1 with the supply at 5 V                                        | 4.35 V    | 4.347 V     | 0.07 %  | 2 %       |
| Voltage across D1 with the supply at 10 V                                       | 0.690 V   | 690.2 mV    | -0.03 % | 2 %       |
| Voltage across R1 with the supply at 10 V                                       | 9.31 V    | 9.31 V      | 0.00 %  | 2 %       |
| Voltage across D1 with the other diode, 1N4007, and the supply at 3 V           | 0.3911 V  | 391.1 mV    | -0.01 % | 2 %       |
| Voltage across R1 with the other diode, 1N4007, and the supply at 3 V           | 2.609 V   | 2.609 V     | 0.01 %  | 2 %       |
| Voltage across the 1 MΩ resistor with the diode reversed and the supply at 10 V | -0.0768 V | -76.83 mV   | -0.04 % | 10 %      |

#### Zener diode characteristics

| Reading                                                                             | Simulated | Closed form | Error   | Tolerance |
| ----------------------------------------------------------------------------------- | --------- | ----------- | ------- | --------- |
| Voltage across the Zener diode with the supply at 3 V                               | 3.000 V   | 3 V         | 0.00 %  | 2 %       |
| Voltage across R1 with the supply at 3 V                                            | 0.0001 V  | 99 µV       | 1.01 %  | 2 %       |
| Voltage across the Zener diode with the supply at 5 V                               | 4.96 V    | 4.958 V     | 0.04 %  | 2 %       |
| Voltage across R1 with the supply at 5 V                                            | 0.0422 V  | 42.19 mV    | 0.02 %  | 2 %       |
| Voltage across the Zener diode with the supply at 6 V                               | 5.08 V    | 5.08 V      | -0.00 % | 2 %       |
| Voltage across R1 with the supply at 6 V                                            | 0.920 V   | 919.9 mV    | 0.01 %  | 2 %       |
| Voltage across the Zener diode with the supply at 9 V                               | 5.14 V    | 5.145 V     | -0.09 % | 2 %       |
| Voltage across R1 with the supply at 9 V                                            | 3.855 V   | 3.855 V     | -0.01 % | 2 %       |
| Voltage across the Zener diode with the supply at 15 V                              | 5.20 V    | 5.199 V     | 0.02 %  | 2 %       |
| Voltage across R1 with the supply at 15 V                                           | 9.80 V    | 9.801 V     | -0.01 % | 2 %       |
| Voltage across the Zener diode with its voltage set to 6.8 V and the supply at 12 V | 6.86 V    | 6.86 V      | 0.01 %  | 2 %       |
| Voltage across R1 with its voltage set to 6.8 V and the supply at 12 V              | 5.14 V    | 5.14 V      | -0.01 % | 2 %       |

#### Zener voltage regulator: line and load regulation

| Reading                                                         | Simulated | Closed form | Error   | Tolerance |
| --------------------------------------------------------------- | --------- | ----------- | ------- | --------- |
| Output voltage with the supply at 9 V and the load at 1 kΩ      | 5.15 V    | 5.147 V     | 0.05 %  | 1 %       |
| Output voltage with the supply at 12 V and the load at 1 kΩ     | 5.19 V    | 5.189 V     | 0.01 %  | 1 %       |
| Output voltage with the supply at 15 V and the load at 1 kΩ     | 5.22 V    | 5.219 V     | 0.02 %  | 1 %       |
| Output voltage with the supply at 12 V and the load at 470 Ω    | 5.17 V    | 5.174 V     | -0.07 % | 1 %       |
| Output voltage with the supply at 12 V and the load at 220 Ω    | 5.13 V    | 5.126 V     | 0.08 %  | 1 %       |
| Output voltage with the supply at 12 V and the load at 100 Ω    | 3.750 V   | 3.75 V      | 0.00 %  | 1 %       |
| Voltage across R1 with the supply at 12 V and the load at 100 Ω | 8.25 V    | 8.25 V      | -0.00 % | 1 %       |

#### Transistor input and output characteristics

| Reading                                                                                           | Simulated | Closed form | Error   | Tolerance |
| ------------------------------------------------------------------------------------------------- | --------- | ----------- | ------- | --------- |
| Base-emitter voltage with the base supply at 1.6 V and the collector supply at 6 V                | 0.681 V   | 680.9 mV    | 0.02 %  | 1 %       |
| Voltage across RC (collector current times 1 kΩ) with the supplies at 1.6 V and 6 V               | 1.888 V   | 1.901 V     | -0.69 % | 2 %       |
| Base-emitter voltage with the base supply at 1.6 V and the collector supply at 12 V               | 0.681 V   | 680.9 mV    | 0.02 %  | 1 %       |
| Voltage across RC (collector current times 1 kΩ) with the supplies at 1.6 V and 12 V              | 1.996 V   | 2.009 V     | -0.67 % | 2 %       |
| Base-emitter voltage with the base supply at 2.6 V and the collector supply at 6 V                | 0.700 V   | 699.7 mV    | 0.05 %  | 1 %       |
| Voltage across RC (collector current times 1 kΩ) with the supplies at 2.6 V and 6 V               | 3.842 V   | 3.856 V     | -0.35 % | 2 %       |
| Base-emitter voltage with the base supply at 2.6 V and the collector supply at 12 V               | 0.700 V   | 699.7 mV    | 0.05 %  | 1 %       |
| Voltage across RC (collector current times 1 kΩ) with the supplies at 2.6 V and 12 V              | 4.06 V    | 4.075 V     | -0.37 % | 2 %       |
| Base-emitter voltage with the base supply at 9 V and the collector supply at 6 V (saturated)      | 0.713 V   | 712.8 mV    | 0.03 %  | 1 %       |
| Collector-emitter voltage with the base supply at 9 V and the collector supply at 6 V (saturated) | 0.0782 V  | 78.13 mV    | 0.09 %  | 10 %      |
| Base-emitter voltage with the BC547, the base supply at 2.6 V and the collector supply at 12 V    | 0.716 V   | 716.2 mV    | -0.03 % | 1 %       |
| Voltage across RC with the BC547, the base supply at 2.6 V and the collector supply at 12 V       | 7.77 V    | 7.798 V     | -0.36 % | 2 %       |

#### Voltage regulator characteristics: 7805 and 7812

| Reading                                                                  | Simulated | Closed form | Error     | Tolerance |
| ------------------------------------------------------------------------ | --------- | ----------- | --------- | --------- |
| Output less 5 V with the input at 8 V and the load at 100 Ω              | -0.0014 V | -1.349 mV   | 3.79 %    | 5 %       |
| Output less 5 V with the input at 12 V and the load at 100 Ω             | -0.0007 V | -669.4 µV   | 4.57 %    | 5 %       |
| Output less 5 V with the input at 16 V and the load at 100 Ω             | 0.0000 V  | 10.14 µV    | -100.00 % | 5 %       |
| Output less 5 V with the input at 20 V and the load at 100 Ω             | 0.0007 V  | 689.7 µV    | 1.50 %    | 5 %       |
| Output less 5 V with the input at 10 V and the load at 1000 Ω            | -0.0001 V | -101.7 µV   | -1.67 %   | 5 %       |
| Output less 5 V with the input at 10 V and the load at 100 Ω             | -0.0010 V | -1.009 mV   | -0.91 %   | 5 %       |
| Output less 5 V with the input at 10 V and the load at 15 Ω              | -0.0067 V | -6.715 mV   | -0.23 %   | 5 %       |
| Current into the regulator with the input at 10 V and the load at 15 Ω   | 337.7 mA  | 337.9 mA    | -0.06 %   | 3 %       |
| Output less 5 V with the input at 6.5 V and the load at 100 Ω (dropout)  | -0.577 V  | -549.1 mV   | 5.08 %    | 5 %       |
| Output less 5 V with the input at 6 V and the load at 100 Ω (dropout)    | -1.056 V  | -1.044 V    | 1.17 %    | 5 %       |
| Output less 5 V with the input at 10 V and the load at 1 Ω (a short)     | -5.00 V   | -5 V        | 0.00 %    | 5 %       |
| Output of the 7812 less 12 V with the input at 15 V and the load at 1 kΩ | -0.0015 V | -1.525 mV   | -1.64 %   | 5 %       |

#### Op-amp inverting amplifier: gain, bandwidth and offset

| Reading                                                                                        | Simulated | Closed form | Error   | Tolerance |
| ---------------------------------------------------------------------------------------------- | --------- | ----------- | ------- | --------- |
| Output with the input at 0.2 V and the gain at −10                                             | -1.988 V  | -1.988 V    | -0.01 % | 2 %       |
| Output with the input at 0.5 V and the gain at −10                                             | -4.99 V   | -4.988 V    | 0.04 %  | 2 %       |
| Output with the input at 1.2 V: more than the supply can give                                  | -7.60 V   | -7.5 V      | 1.33 %  | 3 %       |
| Gain of the amplifier at 1 kHz                                                                 | 9.998     | 9.999       | -0.01 % | 3 %       |
| Phase of the output against the input at 1 kHz                                                 | 179.4 °   | 179.4 °     | -0.01 % | 3         |
| Gain of the amplifier at 90.9 kHz, where the gain-bandwidth product says it has fallen by 3 dB | 7.022     | 7.071       | -0.70 % | 4 %       |
| Phase of the output against the input at 90.9 kHz                                              | 134.5 °   | 135 °       | -0.36 % | 4         |
| Output with the input at 0 V and the gain at −100                                              | 0.1080 V  | 108 mV      | -0.00 % | 5 %       |

#### Op-amp non-inverting amplifier and follower: gain, bandwidth and slew rate

| Reading                                                             | Simulated | Closed form | Error   | Tolerance |
| ------------------------------------------------------------------- | --------- | ----------- | ------- | --------- |
| Output with the input at 0.2 V and the gain at 11                   | 2.212 V   | 2.212 V     | 0.02 %  | 2 %       |
| Gain of the amplifier at 1 kHz                                      | 11        | 11          | -0.01 % | 3 %       |
| Phase of the output against the input at 1 kHz                      | -639.8 m° | -630.2 m°   | -1.53 % | 3         |
| Gain of the amplifier at 90.9 kHz, where it has fallen by 3 dB      | 7.724     | 7.778       | -0.70 % | 4 %       |
| Phase of the output against the input at 90.9 kHz                   | -45.44 °  | -45 °       | -0.98 % | 4         |
| Gain of the follower at 1 kHz                                       | 1         | 1           | -0.00 % | 2 %       |
| Gain of the follower at 1 MHz, the gain-bandwidth product           | 706.7 m   | 707.1 m     | -0.06 % | 5 %       |
| Rise time of the follower’s output for a step of 8 V (10 % to 90 %) | 12.5 µs   | 12.8 µs     | -2.35 % | 10 %      |

#### Op-amp integrator

| Reading                                                                           | Simulated | Closed form | Error   | Tolerance |
| --------------------------------------------------------------------------------- | --------- | ----------- | ------- | --------- |
| Gain of the integrator at 1 kHz                                                   | 1.585     | 1.585       | -0.01 % | 4 %       |
| Phase of the output against the input at 1 kHz                                    | 94.07 °   | 94.07 °     | -0.00 % | 4         |
| Gain of the integrator at 10 kHz                                                  | 159 m     | 158.9 m     | 0.05 %  | 5 %       |
| Peak to peak of the output for a square wave of 0.5 V at 1 kHz                    | 2.445 V   | 2.489 V     | -1.76 % | 5 %       |
| Output with a DC input of 0.1 V (the feedback resistor limits the DC gain to −22) | -2.161 V  | -2.161 V    | -0.02 % | 3 %       |

#### Op-amp differentiator

| Reading                                                          | Simulated | Closed form | Error   | Tolerance |
| ---------------------------------------------------------------- | --------- | ----------- | ------- | --------- |
| Gain of the differentiator at 1 kHz                              | 627.5 m   | 627.5 m     | 0.01 %  | 4 %       |
| Phase of the output against the input at 1 kHz                   | -93.65 °  | -93.66 °    | 0.00 %  | 4         |
| Gain of the differentiator at 10 kHz                             | 5.569     | 5.567       | 0.04 %  | 5 %       |
| Phase of the output against the input at 10 kHz                  | -124.5 °  | -124.4 °    | -0.03 % | 4         |
| Gain at 100 kHz, where R2 has stopped the rise                   | 7.166     | 7.222       | -0.77 % | 7 %       |
| Peak to peak of the output for a triangle wave of 0.5 V at 1 kHz | 400 mV    | 400 mV      | -0.01 % | 6 %       |

#### Common-emitter amplifier: bias, load line and gain

| Reading                                                          | Simulated | Closed form | Error   | Tolerance |
| ---------------------------------------------------------------- | --------- | ----------- | ------- | --------- |
| Voltage at the base                                              | 1.979 V   | 1.996 V     | -0.83 % | 3 %       |
| Voltage at the emitter                                           | 1.289 V   | 1.305 V     | -1.24 % | 3 %       |
| Voltage at the collector                                         | 5.99 V    | 5.92 V      | 1.19 %  | 3 %       |
| Gain from the base to the load at 10 kHz, emitter bypassed       | 181.3     | 184         | -1.48 % | 5 %       |
| Phase of the output against the base at 10 kHz, emitter bypassed | -177.3 °  | -179.1 °    | 0.98 %  | 5         |
| Gain at 1 kHz, emitter bypassed                                  | 178.8     | 181.5       | -1.50 % | 5 %       |
| Gain at 10 kHz with the bypass capacitor taken off               | 3.731     | 3.738       | -0.20 % | 5 %       |
| Phase at 10 kHz with the bypass capacitor taken off              | 179.9 °   | 180 °       | -0.04 % | 5         |

## 7. Device references

The model figures are held to published envelopes in `lab-core/src/datasheet.reference.test.ts`. The figures were entered from memory of the data sheets and not re-read from them; the header of that suite says so, and each test says where the envelope is from.

| Device            | Figure                          | Envelope in the data sheet      | Model          |
| ----------------- | ------------------------------- | ------------------------------- | -------------- |
| LM741 (TI)        | Input offset voltage            | at most 6 mV                    | 1 mV           |
|                   | Input bias current              | at most 500 nA                  | 80 nA          |
|                   | Input offset current            | at most 200 nA                  | 20 nA          |
|                   | Slew rate                       | 0.3 to 0.7 V/us (typical)       | 0.5 V/us       |
|                   | Short-circuit current           | 10 mA to 40 mA                  | 25 mA          |
| LM358, LM324 (TI) | Input offset voltage            | at most 7 mV                    | 2 mV           |
|                   | Input bias current              | at most 250 nA, out of the pins | 45 nA, out     |
|                   | Input offset current            | at most 50 nA                   | 5 nA           |
|                   | Slew rate                       | 0.2 to 0.5 V/us                 | 0.3 V/us       |
|                   | Output source current           | 20 mA to 60 mA                  | 40 mA          |
| 7805 (onsemi)     | Line regulation, 7 V to 25 V    | at most 100 mV                  | 3 mV           |
|                   | Ripple rejection                | at least 62 dB                  | 75 dB          |
|                   | Current limit                   | 1.5 A to 2.5 A                  | 2.2 A          |
|                   | R theta JA, TO-220              | 50 to 80 K/W                    | 65 K/W         |
| 7812 (onsemi)     | Line regulation, 14.5 V to 30 V | at most 120 mV                  | 4 mV           |
| LM317 (TI)        | Reference voltage               | 1.2 V to 1.3 V                  | 1.25 V         |
|                   | Adjust pin current              | at most 100 uA                  | 50 uA          |
|                   | Line regulation                 | at most 0.04 % a volt           | 0.008 % a volt |
|                   | Current limit                   | at least 1.5 A                  | 2.2 A          |

The diode forward drops (1N4148, 1N4007), the Zener knee and the transistor gains were held to the data sheets in Phase 2 (`datasheet.reference.test.ts`, 31 tests in all).

## 8. The frequency response tab

`frequencyResponse(doc, { input, output })` takes two voltage probes of the bench (the ids of the waveform study: `FG1:supply`, `R5:across`), runs the engine's AC sweep of the generator's source twice, once with each probe as the output, and divides. The unit of the input is therefore whatever the generator drives, including its 50 ohm, and a response is taken across a part to keep the generator's output impedance out of it. In the application it is the **Frequency response** tab: the input and the output, the range of the sweep, the gain in decibels and the phase on a logarithmic frequency axis, and a table of the passband gain, the upper and lower -3 dB frequencies, the bandwidth, the gain-bandwidth product (the passband gain times the upper cutoff), the peaking and the roll-off in decibels a decade. It is solved on the page after a pause of 0.4 s from the last change of the circuit, 20 points a decade between 10 Hz and 10 MHz by default. For the gain-11 amplifier on an LM741 it gives the corner at GBW / 11 = 91 kHz and a product of 1 MHz, both to 6 percent of the closed form.

## 9. Tests

| File                                            | What                                                                                                                                                                                                        |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lab-core/src/analog/analog.test.ts` (16)       | The closed forms: Lambert W, Kirchhoff at the bias point, textbook gains, the filters, the regulators.                                                                                                      |
| `lab-core/src/analogBench.test.ts` (11)         | Offset and bias, compensation, the current limit, the slew rate, the frequency response of two amplifiers, the 7805 and 7812, dropout, the current limit and thermal shutdown, the LM317.                   |
| `lab-core/src/analogCircuits.test.ts` (12)      | Summing, difference (and its common-mode rejection), the comparator, the first-order and Sallen-Key filters, the clipper, the clamper, an LED, a PNP stage, the emitter follower and the common-base stage. |
| `lab-core/src/datasheet.reference.test.ts` (31) | Six new tests: the figures of section 7.                                                                                                                                                                    |
| `lab-core/src/scope.test.ts`                    | The start of a time solve from its settled state: a time constant of ten periods, and a capacitor with a loose lead.                                                                                        |
| `lab-core/src/simulate.test.ts`                 | A supply set to 0 V across a small resistance is not a short circuit.                                                                                                                                       |
| `lab-experiments/src/contract.test.ts`          | Each of the 34 experiments is finished by its scripted solution with every reading inside its tolerance; names, the tables (closed forms in a formula), the connection comparison.                          |
| `apps/web/.../ResponsePanel.test.tsx`           | The tab: the empty bench, the sweep of the RC filter of the experiments (cutoff near 1.6 kHz), the range that is backwards.                                                                                 |
| `e2e/tests/virtual-lab-experiments.spec.ts`     | Every experiment, including the ten new ones, built through the page with its scripted solution, to the end; axe on the pages of three of them.                                                             |

## 10. Limits

- The op-amp's output current is taken from the negative supply pin in the model, so the supply current of the negative rail includes the load current of the positive swing.
- The slew limit exists only in a time solve (the scope, the waveform study), not in the DC or the phasor solve. The frequency-response tab shows the small-signal response and not the slew-limited one.
- No common-mode rejection ratio, no power-supply rejection, no input capacitance, no noise, no temperature drift of the offset. The common-mode test in `analogCircuits.test.ts` shows the rejection that matched resistors give.
- The swing of the output depends on the drive by a tenth of a volt or so (the clamp is a diode).
- The regulator's thermal model is a junction in free air at 65 K/W: no heat sink, no thermal time constant (the shutdown is immediate), no foldback; the shutdown is held until the circuit changes. The LM317 minimum load current and the temperature coefficient of the reference are not modelled. The dropout is 2 V for the fixed regulators.
- The bipolar models have no junction or diffusion capacitance, so the amplifier's response does not roll off at the transistor's transition frequency; the common-emitter experiment is read at 10 kHz and 1 kHz, where that makes no difference. The base-emitter junction is nonlinear: at 2 mV in, the distortion of the common-emitter output moves the measured gain by under 1 percent, and a larger signal reads low.
- The multimeter and scope load the circuit (section 2). The expected values do not include them. The diode reverse-leakage reading includes the 1 gigaohm of the meter on its 400 mV range, which the closed form does.
- The Zener diode's knee is the engine's, with the series resistance of 1 ohm in the forward direction; temperature coefficients are not modelled.
- The PNP transistor, the common-collector and common-base stages, the summing and difference amplifiers, the comparator, the Schmitt trigger, the active filters, the clipper, the clamper and the LED are tested on the bench against closed forms, and are not experiments of their own.
- The device figures are entered from memory of the data sheets (section 7).
- A 7805 shuts down above 1.9 W: the regulator experiment uses 8 V in for its load test, not 10 V.
- The end-to-end test of the ten experiments adds to the run time of the browser job (each op-amp experiment solves the bench at every step).

## 11. Commands

```bash
# The closed forms, the bench tests and the data sheet figures
pnpm --filter @eee/lab-core test
# The ten experiments through their scripted solutions, and the contract
pnpm --filter @eee/lab-experiments test
# The frequency-response tab
pnpm --filter @eee/web test
# All experiments through the browser (the stack on :8080)
pnpm --filter @eee/e2e test -- virtual-lab-experiments
```

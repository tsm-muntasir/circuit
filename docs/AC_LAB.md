# AC laboratory and waveform simulation

Phase 6 of the engineering plan. The Virtual Lab can now build and measure circuits that vary in time: the alternating voltage and its measures, RC, RL and RLC circuits, and the half-wave, full-wave (centre tap) and bridge rectifiers with a capacitor filter. Eight experiments use them, a waveform study shows the voltage across and the current through the parts of any bench, and every number the experiments expect is a closed form that does not call the simulator.

## 1. What was built

| Part                          | Where                                                    | What                                                                                                                                                                                                                                                                                                               |
| ----------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Mains supply                  | `lab-core` `ac/mains.ts`, `components/defs.ts`           | An isolated instrument with live and neutral sockets: 230 V or 120 V RMS, 50 or 60 Hz, behind 0.5 ohm, on or off. It is not tied to the chassis. In a DC solve it is 0 V.                                                                                                                                          |
| Transformer with a centre tap | `components/models.ts` `transformerCtElements`           | `transformer-ct`: P1, P2, S1, CT, S2. Each half of the secondary is coupled to its own copy of the primary (two `coupled_inductors`, each of twice the primary inductance, in parallel), so that S1 and S2 are 180 degrees apart about CT. 230 V to 12-0-12 V, coupling 0.995, 60 ohm primary, 3 ohm in each half. |
| Closed forms                  | `lab-core` `ac/formulas.ts`, `ac/rectifier.ts`           | Waveform measures, reactances, RC/RL/RLC series and parallel, transfer functions, resonance, power, rectifier output and PIV, capacitor filter ripple, RC filter, a saw-tooth through an RC section, the transformer.                                                                                              |
| Measures of a record          | `lab-core` `ac/measure.ts`                               | Mean, RMS, AC RMS, peak to peak, the Fourier component at a frequency, phase between two records, crossing frequency, ripple, power, peak inverse voltage. Exact for piecewise linear samples.                                                                                                                     |
| Waveform study                | `lab-core` `waveforms.ts`, web `WaveformsPanel.tsx`      | Transient solve of the bench as wired; the traces are the engine's samples and the numbers are measured from them. A tab of the bottom panel, worked out in a worker of its own.                                                                                                                                   |
| Experiments                   | `lab-experiments` `experiments/*`                        | Eight, listed in section 4.                                                                                                                                                                                                                                                                                        |
| Solver work                   | `circuit-engine` `transient.ts`, `lab-core` `dynamic.ts` | Section 3.                                                                                                                                                                                                                                                                                                         |

## 2. How an AC reading is checked

An experiment says what the reading should be as an expression in the functions of `acFns.ts` (`rclow('gain', R, C, f, source)`, `rect('bridge', 'dc', Vm, Vd)`, `cap('ripple', peak, R, C, f)`, ...). Those call `lab-core/ac`, which does not import the engine, the bench or the netlist. The reading comes from the bench: a scope measurement of the waveform on its screen, or the multimeter. Nothing is accepted because the simulator agrees with itself.

Two further checks hold the closed forms to the engine, and neither shares code with the other:

- `lab-experiments/src/acExperiments.test.ts` solves the circuit that each of RC, RL and RLC draws with the engine's phasor solver (`solveAC`) and compares the gain and phase with the closed form of each task: 17 comparisons, to 1e-6 in gain and 1e-4 degrees.
- `lab-core/src/ac/ac.test.ts` and `lab-experiments/src/experiments.test.ts` hold the closed forms to arithmetic done in the test with `Math` only (textbook equations written out), and `lab-core/src/acBench.test.ts` builds series RL and parallel RLC circuits on the bench and compares the measured current, phase, real, reactive and apparent power and power factor with `1/Z`.

The experiments evaluate scope measurements (`max`, `min`, `mean`, `rms`, `vpp`, `frequency`, gain and phase between two channels), not only multimeter readings. The scope has to be set so that the reading means something: the contract test fails a task whose time base does not show two whole periods and forty samples in each.

The reference of these experiments is the connections only (`reference: 'topology'`): the diagram is compared with the bench by terminal identity, and no DC solution is taken from it.

## 3. Changes to the solvers

- **Steady-state start.** A circuit with a source that varies and a part with memory is run for 12 periods of its slowest source on a grid of 100 steps a period before the window begins, and the window starts from that state (`warmStart`). A rectifier with a filter is read when it has settled, not at switch-on. The scope has a setting for it, `Circuit at the start`: settled (default) or just switched on.
- **Transient robustness** (`transient.ts`). A time solve that does not converge is retried with larger leaks to ground; a step that does not converge is split into 16 backward-Euler steps, to a depth of two; the Newton tolerances are 1e-9 relative and 1 microvolt. An initial conflict check allows for the rise of an inductor's current from rest. `coupled_inductors` takes `initialCurrent1` and `initialCurrent2`, and the second winding's current is exposed as `id:2`.
- **Isolation.** A transformer's primary and secondary are joined by 10 kilohm in a time solve (1 gigaohm in DC), and the chassis is tied to P2 through 10 kilohm when it is plugged, so that a floating secondary behind diodes has a reference and Newton converges. The 1 gigaohm alone never settles a rectifier.
- **Time grid.** `planGrid` takes the input resistances of the instruments out before it looks for time constants, which removed a 10 ns time constant that made the scope refuse a series RLC.
- **Meters.** A multimeter on DC volts reads the mean, and on AC volts the RMS of the AC part, of a rectifier output, from a transient solve (`chooseMethod` returns `transient` for an island with a device that is not linear).
- **Cost.** The solution of a bench is cached by `electricalKey` in the experiment checks (recording a reading does not change what is solved). The contract test of 24 experiments went from 146 s to 19 s.

## 4. The experiments

All are in the group "AC circuits and rectifiers". Each has an objective, theory, circuit diagram, parts and instruments, steps, tasks, observation tables, expected observations, equations, analysis of results and viva questions with answers.

| #   | Experiment                       | Measured                                                                                           | Instruments                  |
| --- | -------------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------- |
| 1   | Measuring an AC voltage          | Peak, peak to peak, RMS, frequency, period of sine, square and triangle waves; form factors        | Generator, scope, multimeter |
| 2   | RC circuit behaviour             | Gain and phase at 500, 1500 and 5000 Hz; cut-off from a gain                                       | Generator, scope             |
| 3   | RL circuit behaviour             | Gain and phase at 300, 1600 and 5000 Hz; cut-off from a gain                                       | Generator, scope             |
| 4   | RLC resonance                    | Resonant frequency found by sweeping, gain at resonance (Q), gain and phase below and above        | Generator, scope             |
| 5   | Half-wave rectifier              | Secondary peak, PIV, output peak, DC, RMS, ripple, frequency; ripple factor and efficiency         | Mains, scope                 |
| 6   | Full-wave rectifier (centre tap) | Same, at 100 Hz, PIV as two readings added                                                         | Mains, scope                 |
| 7   | Bridge rectifier                 | Same, with a second multimeter on the secondary and one for the DC value, PIV on channel 2         | Mains, scope, 2 multimeters  |
| 8   | Bridge with a capacitor filter   | Ripple (pp, RMS, frequency), DC, peak, then the RC stage; rule of thumb I/(fC) against the reading | Mains, scope                 |

The scope has one ground for both channels, as a real one has, so the experiments say so: a voltage across a diode is worked out from two readings taken from the same ground, not read.

## 5. Closed forms used

Angular frequency w = 2 pi f. Reactances X_L = w L, X_C = 1 / (w C).

- Sine: V_rms = V_p / sqrt 2, V_pp = 2 V_p. Square: V_rms = V_p. Triangle: V_rms = V_p / sqrt 3. Phase from a delay: phi = 360 f dt.
- RC low pass: |H| = 1 / sqrt(1 + (w R C)^2), phase = -atan(w R C), f_c = 1 / (2 pi R C). RL high pass: |H| = w L / sqrt(R^2 + (w L)^2), phase = atan(R / w L).
- Series RLC: f_0 = 1 / (2 pi sqrt(L C)), Q = sqrt(L / C) / R. Gain across C: |H| = X_C / |R + j(X_L - X_C)|. Parallel: 1/Z = 1/R + 1/(j w L) + j w C.
- Power: P = V I cos(phi), Q = V I sin(phi), S = V I, power factor cos(phi). Correction capacitance C = P (tan phi_1 - tan phi_2) / (w V^2).
- Rectifier with a constant drop V_D in the path (one diode for half-wave and centre tap, two for the bridge), alpha = asin(V_D / V_m): V_dc = (1 / 2 pi) [2 V_m cos alpha - V_D (pi - 2 alpha)] for one pulse a cycle, twice that for two; the mean square is integrated the same way (`ac/rectifier.ts`). With no drop: half-wave V_dc = V_m / pi, V_rms = V_m / 2, ripple factor 1.211, efficiency 40.6 %; full-wave V_dc = 2 V_m / pi, V_rms = V_m / sqrt 2, ripple factor 0.483, efficiency 81.1 %.
- PIV: half-wave V_m; centre tap 2 V_m - V_D; bridge V_m - V_D; half-wave with a capacitor 2 V_m - V_D.
- Capacitor filter: V_r = V_peak (1 - exp(-(T - t_c) / R C)) with the conduction time t_c from the iteration in `capacitorFilter`; V_dc = V_peak - V_r / 2; V_ac,rms = V_r / (2 sqrt 3). The rule of thumb is V_r = I / (f C).
- RC section behind the reservoir: the ripple as a saw-tooth through a first order low pass of gain g = R_L / (R_s + R_L) and time constant (R_s || R_L) C_2, in closed form in `sawtoothThroughRc`; for T << tau it is g V_r T / (8 tau).
- Transformer: V_open = k V_1 / n; the loaded output drops by I (R_s + R_p / n^2). The experiments use the open-circuit peak, and a diode drop of 0.5 V (the bench 1N4007 drops 0.46 V at 16 mA).

## 6. Accuracy: simulated against closed form

Each table is the finished experiment as `readings` prints it. The error is (simulated - closed form) / closed form. Phases are in degrees, with absolute tolerances.

#### Measuring an AC voltage

| Reading                                 | Simulated | Closed form | Error   | Tolerance |
| --------------------------------------- | --------- | ----------- | ------- | --------- |
| Peak of the sine wave                   | 1.905 V   | 1.905 V     | -0.00 % | 3 %       |
| Peak-to-peak of the sine wave           | 3.809 V   | 3.809 V     | -0.00 % | 3 %       |
| Frequency of the sine wave              | 1 kHz     | 1 kHz       | 0.00 %  | 1 %       |
| Period of the sine wave                 | 1 ms      | 1 ms        | -0.00 % | 1 %       |
| RMS of the sine wave, by the scope      | 1.346 V   | 1.347 V     | -0.03 % | 3 %       |
| RMS of the sine wave, by the multimeter | 1.347 V   | 1.347 V     | 0.01 %  | 3 %       |
| Peak of the square wave                 | 1.905 V   | 1.905 V     | -0.00 % | 3 %       |
| RMS of the square wave                  | 1.879 V   | 1.905 V     | -1.34 % | 3 %       |
| Peak of the triangle wave               | 1.905 V   | 1.905 V     | 0.00 %  | 3 %       |
| RMS of the triangle wave                | 1.1 V     | 1.1 V       | -0.00 % | 3 %       |

#### RC circuit behaviour

| Reading                        | Simulated | Closed form | Error   | Tolerance |
| ------------------------------ | --------- | ----------- | ------- | --------- |
| Gain of the circuit at 500 Hz  | 953.1 m   | 954 m       | -0.10 % | 3 %       |
| Phase of the output at 500 Hz  | -17.43 °  | -17.44 °    | 0.08 %  | 2°        |
| Gain of the circuit at 1500 Hz | 727.3 m   | 727.7 m     | -0.06 % | 3 %       |
| Phase of the output at 1500 Hz | -43.28 °  | -43.3 °     | 0.05 %  | 2°        |
| Gain of the circuit at 5000 Hz | 303.2 m   | 303.3 m     | -0.03 % | 3 %       |
| Phase of the output at 5000 Hz | -72.32 °  | -72.34 °    | 0.03 %  | 2°        |

#### RL circuit behaviour

| Reading                              | Simulated | Closed form | Error   | Tolerance |
| ------------------------------------ | --------- | ----------- | ------- | --------- |
| Gain across the inductor at 300 Hz   | 185.2 m   | 185.2 m     | -0.00 % | 3 %       |
| Phase across the inductor at 300 Hz  | 79.31 °   | 79.33 °     | -0.01 % | 2°        |
| Gain across the inductor at 1600 Hz  | 708.7 m   | 709 m       | -0.03 % | 3 %       |
| Phase across the inductor at 1600 Hz | 44.82 °   | 44.85 °     | -0.07 % | 2°        |
| Gain across the inductor at 5000 Hz  | 952.1 m   | 952.9 m     | -0.08 % | 3 %       |
| Phase across the inductor at 5000 Hz | 17.61 °   | 17.66 °     | -0.24 % | 2°        |

#### RLC resonance

| Reading                                                    | Simulated | Closed form | Error   | Tolerance |
| ---------------------------------------------------------- | --------- | ----------- | ------- | --------- |
| The resonant frequency found by tuning                     | 5.033 kHz | 5.033 kHz   | 0.00 %  | 2 %       |
| Gain across the capacitor at resonance                     | 6.713     | 6.728       | -0.23 % | 5 %       |
| Gain across the capacitor at half the resonant frequency   | 1.327     | 1.327       | -0.00 % | 4 %       |
| Phase across the capacitor at half the resonant frequency  | -5.669 °  | -5.657 °    | -0.21 % | 3°        |
| Gain across the capacitor at twice the resonant frequency  | 331.9 m   | 331.7 m     | 0.07 %  | 4 %       |
| Phase across the capacitor at twice the resonant frequency | -174.2 °  | -174.3 °    | 0.06 %  | 3°        |

#### Half-wave rectifier

| Reading                                                             | Simulated | Closed form | Error   | Tolerance |
| ------------------------------------------------------------------- | --------- | ----------- | ------- | --------- |
| Peak of the secondary of the transformer                            | 16.8 V    | 16.86 V     | -0.32 % | 3 %       |
| Peak inverse voltage across D1 (the negative peak of the secondary) | -16.85 V  | 16.86 V     | -0.02 % | 3 %       |
| Peak of the output                                                  | 16.34 V   | 16.36 V     | -0.08 % | 4 %       |
| DC value of the output (the mean)                                   | 5.134 V   | 5.118 V     | 0.32 %  | 5 %       |
| RMS value of the whole output                                       | 8.117 V   | 8.111 V     | 0.07 %  | 5 %       |
| Frequency of the output                                             | 50 Hz     | 50 Hz       | -0.00 % | 1 %       |
| RMS value of the AC part of the output (the ripple)                 | 6.018 V   | 6.293 V     | -4.37 % | 8 %       |

#### Full-wave rectifier with a centre-tap transformer

| Reading                                                       | Simulated | Closed form | Error   | Tolerance |
| ------------------------------------------------------------- | --------- | ----------- | ------- | --------- |
| Peak of one half of the secondary (S1 against the centre tap) | 16.8 V    | 16.86 V     | -0.32 % | 3 %       |
| Negative peak of that half of the secondary                   | -16.85 V  | 16.86 V     | -0.03 % | 3 %       |
| Peak of the output                                            | 16.34 V   | 16.36 V     | -0.09 % | 4 %       |
| DC value of the output (the mean)                             | 10.27 V   | 10.24 V     | 0.31 %  | 5 %       |
| RMS value of the whole output                                 | 11.48 V   | 11.47 V     | 0.06 %  | 5 %       |
| Frequency of the output                                       | 100 Hz    | 100 Hz      | 0.00 %  | 1 %       |
| RMS value of the AC part of the output (the ripple)           | 5.061 V   | 5.178 V     | -2.26 % | 4 %       |

#### Bridge rectifier

| Reading                                                                  | Simulated | Closed form | Error   | Tolerance |
| ------------------------------------------------------------------------ | --------- | ----------- | ------- | --------- |
| RMS voltage of the secondary of the transformer (multimeter 2, AC volts) | 11.88 V   | 11.92 V     | -0.33 % | 3 %       |
| Peak of the output                                                       | 15.89 V   | 15.86 V     | 0.19 %  | 4 %       |
| DC value of the output (the mean)                                        | 9.845 V   | 9.75 V      | 0.98 %  | 5 %       |
| RMS value of the whole output                                            | 11.08 V   | 11.03 V     | 0.49 %  | 5 %       |
| Frequency of the output                                                  | 100 Hz    | 100 Hz      | -0.00 % | 1 %       |
| RMS value of the AC part of the output (the ripple)                      | 5.016 V   | 5.151 V     | -2.61 % | 4 %       |
| DC value of the output on the multimeter (DC volts)                      | 9.85 V    | 9.75 V      | 1.03 %  | 5 %       |
| Peak inverse voltage of a diode (channel 2 on AC1, against the minus)    | 16.35 V   | 16.36 V     | -0.07 % | 4 %       |

#### Bridge rectifier with a capacitor filter

| Reading                                                   | Simulated | Closed form | Error    | Tolerance |
| --------------------------------------------------------- | --------- | ----------- | -------- | --------- |
| DC value of the output of the bridge, with no capacitor   | 9.855 V   | 9.75 V      | 1.07 %   | 5 %       |
| RMS value of the AC part of the output, with no capacitor | 5.018 V   | 5.151 V     | -2.58 %  | 6 %       |
| Peak of the output with C1                                | 15.49 V   | 15.86 V     | -2.31 %  | 4 %       |
| DC value of the output with C1                            | 15.36 V   | 15.71 V     | -2.22 %  | 4 %       |
| Ripple voltage with C1 (peak to peak)                     | 244.6 mV  | 285.5 mV    | -14.34 % | 20 %      |
| RMS value of the ripple with C1                           | 73.68 mV  | 82.43 mV    | -10.61 % | 15 %      |
| Frequency of the ripple                                   | 100 Hz    | 100 Hz      | 0.01 %   | 2 %       |
| DC value of the output after the RC filter                | 13.96 V   | 14.29 V     | -2.25 %  | 4 %       |
| Ripple voltage after the RC filter (peak to peak)         | 31.93 mV  | 35.11 mV    | -9.06 %  | 15 %      |
| RMS value of the ripple after the RC filter               | 10.31 mV  | 10.49 mV    | -1.70 %  | 10 %      |

Where the simulation is lower than the closed form, it is for a reason that the closed form leaves out, and it was checked, not assumed:

- **Rectifier outputs** (peak, DC, RMS) are within 1.1 percent, and the secondary within 0.4: the diode drops a little more at the peak of its current than at its start, and the windings drop a little of the peak.
- **The AC part of a rectifier output** reads low through a scope in AC coupling, 4.4 percent for the half-wave circuit (6.02 V against 6.29 V) and 2.3 to 2.6 percent for the others: the coupling capacitor has its corner at about 16 Hz, which takes a little of the 50 Hz component more than the 100 Hz one.
- **Ripple with the capacitor** is 14 percent under the formula, and the peak 2.3 percent. The formula takes a source of no resistance; the winding resistance (3 ohm and 60 ohm / 19.2^2) and the diodes lengthen the time that the diodes conduct and shorten the discharge. With the winding resistances cut by ten, the same bench read the ripple 6.4 percent low and the peak 0.4 percent low. The tolerance of 20 percent is for that.
- **The RC section** reads 9 percent low on the pp ripple (32 mV against 35 mV). That is the 14 percent of the reservoir's ripple carried through, less about 5 percent: the saw-tooth of the closed form has a ramp and a jump, and the simulated one a steeper rise than its fall.

## 7. The waveform study

`studyBench(doc)` lists a probe for every part with two wired terminals (voltage across, and current through a resistor, capacitor, inductor, diode), for the primary and secondary windings of a transformer (and the two halves of a centre tap), the input and output of a bridge, and the voltage and current of a mains supply or generator. It solves the islands that the probes are on, in time, on a common grid, over 4 periods of the slowest source (fewer, down to 2, when the fastest source needs too many steps), and measures each trace over whole periods. In the application: the **Waveforms** tab, a strip for each chosen trace (up to four), a table of maximum, minimum, peak to peak, mean, RMS, RMS of the AC part, ripple factor, frequency and peak inverse voltage, the phase and amplitude ratio between any two traces, and the real, reactive and apparent power and power factor for a voltage and a current trace.

`lab-experiments/src/waveforms.test.ts` holds the traces of the finished benches to laws that no model needs to know: Kirchhoff's voltage law at every sample of a half-wave loop (to 5 mV), the current law on the means, energy in = energy out (mains power = load + diode + copper losses, to 2 percent), no mean current in a capacitor, the charge it gives the load over C equals the ripple it shows (6 percent), two halves of a centre tap 180 degrees apart and equal.

## 8. Tests

| File                                             | What                                                                                                                                                                    |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lab-core/src/ac/ac.test.ts` (42)                | Every closed form against hand-worked values and limits; measures of synthetic records.                                                                                 |
| `lab-core/src/acBench.test.ts` (7)               | Series RL and parallel RLC built on the bench: current, phase, power, power factor, resonance.                                                                          |
| `lab-core/src/meters/e2eBenches.test.ts`         | The benches of the browser spec, regenerated after the solver changes.                                                                                                  |
| `lab-experiments/src/contract.test.ts`           | Each of the 24 experiments is finished by its scripted solution with every reading inside its tolerance; names, tables, the connection comparison.                      |
| `lab-experiments/src/acExperiments.test.ts` (25) | Closed forms against `solveAC`; wrong circuits: bypassed diode, a missing diode of a centre tap, a bridge with one AC pin, a small filter capacitor, a supply left off. |
| `lab-experiments/src/experiments.test.ts`        | The AC results against `Math` arithmetic.                                                                                                                               |
| `lab-experiments/src/waveforms.test.ts` (7)      | The waveform study against the closed forms and the laws above.                                                                                                         |
| `apps/web/.../experiments.test.tsx`              | The symbols for a capacitor, an inductor, an AC source and coupled windings; the Waveforms tab.                                                                         |
| `e2e/tests/virtual-lab-experiments.spec.ts`      | Every experiment, including the eight new ones, built through the page with its scripted solution, to the end; axe on the pages of three of them.                       |

## 9. Limits

- A diode in the closed forms drops a constant 0.5 V; the simulated one follows its exponential. The difference is in the tolerances.
- Mains and transformer have no saturation, no core loss and no magnetising non-linearity. The two halves of a centre-tap secondary are not coupled to each other, only each to its own primary copy.
- The isolation between the windings is 10 kilohm in a time solve, which a real transformer does not have; it is there so that a floating secondary has a reference.
- The scope starts from the steady state by default; a reading of a switch-on needs `Just switched on`. A circuit that never settles in 12 periods (a high-Q one run near resonance) is not at its steady state when the window begins.
- The DC multimeter reads the mean of a rectifier by a time solve, which is slower than the phasor solve: about 0.3 to 1.5 seconds for a bench with a bridge.
- The waveform study draws up to four traces, over 4 periods of the slowest source, and refuses a bench whose sources differ in frequency by more than about 30 times. It does not draw the power against time.
- Phase and gain between two traces are those of the component at the slowest source's frequency; a rectified wave at 100 Hz has a component at 50 Hz only if its two halves differ.
- The experiments take the transformer at its open-circuit voltage, and the closed forms ignore the drop of the windings in a load; the full-wave and bridge tolerances (3 to 5 percent) are for it.
- Not built: parallel resonance and power factor correction as experiments (the closed forms and a bench test exist), a three-phase supply, a Zener or regulator after the filter in the AC laboratory (the 7805 experiment is DC).

## 10. Commands

```bash
# Closed forms and the bench tests
pnpm --filter @eee/lab-core test
pnpm --filter @eee/lab-experiments test
# The waveform tab and the experiment pages
pnpm --filter @eee/web test
# All experiments through the browser (the stack on :8080)
pnpm --filter @eee/e2e test -- virtual-lab-experiments
```

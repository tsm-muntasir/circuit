# Phase 5: AC and Transient Analysis. Decisions and Verification

Phase 5 adds phasor (AC) analysis, frequency sweeps and time-domain (transient) analysis to the engine, the API and the web analysis panel. The engine part was verified in the sandbox. The API, schema and web parts can only be run by GitHub Actions (the sandbox has no package registry), and they passed there.

## Objectives

Solve linear circuits driven by sinusoids and by switched-on sources, show the results as phasors, Bode plots and waveforms, and keep the rule of earlier phases: **a result is called verified only if it passed checks that recompute something from the answer.**

## What was built (`packages/circuit-engine`)

| Module                      | Contents                                                                                                                                                                                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `linalg/complexSolve`       | Complex dense solves, built on the real LU of Phase 4 (see "Complex solves" below)                                                                                                                                                                           |
| `mna/linear`                | One MNA assembler with complex coefficients for AC and transient. A `ReactivePolicy` supplies what capacitors, inductors, coupled inductors and sources do. Adds the **ideal transformer**                                                                   |
| `structure/ac`              | Structure checks for AC and transient: unsupported parts, floating networks (a transformer or coupled pair does not connect its two sides), current sources with nowhere to go, loops of voltage sources. No "no DC path" error: a capacitor is a connection |
| `analysis/ac`               | `solveAC`: peak phasors for every node and element, average power P, reactive power Q, apparent power and power factor per element, totals, verification                                                                                                     |
| `analysis/acSweep`          | `solveACSweep`: gain, phase (wrapped and unwrapped), peak, −3 dB frequencies, bandwidth                                                                                                                                                                      |
| `analysis/transient`        | `solveTransient`: trapezoidal integration of companion models, three initial-state modes, step doubling error estimate, energy check, limits                                                                                                                 |
| `analysis/transientSuggest` | `suggestTransientSettings`: stop time and step from the circuit's own time constants and AC period                                                                                                                                                           |
| `schematic/samples`         | Golden case 9 (series RLC at resonance) and case 11 (RC step) as drawn circuits                                                                                                                                                                              |

New diagnostic code: **`E_MIXED_FREQUENCY`**. A phasor analysis works at one frequency, and phasors of different frequencies cannot be added. The message names the sources at the other frequency.

### Conventions

- **Phasors are peak values**: v(t) = Re{V e^(jωt)}, so |V| is the amplitude and rms is |V|/√2. Angles are from the cosine reference. A source of amplitude A and phase φ has the phasor A∠φ.
- **Sign convention is unchanged**: a terminal current is the current into that terminal, absorbed power is positive, and a source that delivers power has negative P.
- **Complex power** S = ½ Σ V·conj(I) over an element's terminals, so P = Re S and Q = Im S. An inductor has Q > 0, a capacitor Q < 0. The power factor is |P|/|S|; whether the part absorbs or delivers is the sign of P.
- **DC sources are zero in an AC analysis** (a short for a voltage source, an open circuit for a current source), which is superposition for a linear circuit. In a sweep, the AC sources other than the input are switched off, and the result lists which.
- **Transformer**: V₁ = N·V₂ and N·I₁ + I₂ = 0 with N the turns ratio N₁:N₂, both currents into the dotted terminals. It stores nothing and absorbs no power. It is not solved at DC, where a transformer does not pass DC.
- **Coupled inductors**: V₁ = jω(L₁I₁ + M I₂), V₂ = jω(M I₁ + L₂I₂), with M = k√(L₁L₂). A negative k reverses the secondary.

### Complex solves

A complex system (A_r + jA_i)(x_r + jx_i) = b_r + jb_i is the real system of twice the size [[A_r, −A_i],[A_i, A_r]]. The two have the same solution and the same condition number. Reusing the real LU means the power-of-two scaling, partial pivoting, iterative refinement, residual and condition checks of Phase 4 apply unchanged. The cost is about twice that of a native complex LU, which does not matter at the sizes the engine accepts. (The plan was a separate complex LU. The embedding gives the same answers with less new code to verify.)

### How an AC result earns "verified"

Each check recomputes from the solved phasors, not from the matrix that produced them:

1. **Complex KCL** at every node except ground
2. **Every part satisfies its own law**: I = V/R, V = jωL·I, I = jωC·V, source values, the two coupling equations, the transformer ratio and current relation, controlled sources, op-amp inputs
3. **Complex power is conserved**: Σ S = 0, both the average and the reactive part
4. **Residual** of the matrix equations
5. **Condition** of the scaled matrix below 1e12

A frequency sweep runs the full set at **every** frequency, including each refinement point, and reports the worst error per check. A frequency that cannot be solved (the resonance of a lossless LC pair) is named, makes the sweep unverified, and is never skipped silently.

### Frequency sweep

- Response H = output ÷ the input source's phasor, so a 2 V source does not change the gain. Output is a node voltage (against ground or another node) or an element current. The unit (`V/V`, `A/V`, `V/A`, `A/A`) is returned.
- **The peak is refined** by a golden-section search around the best sample. Otherwise a sharp resonance could be measured a few percent low, and the −3 dB level with it.
- **The −3 dB frequencies are solved, not interpolated**: each crossing is bracketed by two samples and then bisected on frequency, solving the circuit at each trial. The level is the largest gain in the swept range divided by √2, which is stated in the result.
- The unwrapped phase removes 360° jumps, so a three-stage filter runs on to −270° and a plot is continuous.
- At most 2000 points.

### Transient analysis

**Method.** Each capacitor and inductor is replaced by its trapezoidal companion model; the MNA matrix has the same entries for every step, so it is factored once. Each step assembles only to get its right-hand side and to check its own residual.

**Start.** The state just after t = 0 is found by solving with capacitor voltages and inductor currents held at their initial values. Capacitor currents and inductor voltages come out of that solve, so the first trapezoidal step is consistent even when a source switches on at t = 0. (A first backward Euler step was tried first. It left an error that decays with the circuit's time constant and was the largest error in the RC case: more than 5e-5 V at h = τ/100, which failed the golden-case tolerance. Starting from the consistent state removed it (1.5e-5 V).)

When that solve is singular, the state is not unique: a capacitor directly across a voltage source has a current that voltages alone do not fix. The engine then takes one backward Euler step a millionth of the time step long. If the circuit then holds the capacitor voltage and inductor current where they were put, the start is consistent and the run goes on. If not, the run stops with `E_INVALID_VALUE` naming the part ("the voltage across C1 is forced to 5 V, not its initial 0 V").

**Initial states.** `zero`: everything empty. `specified`: each capacitor's `initialVoltage` and each inductor's `initialCurrent`. `dc`: the DC operating point with sources at their DC values; the AC part of a source switches on at t = 0.

**Sources.** A DC source is constant. An AC source is `dcOffset + A·cos(2πft + φ)` for t ≥ 0.

**Steps.** The step is adjusted so the stop time is reached after an **even** number of equal steps (so a second run at twice the step lines up). Limits: 200,000 steps, and `steps × unknowns` and `steps × unknowns²` bounds on memory and time. The API allows 20,000 steps (`ANALYSIS_MAX_TRANSIENT_STEPS`) because it runs on the request thread.

**Output.** At most 2000 samples by default (20,000 at most), taken every n-th step and always including the first and last. The checks use every step.

### How a transient result earns "verified"

1. **KCL** on every output sample, with currents recomputed from the solution
2. **Residual** at every step
3. **Energy**: for the trapezoidal rule the energy a part takes in one step is exactly h × mean(v) × mean(i). The sum over all steps must equal the change in the energy stored in capacitors and inductors, ½Cv², ½Li² and ½(L₁i₁² + 2M i₁i₂ + L₂i₂²). This catches a wrong history term or a wrong mutual inductance.
4. **Convergence**: the whole run is repeated at twice the step. For a second-order method the error of the fine run is about a third of the difference, relative to the peak voltage and the peak current. Above 0.1% the result is **not verified**, and the message points at the step. Fewer than 10 steps is not verified either, because the estimate cannot be trusted.

The error estimate is returned, and the web view shows it ("0.00031 % of the peak value").

### Suggested settings

`suggestTransientSettings` finds, for each capacitor, R·C with R the resistance seen across it (sources off, other capacitors open, inductors shorted), and for each inductor L/R the same way. The step is a fiftieth of the shortest time constant or a hundredth of the shortest AC period, and the run lasts five of the longest time constants or five periods, capped at 20,000 steps. These are first-run estimates, and the result carries its own error estimate.

## API (`apps/api`)

| Endpoint                          | Body                    | Options                                                                                                                                                                         |
| --------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/v1/analysis/ac`        | `{ document, options }` | `frequencyHz?` (positive). Empty uses the common frequency of the AC sources                                                                                                    |
| `POST /api/v1/analysis/ac-sweep`  | `{ document, options }` | `input` (source id), `output` (`{kind:'voltage',positive,negative?}` or `{kind:'current',elementId}`), `startHz`, `stopHz`, `points` (1 to 2000), `spacing` (`log` or `linear`) |
| `POST /api/v1/analysis/transient` | `{ document, options }` | `stopTime`, `timeStep`, `initial` (`dc`, `zero`, `specified`), `maxOutputPoints?` (2 to 20,000)                                                                                 |

Complex numbers are sent as `{ "re": ..., "im": ... }`. As before, a bad option is a 422 with the field path, and a problem with the circuit is a 200 with `status: "failed"` and diagnostics.

## Web analysis panel (`apps/web/src/features/analysis`)

- **Frequency domain** group: _AC phasor analysis_ and _Frequency response (Bode plot)_. **Time domain** group: _Transient response_.
- The results table shows phasors as `magnitude ∠ angle` with P and Q per element. Values below 1e-12 of the circuit's scale are shown as zero, so a part with no current does not read as "3 aA".
- **Bode plot**: gain in dB and unwrapped phase on a logarithmic frequency axis, with the −3 dB frequencies marked.
- **Time plot**: tick the signals to draw. Voltages use the left axis and currents (dashed) the right.
- **Suggest from circuit** fills the stop time and the step, and shows the time constants it used.
- AC and transient results do not put labels on the schematic yet.

## Verification

Run in the sandbox with `node --test` and `tsc --strict --noUnusedLocals --noUnusedParameters`.

| Check              | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine tests       | **421 of 421 pass** (342 before this phase)                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Coverage           | 96.1% of lines (all files)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Golden case 9      | Series RLC at resonance, **drawn on the schematic, compiled and solved**: I = 0.1 A ∠0°, V_L = 10 V ∠+90°, V_C = 10 V ∠−90°, power factor 1, P = 0.5 W                                                                                                                                                                                                                                                                                                                                                      |
| Golden case 10     | Zth = 3 + j4 Ω: the load 3 − j4 Ω takes 100/24 = 4.1667 W, and 49 other loads on a grid take less                                                                                                                                                                                                                                                                                                                                                                                                           |
| Golden case 11     | RC step drawn and solved: v_C(1 ms) = 3.16062 V against 3.16060 V exact                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Closed forms       | RC low-pass magnitude and phase at four frequencies, parallel RLC with a current source, op-amp integrator (−1/jωRC), ideal transformer (reflected load, 0.2 A, 8 V, 4 V), coupled inductors against the two-winding equations, series RLC bandwidth R/2πL, three-stage filter phase to −270°, RC and RL step responses, series RLC underdamped step response, RC discharge, RL decay, op-amp integrator in the time domain                                                                                 |
| Independent solver | 40 random networks of resistors, inductors and capacitors with two current sources: node voltages from the MNA phasor solve agree to 1e-7 with a **separately written** nodal admittance solver                                                                                                                                                                                                                                                                                                             |
| Cross-domain       | Dependent sources and switches give real phasors equal to the DC solution; after the transient dies out, a damped RLC, a coupled-inductor circuit and a transformer circuit follow their **phasor** solutions to 0.1%                                                                                                                                                                                                                                                                                       |
| Convergence        | Halving the step cuts the estimated error about fourfold (second order), and a step that is too coarse is reported as not verified                                                                                                                                                                                                                                                                                                                                                                          |
| Energy             | A lossless LC oscillation keeps its energy to 1e-9 over 10 periods                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Mutation checks    | 15 deliberate bugs (capacitor sign, transformer sign, missing mutual term, missing KCL entry, history signs in the capacitor, inductor and coupled models, wrong coupled energy, wrong step, both phase-unwrap branches, wrong −3 dB level, short omitted from the loop check, conjugate removed, V = jωL·I check). **5 survived the first tests** (the coupled energy term, the step adjustment, both unwrap directions, the short circuit loop). Tests were added for each, and **all 15 are now caught** |
| Unused code        | clean                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

## Known gaps and limits

- **Not seen in a browser.** The Bode and time plots render in a real browser only; the tests run in jsdom, where charts have no size. The pure web logic (`catalog.ts`, `run.ts`) was also type-checked and executed in the sandbox against the engine.
- **No AC network theorems** (AC Thevenin, maximum power with complex loads). The numbers for case 10 were checked by brute force, not by a theorem solver.
- **No AC or transient labels on the schematic**, no phasor diagram, no animation of waveforms.
- **Sources are DC and sinusoidal only.** Pulse, square, triangle and piecewise-linear sources need new parts in the catalog.
- **Transient is linear:** diodes, transistors and switches that change state during a run come with the nonlinear phase.
- **Time-domain results do not include an "ideal transformer at DC".** The transformer works in AC and transient but is not solved by the DC solver.
- **The −3 dB level is relative to the largest gain in the swept range.** For a low-pass sweep that starts well below the corner, this is the passband gain. If the sweep starts near the corner, the level is lower than the true passband one, and the result says what it used.
- The API runs transient analysis on the request thread. 20,000 steps keeps it short, and the worker pool is still a Phase 8 task.

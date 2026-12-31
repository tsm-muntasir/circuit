# Simulation engine

How the engine represents a circuit, which equations it solves and by what method, how a result is checked, what was
measured, and what it cannot do. Every statement here is backed by a file and, where it is a claim about numbers, a test.
Paths are relative to `packages/circuit-engine/src` unless a package is named. This is the Phase 2 record; the Phase 1
audit that preceded it is [`PROJECT_AUDIT.md`](PROJECT_AUDIT.md).

## 1. Scope and status

| Capability                                         | Status after Phase 2                                                                                          |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Linear DC, with independent and dependent sources  | Verified against hand calculations and a second solver (section 9)                                            |
| Theorems and methods                               | Verified (existing tests, and new hand-calculated cases)                                                      |
| Nonlinear DC: diode, Zener, LED, BJT, MOSFET       | Verified against the device equations; parameter sets of the bench parts checked against data sheet envelopes |
| Nonlinear in the **Designer** (DC, AC, transient)  | **New in Phase 2**: wired in code and tested at the engine; the page and API change has no browser test yet   |
| Small-signal AC about an operating point           | **New in Phase 2** (section 4.3), verified against textbook gain formulas                                     |
| AC phasor analysis and frequency sweeps            | Verified against closed forms (resonance, corner frequency, phase, RMS)                                       |
| Transient: RC, RL, RLC, pulse switching, rectifier | Verified against closed forms; order of the method measured                                                   |
| Op-amp and regulator macro-models                  | In `packages/lab-core`; checked against data sheet envelopes, not against SPICE (section 4.4)                 |
| Failed convergence                                 | Reported with a code and the part or node; no numbers are returned (section 5)                                |
| Operating limits as data on the circuit            | **Not done** (they live in `packages/lab-core/src/ratings.ts`; section 2.3)                                   |
| Time-controlled switches, relay, 555               | **Not possible** without an event layer (section 10)                                                          |

## 2. Circuit representation

### 2.1 The engine's `Circuit` (`compile/circuit.ts`)

```
Circuit {
  ground:   '0'
  nodes:    ['0', 'n1', 'n2', ...]                      electrical nodes, ground first
  elements: Element[]                                   { id, type, nodes: {terminal -> node}, params, control? }
  ports:    Port[]                                      two-terminal ports for the theorems
  sourceMap: id -> id of the drawn component            so a result can be shown on the drawing
  nodeLabels: node -> name
}
```

- **Components and terminals.** `model/elements.ts` is the one table of parts: type, label, terminals (for example
  `A`/`B` for a resistor, `P`/`N` for a source, `C`/`B`/`E` for a BJT, `INP`/`INN`/`OUT` for an op-amp), parameters with
  units and limits, and the release in which each is supported.
- **Nodes and wires.** A wire is not an element: wires merge nodes. Two terminals are on the same node if and only if a
  chain of wires, junctions and net labels joins them (`compile/compile.ts`, union-find). A wire end that is not on a
  terminal, a junction or another wire does not connect, and is reported (`compile.test.ts`, 34 tests).
- **Ground.** Node `'0'` is the reference. A drawn ground symbol joins its terminal to it. A circuit without one is refused
  with a diagnostic, not given an arbitrary reference.
- **Parameters.** Each element carries numeric parameters (resistance, capacitance, amplitude, `saturationCurrent`, ...).
- **Initial conditions.** A capacitor has `initialVoltage` and an inductor `initialCurrent`; they are used when a transient
  starts with `initial: 'specified'`. With `'zero'` they are ignored; with `'dc'` the start is the operating point.
- **Simulation settings.** They are the options of each analysis, not a field of the circuit: `ACOptions.frequencyHz`,
  `ACSweepOptions`, `TransientOptions` (`stopTime`, `timeStep`, `initial`, `maxOutputPoints`), `NewtonOptions`
  (`reltol`, `vntol`, `maxIterations`, `checkStructure`).

### 2.2 One connectivity model under both editors

The Designer and the Virtual Lab bench are different documents and have different rules for what is joined to what (a
schematic wire; a breadboard strip, a lead in a hole, a clip). They have **one electrical model underneath**: both are
turned into the engine's `Circuit`, and everything after that point (structure checks, solving, verification) is the same
code.

| Editor     | Document                                   | Connectivity                                                          | To `Circuit`                      |
| ---------- | ------------------------------------------ | --------------------------------------------------------------------- | --------------------------------- |
| Schematic  | `SchematicDocument` (`schematic/types.ts`) | `compile/compile.ts`: union-find over terminals and wires             | `compile()`                       |
| Breadboard | `BenchDocument` (`lab-core/document.ts`)   | `lab-core/connectivity.ts`: strips, seated leads, wires, clips, earth | `lab-core/netlist.ts` `compile()` |

`packages/lab-core/src/unified.test.ts` builds the same divider both ways (5 V, 1 kΩ, 2 kΩ) and checks that the same solver
gives the same voltage and current (3.3333 V and 1.6667 mA, to the effect of the meter's 10 MΩ), and that two resistors
sitting in the board with no strip or wire between them are not connected.

**Every physical connection maps to an electrical one, and the converse.** On the bench the proof is
`lab-core/src/connectivity.test.ts` (AT-C1 to AT-C3 and a property test over random benches) and
`simulate.property.test.ts` (300 random benches, with Kirchhoff's current law and the power balance recomputed
independently). A bench has no way to create a connection that `connectivity.ts` does not know about.

**What is not unified, and why.** The two document types are not convertible to each other. A bench part is a physical
object with a body, leads and a place; a schematic component is a symbol. Converting one into the other (open the bench in
the Designer) is a feature of its own and is in the roadmap (Phase 3).

### 2.3 Operating limits

Limits that a part can fail at (a resistor's 0.25 W, an LED's 25 mA, a fuse) are data in
`packages/lab-core/src/ratings.ts` and are applied by the bench (`simulate.ts`, `partStresses`). **The engine's `Circuit`
has no field for them**, so a circuit drawn in the Designer is not checked against any rating. Putting `limits` on
`Element` and a rating check in the engine is the remaining work of Phase 2 task 2.1 and is listed in section 10.

## 3. DC analysis

### 3.1 Modified nodal analysis (`mna/assemble.ts`, `mna/linear.ts`)

Unknowns: the voltage of each non-ground node and the current of each element that fixes a voltage (voltage sources, short
circuits, inductors in DC, the output of a VCVS or op-amp, a CCVS). Equations: Kirchhoff's current law at each node, and
one branch equation for each branch unknown.

- Resistor `R` between `a` and `b`: conductance `g = 1/R` added to `G[a][a]`, `G[b][b]`, subtracted from `G[a][b]`,
  `G[b][a]`.
- Independent current source `I` from `a` through the source to `b`: `-I` on row `a`, `+I` on row `b` of the right-hand side.
- Independent voltage source `V` with positive node `p` and negative `n`: a current unknown `j`, `+1`/`-1` in the node rows
  of `p`/`n` and in the column of `j`, and the row `v_p - v_n = V`.
- VCVS (gain `μ`): `v_p - v_n - μ (v_cp - v_cn) = 0`. VCCS (`g_m`): current `g_m (v_cp - v_cn)` from `p` to `n`. CCVS and
  CCCS use the branch current of their controller. Ideal op-amp: the row `v_inp - v_inn = 0` and a current unknown at the output.
- Capacitor: open in DC. Inductor: a short circuit (a voltage source of 0 V with a current unknown). An AC source contributes
  its DC offset only.

### 3.2 Linear solver (`linalg/lu.ts`, `linalg/ordering.ts`)

Dense LU with partial pivoting, after scaling rows and columns by powers of two (exact in floating point) so that the
conductances (siemens) and the ±1 entries of source rows do not mislead the pivot test. Systems of 64 unknowns or more are
first reordered by minimum degree so that elimination creates few new non-zeros. One step of iterative refinement follows
(`solveRefined`). The condition number of the scaled matrix is estimated and reported.

### 3.3 Structure checks (`structure/dc.ts`, `structure/ac.ts`)

Before solving, a circuit is refused with a named diagnostic if it has a loop of voltage sources or ideal voltage-defined
parts, a cut-set of current sources, a part or sub-network with no connection to the reference, a node with no DC path to
ground, or an element the analysis cannot handle. The message names the elements; no number is returned.

### 3.4 Verification of a result (`verify/`)

A result is `verified` only if all of the following hold. They are recomputed from the element definitions at the solved
voltages, not read from the matrix.

| Check                         | Statement                                                                                  | Tolerance |
| ----------------------------- | ------------------------------------------------------------------------------------------ | --------- |
| Kirchhoff's current law       | the currents into every node sum to zero, relative to the sum of their magnitudes          | 1e-9      |
| Element definitions (the KVL) | each voltage-defined element has the voltage its definition gives, relative to the largest | 1e-9      |
| Power balance                 | power delivered equals power absorbed, relative to the sum of magnitudes                   | 1e-9      |
| Residual                      | `‖A x - b‖ / ‖b‖` after refinement                                                         | 1e-12     |
| Condition                     | scaled condition number                                                                    | 1e12      |

An allowance for the rounding of resistor currents (`16 ε (|V_a| + |V_b|) / R`) and a noise floor of 1e-15 A keep a
result from being called wrong because two nearly equal voltages differ by their last digit. A result that fails a check
is returned with the check named and `verified: false`. It is not hidden.

### 3.5 Theorems and methods

Thevenin, Norton, superposition, maximum power transfer, source transformation, Millman, reciprocity, compensation and
substitution (`theorems/`); nodal, mesh, loop, branch-current and series-parallel methods and the dividers, Ohm's law, power
and Kirchhoff's laws (`methods/`, `fundamentals/`). Each produces its own steps and is cross-checked against the MNA
solution of the same circuit. The equations used are the textbook ones:

- Thevenin: `V_th` = open-circuit voltage at the port; `R_th` = `V_th / I_sc` with the port shorted, or the resistance with
  independent sources zeroed (a test source is used if there are dependent sources). Norton: `I_N = V_th / R_th`.
- Maximum power transfer: `R_L = R_th` and `P_max = V_th² / (4 R_th)`.
- Superposition: the response is the sum of the responses to each independent source alone, the others set to zero.

## 4. Nonlinear analysis

### 4.1 Device equations (`nonlinear/devices.ts`)

All with `V_T = k T / q = 0.025852 V` (T = 300 K).

- **Diode and LED:** `i = I_s (exp(v / (n V_T)) - 1) + g_min v`, with `g_min = 1e-12 S`.
- **Zener:** the diode above, plus a breakdown term `- I_zt exp(-(v + V_z) / (1.5 V_T))` with `I_zt = 5 mA`: a reverse
  current of 5 mA flows at `v = -V_z`.
- **BJT (NPN; the PNP is the mirror with every voltage and current negated):** the Ebers-Moll transport model with the Early
  effect: `I_F = I_s (e^{V_BE/V_T} - 1)`, `I_R = I_s (e^{V_BC/V_T} - 1)`, `I_C = (I_F - I_R)(1 - V_BC/V_A) - I_R/β_R`,
  `I_B = I_F/β_F + I_R/β_R`, with `V_A = 100 V`.
- **MOSFET (level 1, N-channel; the P-channel is the mirror):** with `V_ov = V_GS - V_T`: cut-off for `V_ov ≤ 0`; triode for
  `V_DS < V_ov`: `I_D = K (V_ov V_DS - V_DS²/2)(1 + λ V_DS)`; saturation: `I_D = (K/2) V_ov² (1 + λ V_DS)`.

The exponential is continued by its tangent beyond `exp(80)`. **A solution in that region is not the equation's, so it is
refused** (section 5).

### 4.2 Newton's method (`nonlinear/newton.ts`)

At each iteration every device is replaced by its **companion**: voltage-controlled current sources with the device's
Jacobian `J = ∂i/∂v`, and a current source with `i(v₀) - J v₀`, between the device's own terminals. The linear circuit that
results is solved by the DC solver (`solveDC(…, { check: false })`, since the iterations are not checked one by one) and the
new voltages become the next linearisation point.

- **Limiting** (SPICE's `pnjlim`, `fetlim`, `limvds`): the junction voltage moves by no more than the exponential can follow,
  and a MOSFET gate voltage moves through its threshold in steps.
- **Convergence:** every node voltage changes by less than `reltol · max(|v_new|, |v_old|) + vntol`, with `reltol = vntol =
1e-6` for an operating point and `1e-10` in the time-domain solve; and each device's linearisation point agrees with the
  voltage the solution gave it. At most 100 iterations.
- **Aids when plain Newton does not converge:** gmin stepping (a conductance from every node to ground, from 1e-3 S down to
  1e-12 S in ten stages), then source stepping (the independent sources raised from 2% to 100% in twelve stages).
- **Structure first:** before iterating, the circuit is checked with each device standing for its junctions as a resistance
  (`skeleton`), so a part with no connection to the rest, a loop of sources or a cut-set of current sources is reported
  (option `checkStructure`, default on). Without it the conductance to ground on every node would give a floating part the
  value 0 V and a "converged" answer.
- **Verification** of a nonlinear result: the devices are replaced by current sources holding their **exact** currents at the
  final voltages, the linear circuit around them is solved and checked like any other, and the voltages that come out must be
  those the iteration ended at. "Verified" therefore means that the nonlinear equations hold, not only the last linearisation.

### 4.3 Small-signal AC about an operating point (`nonlinear/smallSignal.ts`)

For a circuit with devices, `solveAC` and `solveACSweep` first find the operating point (4.2), then replace each device by the
elements of its companion that carry the Jacobian (the voltage-controlled current sources) and drop the sources that carry the
operating current. A DC source is zero in the phasor solve, so the bias supplies disappear by themselves. What is left is the
small-signal circuit: for a diode `i = v / r_d` with `r_d = n V_T / (I + I_s)`; for a BJT `i_c = g_m v_be + g_o v_ce` with
`g_m = I_C / V_T`; for a MOSFET `i_d = g_m v_gs + g_ds v_ds` with `g_m = K V_ov (1 + λ V_DS)`.

**Assumptions.** The small-signal circuit is purely resistive: the devices have no junction or diffusion capacitances, so a
transistor stage has no high-frequency roll-off of its own, only what the circuit's capacitors give. The signal is small enough
that the response is linear; this is not checked. If the operating point does not converge there is no small-signal circuit
and the failure is returned.

Verified in `reference/smallSignal.reference.test.ts` (diode, common-emitter and common-source stages, against the textbook
gain with the bias found by bisection and `g_m`, `g_o` by central difference of the written equation).

### 4.4 Macro-models for op-amps and regulators (`packages/lab-core`)

These are circuits of the engine's own parts, so the nonlinear solver handles them. They are **models of a teaching bench**,
not copies of a manufacturer's model.

- **Op-amp** (`opamp.ts`): mid-supply level `V_- + (V_+ - V_-)/2`; gain `A_0 (v_inp - v_inn)` from a VCVS into 1 MΩ and a
  capacitor that sets the pole at `GBW / A_0`; two diodes to the supply pins 1.5 V + a diode drop from each rail, so the
  output swings to within 1.5 V of the supply; a unity buffer; the output resistance; and a quiescent current as a resistance
  across the supply. No offset, bias current, slew rate, output current limit or common-mode range.
- **Regulator 7805/7812** (`regulator.ts`): reference voltage `V_out` above the common pin through 1 MΩ into a node clamped
  to `V_in - 2 V` above and to the common pin below, a unity buffer, an output resistance (20 mΩ, 40 mΩ) and 5 mA of
  quiescent current. No line regulation, ripple rejection, current limit or thermal shutdown. Below an input of 2 V the output
  is within 0.2 V of zero, not exactly zero.
- **74LS logic** (`logic.ts`): three-valued levels, thresholds 0.8 V and 2.0 V, outputs a source and a resistance
  (3.4 V and 100 Ω high, 0.25 V and 12 Ω low), and inputs through 12.5 kΩ to the supply.

## 5. Convergence and failure handling

A circuit that cannot be solved returns `{ status: 'failed', diagnostics }` and **no node voltages, currents or waveforms**.
The diagnostics have a code and a message that names the part or the node. Tested in
`reference/convergence.reference.test.ts` and in the Phase 1 tests of the nonlinear solver.

| Cause                                                                                              | Code                                                                                      | What is named                                                         |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| A source straight across a forward junction (diode, LED, BJT base, Zener past breakdown)           | `E_NO_CONVERGENCE`                                                                        | The device: "would carry a current beyond what its equation can give" |
| Newton, gmin stepping and source stepping all fail within the iteration limit                      | `E_NO_CONVERGENCE`                                                                        | The node that was still moving and by how much                        |
| A floating part, a loop of sources, a cut-set of current sources                                   | `E_FLOATING_NETWORK`, `E_NO_DC_PATH`, `E_VSOURCE_LOOP`, `E_ISOURCE_CUTSET`, `E_NO_GROUND` | The elements involved                                                 |
| An element with no model in this analysis (the relay)                                              | `E_UNSUPPORTED_ELEMENT`                                                                   | The element and the release that will support it                      |
| A matrix that is singular                                                                          | `E_ZERO_DETERMINANT`                                                                      | The unknown that nothing determines                                   |
| In the time domain: a junction driven past its equation in a circuit with no capacitor or inductor | `E_NO_CONVERGENCE`                                                                        | The device                                                            |

In a circuit that has a capacitor or an inductor the inrush into it from a source is bounded by the step, and the estimate
of the integration error (section 7.4) says whether the step was fine enough; the overdrive refusal is applied only to a
circuit without memory.

A result that converged but is badly conditioned or could not be checked is returned `verified: false` with the failed checks
named (`W_ILL_CONDITIONED`); it is not called verified.

## 6. AC analysis (`analysis/ac.ts`, `analysis/acSweep.ts`)

Phasor analysis at one frequency `f` (`ω = 2π f`), by complex MNA. Source amplitudes and phasors are **peak** values; a source
`A cos(ω t + φ)` is the phasor `A e^{jφ}`. Reactive parts: a capacitor `Y = jωC`, an inductor `Z = jωL`, coupled inductors
`V₁ = jω(L₁ I₁ + M I₂)`, `V₂ = jω(M I₁ + L₂ I₂)` with `M = k √(L₁ L₂)`. Independent DC sources are zero (a short for a
voltage source, an open circuit for a current source). All AC sources must have the same frequency (`E_MIXED_FREQUENCY`).

- RMS = peak / √2; the active power in a resistor is `½ |I|² R`; the complex power and the reactive power are reported.
- The phase difference between two phasors is `arg(V/I)`. The phase of a current into a series R-L is `-atan(ωL/R)`.
- **Frequency response** (`solveACSweep`): the transfer `H(f)` from one source to a node voltage or an element current, on a
  logarithmic or linear grid of up to a set number of points, with the magnitude, the phase (unwrapped), the peak (refined
  around the best sample), the half-power level and the cut-off crossings, and the bandwidth of a band-pass response.
- Circuits with devices are solved for the small signal (4.3), in both the single frequency and the sweep.

Verified against closed forms in `analysis/ac.test.ts`, `acSweep.test.ts` and `reference/ac.reference.test.ts`: the series RLC
resonance `f₀ = 1/(2π√(LC))`, `Q = (1/R)√(L/C)` (a resonant current of `V/R`; a capacitor voltage of `Q V` at -90°; the half-power
current at `f₀(√(1 + 1/4Q²) ± 1/2Q)`, whose difference is `f₀/Q`), the RC corner at -3.0103 dB and -45°, and the parallel RLC.

## 7. Transient analysis (`analysis/transient.ts`)

### 7.1 Method

The circuit is advanced on a fixed step `h` by the **trapezoidal rule**, which is second order and A-stable. Each reactive part
becomes a conductance with a current source on its history:

- capacitor: `i_{n+1} = (2C/h)(v_{n+1} - v_n) - i_n`; inductor: `v_{n+1} = (2L/h)(i_{n+1} - i_n) - v_n`.

The matrix is the same at every step, so it is factored once and each step needs only a right-hand side and a solve (the
current implementation also assembles the whole system at each step, which is the largest remaining cost, section 8).

**At t = 0 and at every jump of a source** (the edges of a square, pulse or sawtooth wave, found exactly by `waveformEdges`)
the trapezoidal rule would ring, because it carries over currents and voltages from before the jump. The run therefore arrives at
the jump with the value just before it, then restarts from the state at that instant with **16 sub-steps of backward Euler**,
which is first order and L-stable, and continues with the trapezoidal rule. An edge that falls between two output samples is
reached by a shorter step, so the output stays on the regular grid and the edge is exact.

With devices, each step is a Newton iteration on the companions of section 4.2 with `reltol = vntol = 1e-10`, warm-started from
the previous step.

### 7.2 Initial conditions

`'zero'`: every capacitor voltage and inductor current starts at zero. `'specified'`: they start at the parts' `initialVoltage`
and `initialCurrent`. `'dc'`: they start at the DC operating point, with sources at their DC values, and the AC parts of the
sources switch on at t = 0. A voltage source directly across a capacitor that starts at a different voltage is refused.

### 7.3 Time step selection (`analysis/transientSuggest.ts`)

The suggested step is **the smaller of a fiftieth of the shortest time constant and a hundredth of the period of the fastest
source**, rounded down to 1, 2 or 5 times a power of ten, and the run lasts **five of the longest time constants or five
periods of the slowest source**. A time constant is `R C` for a capacitor and `L / R` for an inductor, with `R` the resistance
the part sees with every source off, other capacitors open and other inductors shorted. The step is raised if the run would
exceed 20,000 steps. The limits are `MAX_TRANSIENT_STEPS = 200 000` and `MAX_OUTPUT_POINTS = 20 000`; the default output is 2000
points, decimated by taking every `k`-th step and always including the first and last.

These are estimates for a first run. The result carries its own error estimate.

### 7.4 Error estimate and verification

Each run is repeated with a step of `2h`. For a second-order method the error of the fine run is about a third of the
difference, so the **estimated integration error** is `max |x_h - x_2h| / 3` divided by the peak value, separately for voltages
and currents. A run is verified only if this is below **1e-3**, together with Kirchhoff's current law at every node of every
output sample, the matrix residual at every step, and the energy balance (energy stored in capacitors and inductors equals the
energy they took in). A step that is too coarse is returned `verified: false` and says so.

**The order is measured, not assumed:** `reference/transient.reference.test.ts` halves the step three times on a smooth RC
response and requires the error to fall by a factor between 3 and 5 each time.

### 7.5 What is verified

RC and RL charging and discharge against `V (1 - e^{-t/τ})` and `V₀ e^{-t/τ}`; the series RLC step response for ζ = 0.5, 1 and 2 against the
three closed forms (under-, critically and over-damped), including the textbook overshoot `e^{-πζ/√(1-ζ²)} = 16.3%` at ζ = 0.5; a
pulse into an RC against the piecewise exponential of each half period; the half-wave rectifier against the diode equation
(peak `V_p - V_d` with `V_d` by bisection, nothing on the negative half); and the filtered rectifier's ripple against `V_p / (f R C)`
(within 0.7 to 1.1 of it, because the diode conducts for part of the period).

### 7.6 Switching circuits and the steady-state start (Phase 6)

A rectifier on a transformer is a circuit that switches. Four changes in `transient.ts` and `lab-core/dynamic.ts` made the time solve hold it (docs/AC_LAB.md section 3):

- The Newton tolerances of a time step are 1e-9 relative and 1 microvolt, and a solve that does not converge is retried with larger leaks to ground (1e-12, 1e-10, 1e-9 siemens).
- A step that does not converge is split into 16 backward-Euler steps, to a depth of two, before it is given up.
- The check for an initial condition that the circuit cannot have allows for the rise of an inductor's current from rest.
- `coupled_inductors` takes `initialCurrent1` and `initialCurrent2` (the second winding's current is exposed as `id:2`), so that a state can be carried from one run to the next.

Above the engine, `warmStart` runs a circuit with a source that varies and a part with memory for 12 periods of its slowest source (100 steps each) and starts the window from that state, `initial: 'specified'`. It is on by default and off for a scope set to `Just switched on`.

## 8. Performance

Measured in the development sandbox with `node scripts/bench.ts --check` (best of three, the result must be verified). The
budgets are the requirement (NFR-3) or about two and a half times the measured time, so that a slower CI machine passes and a
real slowdown does not. CI runs the same command and fails over budget.

| Case                                                                | Measured (ms) | Budget (ms) | Requirement                                |
| ------------------------------------------------------------------- | ------------- | ----------- | ------------------------------------------ |
| Linear DC, 200 nodes                                                | 9             | 100         | < 100 ms (met)                             |
| Linear AC, 200 nodes                                                | 27            | 100         | < 100 ms (met)                             |
| Linear DC / AC, 500 nodes                                           | 44 / 215      | 2000        |                                            |
| Linear DC / AC, 1000 nodes                                          | 202 / 953     | 2000        | < 2 s (met)                                |
| **200 diodes, operating point**                                     | **63**        | 150         | < 100 ms (met here; the gate has CI slack) |
| 400 diodes, operating point                                         | 170           | 500         |                                            |
| RC ladder, 100 nodes, 2000 steps (run twice for the error estimate) | 1235          | 2500        |                                            |
| Rectifier with filter, 8000 steps                                   | 180           | 1000        |                                            |

**Profiled and changed (Phase 2):**

1. _Newton iterations were verified one by one._ A profile of the 200-diode ladder put 61% of the time in `verify`, run on every
   iteration whose result nobody reads. The iterations now call `solveDC(…, { check: false })`, and the final answer is verified
   once, against the exact device currents (section 4.2). 200 diodes: 273 ms to 63 ms; 400 diodes: about 540 ms to 170 ms. The
   report of an unchecked solve says it was not checked and is never `verified`.
2. _Kirchhoff's current law at each output sample looked through every element for every node_ (and rebuilt a lookup table at
   each sample), 48% of a transient run. The elements at each node are found once. A transient of 100 sections: about 2.5 s to
   1.2 s.

**Profiled and not changed.** The transient now spends its time in the dense solve with refinement (46%) and in assembling the
whole system at every step (19%) though only the right-hand side changes. Assembling only the right-hand side for the steps after
the first, and factoring a sparse matrix, would roughly halve it again. The linear solver is dense with a minimum-degree
reordering, not a sparse factorisation; the numbers above are within the requirement without one.

**Incremental updates.** The bench caches a solution by the electrical content of the bench (`electricalKey`), so moving a
part or bending a wire does not solve again. The engine itself does not update a factorisation when one element changes.

## 9. Electrical validation

Every expected value below is **not read from the engine**. Each is a hand calculation (H), a published identity (P), a second
implementation that shares no code with the engine (X), a textbook formula evaluated in the test, or a limit published by the
manufacturer of the part. The arithmetic is in the comment beside each.

| File (package `circuit-engine` unless named)                                                         | Tests     | What it checks and where the expected value comes from                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reference/dc.reference.test.ts`                                                                     | 21        | Dividers, loaded dividers, current divider, KCL and KVL round a loop, mesh analysis by Cramer's rule, an unbalanced Wheatstone bridge with a detector, an 8-bit R-2R ladder (`V_ref · code / 256`, P), VCVS, VCCS, CCVS, CCCS (H); Thevenin, Norton, maximum power and superposition with hand numbers; 60 random resistor networks against a separate Gaussian elimination (X); ratios of 1e12 in resistance; refusals with no numbers |
| `reference/ac.reference.test.ts`                                                                     | 10        | Series RLC resonance and Q, half-power frequencies, phase of the current at 7 frequencies from 10 Hz to 1 MHz against a complex-number helper of the test's own; the RC and RL corners; V and I phase and RMS; parallel RLC; a Bode sweep over 6 decades against `                                                                                                                                                                      | H   | `; 1 mHz and 1 GHz |
| `reference/smallSignal.reference.test.ts`                                                            | 8         | A diode (`r = V_T / I`, the bias by bisection), a common-emitter stage (`g_m`, `g_o` by finite difference of the transport equation), a common-source stage (closed form), and the refusal when there is no operating point                                                                                                                                                                                                             |
| `reference/transient.reference.test.ts`                                                              | 11        | Section 7.5                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `reference/convergence.reference.test.ts`                                                            | 6         | Section 5: circuits that cannot be solved, in the operating point and in time                                                                                                                                                                                                                                                                                                                                                           |
| `reference/designer.reference.test.ts`                                                               | 3         | A schematic with a diode drawn with the editor's commands and compiled: the linear DC solver still refuses it; the operating point matches the diode equation to 1e-4; the small-signal AC matches `r_d`                                                                                                                                                                                                                                |
| `nonlinear/nonlinear.test.ts` (existing)                                                             | 24        | Jacobians against finite differences; scalar problems against bisection, which does not use Newton                                                                                                                                                                                                                                                                                                                                      |
| `analysis/*.test.ts`, `theorems/*.test.ts`, `methods/*.test.ts`, `fundamentals/*.test.ts` (existing) | about 260 | Golden cases worked by hand and recomputed by an independent script when the design was written (`docs/07-roadmap-risks-testing.md` section 3.3)                                                                                                                                                                                                                                                                                        |
| `packages/lab-core/src/datasheet.reference.test.ts`                                                  | 23        | The bench's parts against published **limits** (section 9.1)                                                                                                                                                                                                                                                                                                                                                                            |
| `packages/lab-core/src/unified.test.ts`                                                              | 2         | Schematic and breadboard give the same circuit results (section 2.2)                                                                                                                                                                                                                                                                                                                                                                    |

### 9.1 Data sheet envelopes

The check is that each model lies inside the **minimum to maximum** that the manufacturer guarantees, not at a typical figure
the model could have been tuned to: 1N4148 `V_F ≤ 1.0 V` at 10 mA and `I_R ≤ 25 nA` at 20 V; 1N4007 `V_F ≤ 1.1 V` at 1 A; a
5.1 V Zener `V_Z` = 5.1 V ± 5% at 49 mA; LED `V_F` ranges by colour at 20 mA; 2N3904 `h_FE` 100 to 300 at 10 mA, 1 V, `V_BE(sat)`
0.65 to 0.85 V and `V_CE(sat) ≤ 0.2 V`; BC547 `h_FE` 110 to 800 and `V_BE` 0.58 to 0.70 V at 2 mA, 5 V; 2N3906 and BC557 `h_FE`;
2N7000 and BS170 `V_GS(th)` 0.8 to 3.0 V, `R_DS(on) ≤ 5 Ω` and `g_fs ≥ 100 mS`; LM741 `A_VOL ≥ 20 V/mV` and swing ±12 to ±14 V
into 10 kΩ; LM358 `A_VOL ≥ 25 V/mV`; the gain-bandwidth products; 7805 `V_out` 4.8 to 5.2 V at 10 V in, 500 mA, `I_Q ≤ 8 mA`,
load regulation ≤ 100 mV over 5 mA to 1.5 A; 7812 `V_out` 11.5 to 12.5 V; 74LS `V_OH ≥ 2.7 V` at −0.4 mA, `V_OL ≤ 0.5 V` at
8 mA, `I_IL ≤ 0.4 mA`.

**Limitation of the data sheet suite.** The limits were entered by the author from the family data sheets (onsemi/Fairchild,
Texas Instruments, STMicroelectronics, NXP) as commonly published, and **the revision of each data sheet is not recorded**. They
have not been compared with the PDF in use. Before a figure is quoted to a student it should be checked against it. A suite
that compares with an external simulator (ngspice) was not built.

### 9.2 What validation found, and what changed

- **2N3904:** `h_FE` was 300.8 at 10 mA and 1 V, above the data sheet maximum of 300 (the Early effect adds to `β_F = 300`).
  `β_F` is now 200, the middle of the published range; the transistor experiment's reference was changed to match and its text
  now says 200 times and 1.9 mA.
- **74LS input:** the 10 kΩ pull-up gave `I_IL` = 0.46 mA at 0.4 V, above the 0.4 mA limit. It is now 12.5 kΩ (0.37 mA); the
  pull-down that still reads as a low is below about 2.4 kΩ.
- **Floating device:** a diode connected to nothing was returned as "solved" at 0 V, hidden by the conductance every node has.
  The operating point now checks the structure first (the bench turns this off, section 4.2).
- **Transient:** a sine source straight across a diode, with no capacitor or inductor, was returned as verified with an invented
  current. It is refused now (section 5).
- **Designer:** the Designer refused every nonlinear part. It now solves them (below).

## 10. Limitations and what is not done

1. **Operating limits are not data on the engine's circuit** (section 2.3); only the bench applies ratings.
2. **The Designer path has no browser or API test with a device.** `analysis/logic/run.ts` (web) and `analysis/jobs.ts` (API) call
   `solveOperatingPoint`, which equals `solveDC` for a circuit without devices; the engine tests prove the device case; the web
   and API suites were not extended and the page was not looked at.
3. **Small-signal circuits have no capacitances**, so transistor stages have no bandwidth of their own; the elements of the
   small-signal circuit appear in the result under the names `D1#g`, `Q1#cu` and so on.
4. **No time-controlled switch, relay, SCR, TRIAC or 555.** The `switch` is a static element. These need state that changes
   during a run (an event layer), which the fixed-step solver does not have.
5. **A logic gate has no delay and the bench solves logic as a DC circuit that is repeated until it settles**; a clock from the
   generator cannot drive logic.
6. **No noise, temperature (`V_T` is fixed at 300 K), device capacitances, second-order device effects, or non-ideal passive
   parts** (no ESR, no inductor winding resistance unless drawn).
7. **The macro-models and the logic family are checked against data sheet envelopes, not against SPICE**, and the data sheet
   figures are the author's entry (section 9.1).
8. **The linear solver is dense** (with reordering). Large sparse circuits beyond a few thousand nodes would need a sparse
   factorisation.
9. **Transient assembles the whole system at every step** (section 8) and runs twice to estimate its own error.

## 11. Running it

```
pnpm --filter @eee/circuit-engine test                 all engine tests, including reference/
pnpm --filter @eee/circuit-engine test:coverage        with the coverage gates (90% lines, 85% branches, 90% functions)
pnpm --filter @eee/circuit-engine bench                the benchmark table; add --check (CI does) to fail over budget
node --test "packages/circuit-engine/src/reference/*.test.ts"       only the independent reference suite
```

The data sheet suite is in `packages/lab-core`: `pnpm --filter @eee/lab-core test`.

## 12. Results at the Phase 2 commit

CI on commit `017be9f`, green (lint, type checks, format, dependency audit, Prisma validate, coverage gates, benchmark, the Docker
stack and Playwright on three engines): engine 594 tests (96.7% lines, 90.9% branches, 94.4% functions), `lab-core` 407
(99.2%, 93.2%, 97.1%), `lab-experiments` 146, `calculators` 107, `content` 28, `schemas` 75, API 324, web 545, browser 249. The tests the engine had before Phase 2 pass unchanged except for one, which expected a diode to be refused by the AC solver
and now expects a relay to be (a diode is solved for the small signal).

## Phase 7: the start of a time solve

The steady-state start (`warmStart`, section 7.6) now takes the DC operating point first (each capacitor with a 1 gigaohm across it for that solve, so a capacitor with a loose lead does not leave a node without a DC path), and runs on in chunks of 12 periods of the slowest source until no capacitor voltage or inductor current has moved by more than 0.02 percent of the largest of its kind, to at most 16 chunks. Circuits that settle in the first chunk are unchanged. See [`ANALOG_LAB.md`](ANALOG_LAB.md) section 3. A supply set to below 10 mV is not reported as a short circuit: its volts and amps are the circuit's offsets.

## Phase 8: logic in time

The logic has its own event-driven simulator, `lab-core/src/digital/` (docs/DIGITAL_LAB.md): picosecond time, delta cycles, inertial delays, set-up and hold, and a guard on a loop that never rests. It is run on the bench by `digitalStudy`, which takes the supplies, the levels of the switches and the state of the parts from the bench's settle and runs the logic parts and the clocks in time. The settle itself carries a chain of logic parts to rest without a solve of the circuit for each part (`propagateLogic`), so that its 60 passes are not a limit on the length of a chain. The analog solve does not move the logic.

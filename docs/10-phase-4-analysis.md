# Phase 4: Analysis Engine. Decisions and Verification

## Objectives

Solve linear DC circuits correctly, say clearly when they cannot be solved, show the working, and refuse to call a result verified unless it is. Then build the first network theorems on that solver.

## What was built (`packages/circuit-engine`)

| Module       | Contents                                                                                                                                                                                                                                                             |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `linalg/`    | Dense LU with partial pivoting. Rows and columns are scaled by exact powers of two first. One step of iterative refinement. Singularity reported with the failing column. Condition number of the scaled matrix (exact up to 150 unknowns, a lower bound above that) |
| `mna/`       | Modified nodal analysis for DC. Stamps for resistors, capacitors (open), inductors (short), DC and AC-offset sources, shorts, switches, VCVS, VCCS, CCVS, CCCS, ideal op-amp, ideal amplifier, coupled inductors (two shorts)                                        |
| `structure/` | Checks before any matrix is built: unsupported parts, networks with no connection to ground, nodes with no DC path, current sources with nowhere to send current, loops of voltage sources                                                                           |
| `analysis/`  | `solveDC` with node voltages, element voltages, currents and power, and a verification report. Circuit transformations (switch sources off, remove an element, add a test source)                                                                                    |
| `theorems/`  | `solveThevenin`, `solveNorton`, `solveSuperposition`, `solveMaxPower`. Each returns theory, interpretation, steps with LaTeX, answers, the equivalent circuit, a verification report, and the points of the power curve for maximum power                            |
| `trace/`     | `Step` and `Quantity` types, LaTeX helpers                                                                                                                                                                                                                           |

## How a result earns "verified"

`solveDC` checks, and reports each check by name:

1. **KCL** at every node except ground, relative to the sum of current magnitudes there
2. **Constraints**: every voltage-defined part has exactly the voltage it defines
3. **Power balance**: the powers of all elements sum to zero
4. **Residual** of the matrix equations after refinement
5. **Condition** of the scaled matrix below 1e12

The theorem solvers add their own:

- Thevenin and Norton: the equivalent circuit, **solved as a circuit**, is compared with the original for several test loads; `Vth = In × Rth`; every network solve used along the way was itself verified
- Superposition: the sum of contributions equals a direct solution at **every** node voltage and element current, not only the one asked for
- Maximum power: loads 50%, 10% and 1% either side take less power, and the **original network** solved with the optimal load delivers the predicted power

## Behaviours worth knowing

- **Thevenin resistance is found with a 1 A test source** and the independent sources off, which is correct with dependent sources. It can come out zero (ideal voltage source: no Norton form) or negative (reported and explained). The short-circuit current is a cross-check, not the method.
- **Superposition shows that power does not add up**, with a concrete element from the circuit.
- **Extreme values are flagged, not hidden.** A 1 Ω resistor in series with 1 TΩ gives the right node voltage, but the 1 pA current is computed from a difference of 1e-12 V, which double precision resolves to about four digits. The result is marked unverified with a warning that names the failed checks. This is a limit of the nodal formulation, and it is reported rather than papered over.
- **A refused theorem returns no numbers.** Nonlinear parts, a port on a missing node, a load that is not across the port and an ideal current source driving the port all give a reason.

## Verification

All run in the sandbox with `node --test` and `tsc --strict`.

| Check                           | Result                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine tests                    | **247 of 247 pass** (162 before this phase)                                                                                                                                                                                                                                                                                                                                                       |
| Coverage                        | 98.2% lines, 89.9% branches, 95% functions                                                                                                                                                                                                                                                                                                                                                        |
| Golden cases                    | 1 (divider), 2 (series-parallel), 3 (two sources), 4 (superposition), 5 (Thevenin), 6 (Norton), 7 (maximum power), 8 (dependent source), 12 (a to c: invalid circuits) all match the hand-computed values in `07-roadmap-risks-testing.md`                                                                                                                                                        |
| Also checked by hand            | Wheatstone bridge (balanced and unbalanced), inverting and non-inverting op-amp, voltage follower, VCVS, VCCS, CCVS, Thevenin with a dependent source (Rth = 2 Ω), and with a negative Rth (-4 Ω)                                                                                                                                                                                                 |
| Property tests                  | 60 random resistor networks, all verified. Linearity (scaling sources by k scales every result by k), node-name independence, element-order independence, and sign reversal. 40 random networks and ports for each theorem: the Thevenin equivalent is verified, Norton agrees with Thevenin, `Rth > 0`, superposition is verified, and `Pmax = Vth²/(4Rth)` is confirmed by the original circuit |
| Mutation checks                 | Six deliberate bugs (current sources not switched off, test current with the wrong sign, VCCS stamp sign, wrong Pmax formula, superposition missing a source, power balance ignoring sources). **All six were caught.** An earlier phase's checks are in `09-phase-3-designer.md`                                                                                                                 |
| Bug found by the property tests | The KCL check treated rounding noise as a real imbalance when a part of the network sat at zero volts. The noise floor now scales with the circuit's largest current                                                                                                                                                                                                                              |

CI on the repository runs the same suite (see the branch's Actions tab).

## Not built yet in Phase 4

From the plan, and next in this order:

1. Fundamentals: Ohm's law, voltage and current divider rules, KCL/KVL tabulation, power and energy, each with a trace
2. Series-parallel reduction with its steps, and the equivalent-resistance method (with Y-Δ for bridges)
3. Methods that show their own equations: nodal with supernodes, mesh, supermesh, loop, branch current (each cross-checked against MNA)
4. Source transformation, Millman, reciprocity, compensation, substitution
5. The web analysis panel: choose a method or theorem, pick the port by clicking two terminals, show results and steps, annotate the schematic with voltages and currents

Items 1 to 4 are engine work that can be tested in the sandbox. Item 5 needs the web app.

## Known limits

- DC only. AC, transient and the ideal transformer arrive in Phase 5.
- Nonlinear parts (diodes, transistors) report `E_UNSUPPORTED_ELEMENT` and name the release that adds them.
- The load for a port theorem must be a resistor.
- Dense LU is used. It is fast enough for hundreds of nodes, and the interface allows a sparse solver later if benchmarks demand it.

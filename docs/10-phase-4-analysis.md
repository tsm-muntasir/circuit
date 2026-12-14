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

| Check                          | Result                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine tests                   | **340 of 340 pass** (162 before this phase)                                                                                                                                                                                                                                                                                                                                                                                            |
| Coverage                       | 97.9% lines, 89.7% branches, 93.8% functions                                                                                                                                                                                                                                                                                                                                                                                           |
| Golden cases                   | 1 to 8 and 12 from `07-roadmap-risks-testing.md` match their hand-computed values. Cases 9 to 11 (AC and transient) are Phase 5                                                                                                                                                                                                                                                                                                        |
| Hand-checked beyond the corpus | Wheatstone bridge (balanced, unbalanced), op-amp circuits, every dependent-source type, a floating voltage source (supernode, V(a) = 75/11), a current source shared by two meshes (supermesh), a mesh circuit solved by hand with currents 20/11, 35/22 and 5/22 A, a reciprocity ladder (15/13 A both ways), compensation (4 V compensating source, current 4/3 A to 1 A), Millman with a reversed battery and with a current source |
| Property tests                 | Random resistor networks: every DC result verified; linearity; node-name and element-order independence; sign reversal. For each theorem and method, 40 to 60 random circuits: Thevenin and Norton agree, superposition holds, maximum power is confirmed by the original circuit, reduction equals the test-source resistance, nodal, loop and branch agree with MNA, mesh agrees wherever the circuit is planar                      |
| Mutation checks                | 14 deliberate bugs in total (6 in the first part of this phase, 8 in the second: wrong source-transformation formula, compensation polarity, reciprocity polarity, Millman sign, nodal current-source sign, mesh resistor sign, wrong parallel formula, wrong substitution value). **All 14 were caught**                                                                                                                              |
| Refusals                       | Every solver refuses nonlinear parts, missing nodes, unsuitable elements and non-planar circuits (for mesh) with a reason and no numbers                                                                                                                                                                                                                                                                                               |
| Unused code                    | `tsc --noUnusedLocals --noUnusedParameters` is clean                                                                                                                                                                                                                                                                                                                                                                                   |

## Notes on the methods

- **Mesh analysis needs a planar circuit.** The meshes are found as the smallest independent loops. A circuit has a set of loops in which no branch is used more than twice exactly when it is planar (MacLane's criterion), so that test decides it. A non-planar circuit such as K3,3 is refused and pointed to loop analysis.
- **Supermesh and supernode are real steps, not labels.** The equations shown are the ones solved. A source that is on one mesh only drops that mesh's KVL equation. A source shared by two meshes combines their KVL equations so its unknown voltage cancels.
- **The reduction never gets stuck.** After series and parallel steps it removes a node by the star-mesh transformation (the Y to Δ conversion for three resistors), so any resistor network reduces.
- **Millman skips unrelated parts at the nodes** and says so, instead of refusing. The branches alone are verified against the MNA Thevenin equivalent, and against the full circuit when nothing else touches the two nodes.
- **Reciprocity needs an ammeter**: place a short-circuit element where the response is measured. It exchanges the source and the ammeter keeping their orientation.

## Known limits

- DC only. AC, transient and the ideal transformer arrive in Phase 5.
- Nonlinear parts (diodes, transistors) report `E_UNSUPPORTED_ELEMENT` and name the release that adds them.
- The load for a port theorem must be a resistor.
- Dense LU is used. It is fast enough for hundreds of nodes, and the interface allows a sparse solver later if benchmarks demand it.

# Phase 4: Analysis Engine. Decisions and Verification

Phase 4 is complete: the engine, the API endpoints and the web analysis panel.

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

## API (`apps/api`)

| Endpoint                                    | Body                     | Result                                                                  |
| ------------------------------------------- | ------------------------ | ----------------------------------------------------------------------- |
| `POST /api/v1/analysis/validate`            | `{ document }`           | Whether the drawing compiles, with every diagnostic                     |
| `POST /api/v1/analysis/dc`                  | `{ document }`           | DC result, or why there is none                                         |
| `POST /api/v1/analysis/theorems/:theorem`   | `{ document, options }`  | Theorem result                                                          |
| `POST /api/v1/analysis/methods/:method`     | `{ document, options? }` | Method result                                                           |
| `POST /api/v1/analysis/fundamentals/:topic` | `{ document?, options }` | Fundamental result (a document only for KCL, KVL, power, stored energy) |

- The server compiles the drawing itself. A client's idea of the netlist is never trusted.
- `options` are validated against the same Zod schemas the web app uses. A bad option is a 422 with the field path (`options.positive`). A problem with the circuit (no ground, voltage-source loop, too large) is a normal **200** with `status: "failed"` and diagnostics, so the editor can show it.
- Limits: 2 MB body, 200 nodes by default (`ANALYSIS_MAX_NODES`), 60 requests a minute per client for analysis (`ANALYSIS_RATE_LIMIT_MAX`).
- JSON cannot carry `Infinity`, so infinite values are sent as the string `"Infinity"` (for example the resistance of an open circuit) and never as `null`.

Changes from `05-api-spec.md`: options go under an `options` key instead of beside `document`. The 10-second wall-clock limit and worker-thread pool are **not built**. Analysis runs on the request thread, and the node limit is what keeps it short (a 200-node solve takes well under a second). The pool is a Phase 8 task.

## Web analysis panel (`apps/web/src/features/analysis`)

- **Analysis tab** beside Properties: choose a method or theorem, and give its inputs. Nodes and parts can be **picked on the canvas** (click a terminal, junction or wire for a node, a part for an element) **or chosen from a list**, so the panel works without a pointer. Choosing a load resistor fills in the two terminals across it.
- **Runs in a Web Worker**, with a 20-second timeout that stops the worker and says so. Where workers do not exist (tests) it runs directly.
- **Results tab** in the bottom drawer: the verification verdict (never hidden, with the failed checks named), the answers, theory, the equations, the step-by-step solution typeset with KaTeX, and the power-against-load graph for maximum power transfer. A refusal shows its reasons and no numbers.
- **Result labels on the schematic** after a DC solve: the voltage at each node and the current in each part. They disappear when the drawing changes, because the result no longer belongs to it, and the Results tab says the result is out of date.
- **Steps highlight the parts they are about** when the pointer is over them.
- LaTeX comes from the solver but can contain names the user typed, so KaTeX runs with `trust` off. A test checks that a link command renders as plain text.

## Verification of this part

Run by GitHub Actions on the pushed branch (all green): engine 342 tests, `schemas` 20, API 37, web 85, Prettier, ESLint, `tsc` in every package, Prisma validation, and the production build, which bundles the worker.

Both new layers also have checks that tie them to the engine: every analysis in the web catalog builds a request that the shared Zod schemas accept, and every analysis that can run on the sample circuit returns a verified result or a refusal with reasons.

## Known gaps

- **Not seen in a browser.** The panel, canvas overlays and results view pass their tests, but nobody has looked at them.
- **The first load is large:** the main bundle is about 1.5 MB (444 KB compressed), mostly KaTeX and Recharts. Splitting the designer and the results view into lazy chunks is the fix.
- **Steps show a netlist, not a drawing.** A step carries a circuit (a netlist), which has no layout. Drawing each step's circuit needs an automatic schematic layout, which is not built.
- **Result labels are for DC only.** AC and transient results are not drawn on the schematic yet.
- **Keyboard-only wiring** is still missing (NFR-10).
- The API runs analysis on the request thread (see above).

## Known limits

- DC only in this phase. AC, transient and the ideal transformer were added in Phase 5 (`11-phase-5-ac-transient.md`).
- Nonlinear parts (diodes, transistors) report `E_UNSUPPORTED_ELEMENT` and name the release that adds them.
- The load for a port theorem must be a resistor.
- Dense LU is used. It is fast enough for hundreds of nodes, and the interface allows a sparse solver later if benchmarks demand it.

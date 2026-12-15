# 06. Testing, Acceptance Criteria, Phase Plan, Risks, Integration

## 1. Principles

1. A test counts as passed only after it has run and its result has been read. Reports state which tests ran.
2. The engine and `lab-core` are tested without a browser. Closed-form values are written in the test, independent of the code under test.
3. Every rule that rejects or flags something has a test that shows the flag, and a test that shows a correct circuit is not flagged.
4. Mutation checks on the central rules (connectivity, loading, current-limit decision) are run before a phase is accepted, as was done for the engine.
5. Performance and accessibility have automated checks in CI, as for the Designer.

## 2. Test classes

| Class        | Examples                                                                                                                                                                        | Tool                                                                                                                              |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Geometry     | hole position from id, nearest hole from point, lead span rules, DIP straddle                                                                                                   | Vitest, property tests                                                                                                            |
| Connectivity | `a12` to `e12` joined, `e12` to `f12` not, centre gap, split rail halves not joined, whole rail joined on a continuous model, wire crossing makes no net, free end makes no net | table-driven, plus a property test comparing the union-find result against an independent breadth-first search on random seatings |
| Compile      | each part emits the right elements, damaged part opens or shorts, instrument modes emit the right loads, unplugged meter emits nothing                                          | Vitest with closed-form expectations                                                                                              |
| Instruments  | the cases in section 3                                                                                                                                                          | Vitest                                                                                                                            |
| Rules        | each code in `04` section 9, positive and negative                                                                                                                              | Vitest                                                                                                                            |
| Numerical    | DC, AC, transient checks against closed forms, power balance, nonlinear residual, convergence failure reporting                                                                 | engine tests, property tests, nightly large search                                                                                |
| Safety       | overcurrent, overvoltage, reverse polarity, fuse, damage loop order and termination                                                                                             | Vitest                                                                                                                            |
| Document     | schema round trip, migration, size limits, restore gives the same netlist hash                                                                                                  | Vitest                                                                                                                            |
| API          | session CRUD, 409 on stale revision, measurement re-solve, cross-user denial, limits                                                                                            | API tests against PostgreSQL                                                                                                      |
| Interaction  | state machine transitions, undo grouping, keyboard parity                                                                                                                       | Vitest                                                                                                                            |
| Browser      | build and measure each Phase 6 experiment through the UI, keyboard-only build, axe both themes, 3 browsers, performance with a full board                                       | Playwright                                                                                                                        |

## 3. Reference cases (closed forms, to be written as tests)

| ID    | Setup                                                                                   | Expected                                                                                                                                                                                                                            |
| ----- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AT-C1 | Holes `a12`, `e12`, `f12`, `a13`, with nothing seated. Then a wire from `e12` to `f12`. | `a12` and `e12` are one net. `e12` and `f12` are different nets (centre gap). `a12` and `a13` are different nets. After the wire, `a12` and `f12` are one net.                                                                      |
| AT-C2 | A rail on a split model, source at one half.                                            | The other half has no potential, and a part there shows `OPEN_CIRCUIT`.                                                                                                                                                             |
| AT-C3 | Two wires crossing without seating.                                                     | Net count unchanged.                                                                                                                                                                                                                |
| AT-I1 | 10 V source, two 1 MΩ in series, meter (10 MΩ) across the lower one.                    | `V = 10 × (1 ∥ 10 MΩ)/(1 + 1∥10 MΩ)` = **4.7619 V**, not 5 V. The loading is the lesson.                                                                                                                                            |
| AT-I2 | 5 V source, 100 Ω load, mA jack shunt 1 Ω in series, output resistance neglected.       | `I = 5/101` = **49.505 mA**, burden voltage 49.5 mV.                                                                                                                                                                                |
| AT-I3 | Resistance mode, 1 kΩ, test current 0.1 mA.                                             | Display **1000 Ω** (the 4 kΩ range, `0.1 V` measured). Two 1 kΩ in parallel read **500 Ω**.                                                                                                                                         |
| AT-I4 | Resistance mode with the PSU output enabled.                                            | `----` and `ENERGISED_RESISTANCE_MEASUREMENT`. No numeric reading.                                                                                                                                                                  |
| AT-I5 | PSU 5 V, limit 50 mA, 50 Ω load.                                                        | The CV solution would draw 100 mA, so CC mode: **I = 50 mA, V = 2.5 V**, CC lit, display shows 2.50 V.                                                                                                                              |
| AT-I6 | Same supply, short between the posts.                                                   | `V` near `I_lim × R_short`, CC, finding `PSU_CURRENT_LIMIT`.                                                                                                                                                                        |
| AT-I7 | Meter on the `mA` jack, probes across the 5 V supply set with a 0.5 A limit.            | Shunt across supply, CC at 0.5 A, which is 1.25 × the 0.4 A fuse. The fuse blows, the supply then sees an open circuit, `FUSE_BLOWN` and `AMMETER_IN_PARALLEL`. The damage sequence is in the console and is the same on every run. |
| AT-I8 | Voltmeter in series with a 1 kΩ load.                                                   | Reading near the source voltage across the meter, near zero across the load, `VOLTMETER_IN_SERIES`.                                                                                                                                 |
| AT-I9 | Reversed probes on a DC voltage.                                                        | The same magnitude with a minus sign.                                                                                                                                                                                               |
| AT-S1 | Scope on an RC with a 5 V step, `R = 1 kΩ`, `C = 1 µF`.                                 | Rise time 10 to 90 % is `2.197 RC` = **2.197 ms**, and `V(τ)` is `0.6321 × 5 V`, each within the solver's step tolerance (NFR-1 of the app, 0.1 %).                                                                                 |
| AT-S2 | Function generator 1 kHz, 2 V peak sine into the scope.                                 | Frequency 1 kHz, Vpp 4 V, Vrms 1.414 V, from the record.                                                                                                                                                                            |
| AT-S3 | Square wave from the generator into an RC low-pass.                                     | Edge lands on the grid, no trapezoidal ringing at the edge, exponential matches closed form.                                                                                                                                        |
| AT-S4 | Scope clips on different nodes.                                                         | `SCOPE_GROUND_LOOP`, and the two nodes are tied in the solve.                                                                                                                                                                       |
| AT-D1 | A resistor at 2 × its power rating.                                                     | It fails open, the console names it, the circuit re-solves with no current.                                                                                                                                                         |
| AT-D2 | Two overstressed parts.                                                                 | The more stressed fails first, ties by id, and the sequence is the same on each run.                                                                                                                                                |
| AT-N1 | Diode with 5 V through 1 kΩ (Phase 8).                                                  | `V_d` from the diode equation by an independent scalar solve in the test, current `(5 - V_d)/1 kΩ`, KCL residual below `abstol`.                                                                                                    |

The Phase 6 experiments each have an end-to-end scripted solution (the experiment contract test in `05` section 6) and a Playwright test that builds the circuit through the UI and records every task.

## 4. Acceptance criteria per phase

A phase is accepted when all its criteria pass in CI and the demo is recorded. The next phase does not start before.

| Phase | Deliverable                                | Acceptance                                                                                                                                                                                                                                                              |
| ----- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | This document set                          | You approve the architecture and answer D1 to D10                                                                                                                                                                                                                       |
| 2     | Workspace                                  | Drag, drop, rotate, zoom, pan, undo, redo, save, reset with mock non-electrical parts. Pointer and keyboard parity test. 60 fps with a full board and 40 mock parts. i18n ratchet and axe pass. Migration for the five tables, export and delete cover them.            |
| 3     | Breadboard and wiring (`lab-core` created) | Connectivity tests AT-C1 to AT-C3 and the property test pass. Resistor, LED (as a placeholder two-terminal part with a polarity mark, no nonlinear model yet), jumper wires seat and unseat. Overlap makes no connection. A student can build and see nets highlighted. |
| 4     | Instruments (first meter and supply)       | AT-I1 to AT-I9 pass. Meter fuse state, PSU CV and CC. Findings shown. Analog meter deferred to 4b.                                                                                                                                                                      |
| 5     | Simulation of the bench                    | Bench to netlist compile covered by tests. Worker solve with cancellation. Readings from results. Verification marker shown. Power balance and KCL on random benches (property test).                                                                                   |
| 6     | First experiments                          | The seven experiments each pass their contract test and a Playwright build-and-measure test. Observation table fills from readings. Reports as HTML.                                                                                                                    |
| 7     | AC and the scope                           | Waveform sources and the backward-Euler restart in the engine, with closed-form tests. AT-S1 to AT-S4. RLC and phasor readings.                                                                                                                                         |
| 8     | Nonlinear parts                            | Newton with convergence aids, AT-N1, diode, Zener, LED, BJT, MOSFET stamps with Jacobian-versus-finite-difference tests, op-amp and regulator macro-models with their limits shown, rectifier and amplifier experiments.                                                |
| 8D    | Digital                                    | Digital kernel, gates, adders, flip-flops, counters, truth-table experiments. After 8.                                                                                                                                                                                  |
| 9     | Education system                           | Step guidance, mistake rules in both modes, assessment submit and findings, PDF export, reports.                                                                                                                                                                        |
| 10    | Optimisation and hardening                 | Performance, security review, accessibility audit. **Deployment steps stay excluded** pending D8.                                                                                                                                                                       |

## 5. Estimates (planning ranges for 2 to 3 engineers)

| Phase                              | Weeks                                             |
| ---------------------------------- | ------------------------------------------------- |
| 2 Workspace                        | 3 to 4                                            |
| 3 Breadboard and wiring            | 4 to 6                                            |
| 4 Instruments (digital meter, PSU) | 4 to 5                                            |
| 4b Analog meter                    | 1 to 2                                            |
| 5 Bench simulation                 | 2 to 3                                            |
| 6 First experiments                | 4 to 6 (most of it is content and test authoring) |
| 7 AC and scope                     | 5 to 7                                            |
| 8 Nonlinear                        | 8 to 12                                           |
| 8D Digital                         | 6 to 8                                            |
| 9 Education system                 | 5 to 7                                            |
| 10 Hardening                       | 3 to 4                                            |

These are ranges, not commitments. The two largest uncertainties are the nonlinear solver's robustness (phase 8) and the quality of the part and instrument artwork (phases 2 to 4), which needs a designer's time.

## 6. Risks

| #   | Risk                                                                 | Likelihood and impact | Mitigation                                                                                                                                                                                           |
| --- | -------------------------------------------------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Hole targeting and lead insertion feel fiddly                        | High, high            | Geometry by arithmetic, snap by first lead, a generous capture radius, a ghost showing landing holes, a keyboard path, and a usability test in Phase 2 with real students before building more on it |
| R2  | Nonlinear convergence failures (diodes, BJT, op-amps)                | High, high            | SPICE-proven aids (limiting, `gmin` and source stepping), a convergence test corpus, failures reported honestly, nothing silently approximated                                                       |
| R3  | Trapezoidal ringing at waveform edges                                | Certain, medium       | Backward-Euler restart at discontinuities, edge-aligned grid (`04` section 6.2), AT-S3                                                                                                               |
| R4  | Step count limits make some scope settings unreachable               | Medium, medium        | Refuse with an explanation, document the supported combinations, consider an adaptive step later                                                                                                     |
| R5  | The component list is longer than the models available               | High, medium          | Offer a part only when its model exists, state model limits on each part (`02` section 5), phase the list                                                                                            |
| R6  | Mixed-signal digital simulation is a project of its own              | High, high            | Separate kernel, scheduled after analog (D5), not required for the first release                                                                                                                     |
| R7  | Re-solving while dragging could stutter                              | Medium, medium        | Debounce, connectivity hash skips unchanged netlists, worker, cancellation, cache                                                                                                                    |
| R8  | Quality of SVG instruments and parts                                 | Medium, high          | Draw parts from parameters in code, hire or assign design time early, review at the end of Phase 2                                                                                                   |
| R9  | Educational correctness (instrument behaviour, defaults)             | Medium, high          | Specs as data with the figures shown in the UI, review by an EEE lecturer before each phase is accepted                                                                                              |
| R10 | The damage model is read as a thermal simulation                     | Medium, low           | Name it a threshold model on each part's data panel, give the thresholds                                                                                                                             |
| R11 | A pointer-first spatial UI excludes keyboard and screen-reader users | High, high            | Keyboard parity as an acceptance test from Phase 2, the Connections form as in the Designer                                                                                                          |
| R12 | PDF generation fails on fonts or SVG                                 | Medium, medium        | Spike first, HTML print fallback                                                                                                                                                                     |
| R13 | Two "Lab" names confuse students                                     | High, low             | Decision D1                                                                                                                                                                                          |
| R14 | Large documents or heavy solves used to attack the API               | Medium, medium        | Schema limits, size caps, worker timeouts, rate limits, and server-side solves only for measurement and submit                                                                                       |
| R15 | Datasheet-derived parameters and artwork raise licensing questions   | Low, medium           | Parameters are facts from public datasheets and are listed with sources. All artwork is original                                                                                                     |
| R16 | Scope creep from the very large prompt                               | High, high            | The phase gate. A part or experiment is added only with its model, its test and its documentation                                                                                                    |
| R17 | An engine change breaks existing Designer or Solver results          | Low, high             | Changes are additive, the existing 480-test suite and the nightly property search must stay green, `ENGINE_VERSION` is bumped when numerics change                                                   |

## 7. Integration strategy

1. **Additive only.** New feature folder, new route group, new packages (`lab-core`, `lab-experiments`), new tables. Existing tables, routes and pages are not changed, apart from one sidebar entry and the label change in D1.
2. **Feature flag.** `VITE_VIRTUAL_LAB` (build time) and `VIRTUAL_LAB` (server) hide the module until Phase 6 is accepted. Routes and navigation are absent when off.
3. **Engine.** Changes are additive, versioned, tested, and run through the nightly property search. `lab-core` depends on `circuit-engine`, never the reverse.
4. **Schemas.** New files in `packages/schemas`. The existing parts are untouched.
5. **Database.** One additive migration in Phase 2. The CI migration-diff check applies. Data export and account deletion are extended and tested in the same migration.
6. **i18n.** Every new file is added to the ratchet on the day it is written.
7. **CI.** New package tests join `verify`. Playwright adds the bench flows to the existing three-browser run. The nightly workflow adds the larger random-bench search.
8. **Documentation.** `docs/virtual-lab/` gains a progress document updated at the end of each phase (the master prompt's rule 20).
9. **Accounts.** The bench works signed out with local storage. Saving to the account uses the existing sign-in and the Projects pattern.
10. **Learning link.** Lessons and calculators can link to an experiment by slug later, with no schema change.

## 8. What I need from you

Answer D1 to D10 in `00-README.md`, in particular:

- **D1** the name clash with the existing "Simulation Lab".
- **D4** the component scope for the first accepted release.
- **D5** digital simulation timing.
- **D8** whether deployment stays excluded.

Also helpful: whether you have access to an EEE instructor for the spec reviews in R9, and whether someone can produce or review the part and instrument artwork.

Phase 2 will not begin until you approve.

# EEE Circuit Studio: Product Requirements Document

Status: **Draft for approval (Phase 1)** · Date: 2026-12-13

## 1. Purpose

EEE Circuit Studio is a web platform where university-level EEE students draw circuits, solve them with named analysis methods and theorems, simulate them over time or frequency, and learn from the worked solutions. Every number shown to the user comes from a deterministic solver that checks its own result. Explanations of the steps are generated from the solver's records, not by a language model.

## 2. Goals and non-goals

### Goals

1. Numerical results the user can trust: each result is verified (KCL, KVL, power balance, residual) before it is labelled "verified".
2. Show the working. Every solver returns a structured, step-by-step solution, not only a final value.
3. An editor that models electrical connectivity correctly: wires cross without connecting unless there is an explicit junction.
4. One engine, used by the editor, theorem solvers, simulator, problem solver and calculators.
5. A professional CAD-style interface for desktop and laptop, usable on tablet.

### Non-goals (for v1)

- Replacing SPICE for professional IC or PCB design.
- Real-time multi-user editing (the data model leaves room for it; see ADR-009 in `02-architecture.md`).
- Image-to-circuit recognition (only the upload slot and the architecture hook).
- Layout/PCB, RF/S-parameters, and mixed-signal simulation.
- Any LLM-produced numerical result.

## 3. Personas

| Persona               | Needs                          | Key features                                            |
| --------------------- | ------------------------------ | ------------------------------------------------------- |
| Undergraduate student | Check homework, understand why | Designer, step-by-step mode, solver, practice           |
| Instructor            | Build examples, assign checks  | Designer, export (PNG/SVG/PDF/JSON), reports, lessons   |
| Hobbyist              | Try a design quickly           | Designer, DC/AC/transient, calculators                  |
| Researcher            | Reproducible results, exports  | Engine API, saved runs with engine version, JSON export |

## 4. Scope by release

| Release        | Contents                                                                                                                                                                                                             |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **v0.1 (MVP)** | Designer (linear components), DC analysis via MNA, Ohm/KCL/KVL/series-parallel/dividers/power, Thevenin, Norton, Superposition, Max Power Transfer, solution traces, verification, local save/load, core calculators |
| **v0.2**       | AC phasor analysis, frequency sweep, transient (R, L, C, sources, switches), plots, remaining theorems, nodal/mesh/supernode/supermesh methods                                                                       |
| **v0.3**       | Accounts, projects, folders, versions, autosave, dashboard                                                                                                                                                           |
| **v0.4**       | Learning Center, step-by-step learning mode, practice, full calculator suite, Problem Solver                                                                                                                         |
| **v0.5**       | Nonlinear devices (diode family, BJT, MOSFET) via Newton-Raphson; Module C (electronics)                                                                                                                             |
| **v1.0**       | Modules A, B, D, E, reports (PDF), hardening, deployment                                                                                                                                                             |

The order differs from the master prompt's phases in one respect: the editor saves to browser storage (IndexedDB) and to JSON files from Phase 3 onward, so the designer and engine can be used and tested before accounts exist in Phase 7.

## 5. Functional requirements

Priority: **M** = must (in its release), **S** = should, **C** = could. "Rel" is the release from section 4.

### 5.1 Circuit Designer (FR-D)

| ID     | Requirement                                                                                                                                                                                            | Pri | Rel |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- | --- |
| FR-D1  | Categorised, searchable, expandable component library (basic, semiconductor, AC, advanced)                                                                                                             | M   | 0.1 |
| FR-D2  | Drag a component from the library onto the canvas                                                                                                                                                      | M   | 0.1 |
| FR-D3  | Each component has named terminals; wires connect terminal to terminal or terminal to junction                                                                                                         | M   | 0.1 |
| FR-D4  | Crossing wires do **not** connect. A connection exists only at a terminal or an explicit junction dot. Dropping a wire end on the middle of another wire creates a junction automatically and shows it | M   | 0.1 |
| FR-D5  | Snap to grid (toggle, configurable size)                                                                                                                                                               | M   | 0.1 |
| FR-D6  | Orthogonal auto-routing of wires; manual waypoint editing                                                                                                                                              | M   | 0.1 |
| FR-D7  | Rotate (90° steps) and flip (horizontal/vertical)                                                                                                                                                      | M   | 0.1 |
| FR-D8  | Multi-select (box and shift-click), move, copy, paste, duplicate, delete                                                                                                                               | M   | 0.1 |
| FR-D9  | Undo/redo with at least 200 steps per session                                                                                                                                                          | M   | 0.1 |
| FR-D10 | Zoom (wheel, buttons, fit-to-content) and pan                                                                                                                                                          | M   | 0.1 |
| FR-D11 | Property editor: reference designator, value with SI prefixes (`4.7k`, `10u`), tolerance, power rating, per-type parameters                                                                            | M   | 0.1 |
| FR-D12 | Rename components; reference designators must be unique (R1, R2, ...), auto-assigned on placement                                                                                                      | M   | 0.1 |
| FR-D13 | Display labels and values on the canvas, individually toggleable                                                                                                                                       | M   | 0.1 |
| FR-D14 | Display voltage/current annotations from the last analysis                                                                                                                                             | M   | 0.1 |
| FR-D15 | Live validation: unconnected terminals, no ground, wire shorting two sources, floating sub-circuits, invalid values                                                                                    | M   | 0.1 |
| FR-D16 | Named net labels (two labels with the same name are one node)                                                                                                                                          | S   | 0.1 |
| FR-D17 | Save and load as JSON; autosave to browser storage                                                                                                                                                     | M   | 0.1 |
| FR-D18 | Export PNG, SVG, PDF                                                                                                                                                                                   | M   | 0.2 |
| FR-D19 | Select analysis ports (two terminals/nodes) by clicking on the canvas, for Thevenin/Norton/max power                                                                                                   | M   | 0.1 |
| FR-D20 | Symbol standard setting: ANSI/IEEE or IEC                                                                                                                                                              | S   | 0.2 |
| FR-D21 | Minimap, rulers, grid-visibility toggle                                                                                                                                                                | C   | 0.3 |
| FR-D22 | Copy/paste between projects                                                                                                                                                                            | S   | 0.3 |

### 5.2 Components (FR-C)

Components are placed from the library in Phase 3 regardless of engine support. The engine returns `E_UNSUPPORTED_ELEMENT` for a component whose model is not yet implemented. It does not approximate. Full terminal and parameter tables are in `03-circuit-engine.md` section 4.

| Tier         | Components                                                                                                                                                      | Engine release                                                                  |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| T1 linear    | R, C, L, DC V, DC I, ground, wire, open, short, AC V, AC I, switch, ideal transformer, coupled inductors, ideal op-amp, VCVS, VCCS, CCVS, CCCS, ideal amplifier | 0.1 (R, V, I, dependent sources, op-amp), 0.2 (C, L, AC, switches, transformer) |
| T2 nonlinear | Diode, Zener, LED, BJT NPN/PNP, MOSFET N/P                                                                                                                      | 0.5                                                                             |
| T3           | Relay (coil dynamics plus contact), real op-amp macro-model                                                                                                     | 0.6 and later                                                                   |

### 5.3 Analysis and theorem solvers (FR-A)

| ID     | Requirement                                                                                                                                                                                        | Pri | Rel                                          |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | -------------------------------------------- |
| FR-A1  | **Fundamentals:** Ohm's law, KCL, KVL, series, parallel, series-parallel reduction, voltage divider, current divider, power, energy                                                                | M   | 0.1                                          |
| FR-A2  | **Methods:** nodal, mesh, loop, branch current, supernode, supermesh, equivalent resistance. MNA is the general solver; each named method also reports its own equations                           | M   | 0.1 (MNA, nodal, equivalent R), 0.2 (others) |
| FR-A3  | **Thevenin:** port selection, load removal, Vth, Rth, dependent-source handling, equivalent circuit, reconnect load, load V and I, all steps                                                       | M   | 0.1                                          |
| FR-A4  | **Norton:** Isc, Rn, equivalent circuit, load V and I, Thevenin-Norton cross-check                                                                                                                 | M   | 0.1                                          |
| FR-A5  | **Superposition:** one independent source active at a time, dependent sources retained, sum equals full solution                                                                                   | M   | 0.1                                          |
| FR-A6  | **Maximum power transfer:** RL = Rth (DC), ZL = Zth* (AC), Pmax, P-versus-RL curve                                                                                                                 | M   | 0.1 (DC), 0.2 (AC)                           |
| FR-A7  | **Source transformation, Millman, Reciprocity, Compensation, Substitution**                                                                                                                        | M   | 0.2                                          |
| FR-A8  | Each theorem result contains: theory text, formula, circuit interpretation, steps, equivalent diagram data, final answer, verification                                                             | M   | per theorem                                  |
| FR-A9  | Each theorem checks its own applicability (linear, bilateral, no nonlinear elements, etc.) and refuses with a stated reason when not applicable                                                    | M   | per theorem                                  |
| FR-A10 | Handle independent and dependent sources, multiple loops and nodes, reference-ground selection, floating circuits                                                                                  | M   | 0.1                                          |
| FR-A11 | Detect and report singular or unsolvable circuits with a **structural cause** (voltage-source loop, current-source cut-set, floating sub-network, no ground) rather than only "matrix is singular" | M   | 0.1                                          |
| FR-A12 | Verification block for each result: max KCL residual, max KVL residual, power balance, linear-system residual, and theorem identities (Vth = In·Rth, Rth = Rn, P = VI)                             | M   | 0.1                                          |

### 5.4 DC and AC analysis (FR-X)

| ID    | Requirement                                                                                                                                                                                                   | Pri | Rel |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | --- |
| FR-X1 | DC operating point: node voltages, branch currents, power per element, total supplied and dissipated power, equivalent resistance seen by a source or port. Capacitors are open and inductors are short at DC | M   | 0.1 |
| FR-X2 | AC phasor analysis at a single frequency: complex node voltages and branch currents, magnitude and phase, impedance and admittance per element                                                                | M   | 0.2 |
| FR-X3 | Active (P), reactive (Q), apparent (S) power, power factor, per element and total, with S² = P² + Q² check                                                                                                    | M   | 0.2 |
| FR-X4 | Frequency sweep (linear/log): Bode magnitude and phase for a chosen output                                                                                                                                    | M   | 0.2 |
| FR-X5 | Phasor diagram visualisation                                                                                                                                                                                  | S   | 0.2 |
| FR-X6 | Circuits whose sources have different frequencies are rejected for phasor analysis with an explanation, and are directed to transient simulation                                                              | M   | 0.2 |

### 5.5 Simulation (FR-S)

| ID    | Requirement                                                                                                                     | Pri | Rel |
| ----- | ------------------------------------------------------------------------------------------------------------------------------- | --- | --- |
| FR-S1 | Transient analysis with trapezoidal integration, configurable stop time and time step                                           | M   | 0.2 |
| FR-S2 | Run, pause, stop, reset, speed control. Pause and resume without re-solving from t = 0                                          | M   | 0.2 |
| FR-S3 | Animated current flow along wires, voltage polarity, node voltages, element power, stored energy (½CV², ½LI²)                   | M   | 0.2 |
| FR-S4 | Plots: v(t), i(t), p(t), frequency response, capacitor charge/discharge, inductor response, RLC damping, per selected component | M   | 0.2 |
| FR-S5 | Energy conservation check over the run (source energy = dissipated + stored change, within tolerance)                           | M   | 0.2 |
| FR-S6 | Adaptive time step and event handling for switches                                                                              | S   | 0.3 |
| FR-S7 | Newton-Raphson for nonlinear elements with convergence diagnostics                                                              | M   | 0.5 |

### 5.6 Engineering modules (FR-M)

Each module is a self-contained feature package (calculators, small interactive tools, lessons). Modules are built after the core and are implemented as pure-function libraries with unit tests against textbook values.

| Module                 | Contents                                                                                                                                                                   | Rel        |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| A. Electrical machines | Transformer equivalent circuit, efficiency, regulation; DC machine fundamentals; induction motor equivalent circuit; synchronous machine fundamentals; torque-speed curves | 1.0        |
| B. Power systems       | Single/three-phase power, star-delta, transmission line (short/medium/long), PF correction, per-unit, symmetrical fault and short-circuit calculations                     | 1.0        |
| C. Electronics         | Diode circuits, rectifiers, clippers/clampers, BJT and MOSFET biasing, amplifiers, op-amp configurations, filters, oscillators                                             | 0.5 to 1.0 |
| D. Digital electronics | Gates, Boolean algebra, truth tables, K-maps, combinational and sequential circuits, flip-flops, counters, MUX/DEMUX                                                       | 1.0        |
| E. Signals and systems | Signal generation, Fourier series, Laplace transform calculator, convolution, basic system response                                                                        | 1.0        |

Control Systems is listed in the Learning Center subjects but has no module in the master prompt. It is treated as lessons only for now (open question Q6).

### 5.7 Learning Center (FR-L)

| ID    | Requirement                                                                                                                                                                                                                 | Pri | Rel |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | --- |
| FR-L1 | Ten subjects from the master prompt, each containing lessons                                                                                                                                                                | M   | 0.4 |
| FR-L2 | Lesson structure: concept, definitions, equations (KaTeX), diagrams, worked examples, applications, common mistakes, practice problems                                                                                      | M   | 0.4 |
| FR-L3 | Lessons are authored as Markdown with front-matter and embedded circuit documents, versioned in the repository, not stored in the database                                                                                  | M   | 0.4 |
| FR-L4 | **Step-by-step learning mode:** solver trace is revealed one step at a time. The student enters their answer for the step, the app compares it with the solver's value within tolerance and units, then reveals the working | M   | 0.4 |
| FR-L5 | Practice problems with parameterised values (seeded random variants) and automatic marking by the solver                                                                                                                    | M   | 0.4 |
| FR-L6 | Progress tracking per lesson, per-topic scores                                                                                                                                                                              | M   | 0.4 |
| FR-L7 | Personal notes attached to a lesson or project                                                                                                                                                                              | S   | 0.4 |

### 5.8 Calculator suite (FR-K)

All 20 calculators from the master prompt, as pure functions in `packages/calculators`. Each calculator declares: id, name, formulas (LaTeX), variables with units, input validation, and returns result plus calculation steps. They run in the browser, work offline, and share code with the engine and with Learning Center practice marking.

| ID    | Requirement                                                                                                                                               | Pri | Rel |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | --- |
| FR-K1 | Core set: Ohm, resistor colour code, reactance, impedance, resonance, RC/RL time constant, dividers, dB                                                   | M   | 0.1 |
| FR-K2 | Remaining calculators: capacitor, inductor, RLC, three-phase power, transformer, power factor, efficiency, frequency conversion, complex numbers, phasors | M   | 0.4 |
| FR-K3 | Solve for any one unknown where the formula allows it                                                                                                     | S   | 0.4 |

### 5.9 Circuit Problem Solver (FR-P)

| ID    | Requirement                                                                                                                                                                                                                               | Pri | Rel |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | --- |
| FR-P1 | Pick a known configuration from templates (divider, bridge, T/pi network, RLC, ...), enter values, choose unknown                                                                                                                         | M   | 0.4 |
| FR-P2 | Solver pipeline: validate, list knowns/unknowns, check solvability, recommend method with reason, calculate, show steps, explain                                                                                                          | M   | 0.4 |
| FR-P3 | Free-text problem entry: an LLM may translate the text into a **structured draft** (components, values, unknown). The user reviews and confirms it in a form before the solver runs. The LLM never receives the job of computing a number | S   | 0.6 |
| FR-P4 | Circuit image upload: the file is stored and the UI shows "recognition not available yet". No recognition is attempted                                                                                                                    | C   | 0.4 |
| FR-P5 | Optional AI plain-language explanation, generated from the solution trace, labelled "AI-generated", with an automated check that every number in the text appears in the trace (section 7 of `03-circuit-engine.md`)                      | S   | 0.6 |

### 5.10 Dashboard (FR-B)

Widgets: circuits created (count), recent projects, saved simulations, recently used calculators, learning progress, completed lessons, practice scores, favourite tools. Quick actions: New Circuit, Open Designer, Solve a Circuit, Start Simulation, Open Calculator, Continue Learning. Rel 0.3.

### 5.11 Accounts and projects (FR-U)

| ID    | Requirement                                                                                                                            | Rel                       |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| FR-U1 | Register, log in, log out, password reset by e-mail, profile                                                                           | 0.3                       |
| FR-U2 | Projects: create, rename, duplicate, delete (soft delete with trash), folders, move                                                    | 0.3                       |
| FR-U3 | Versions: manual snapshots with label, periodic automatic snapshots, restore (restore creates a new version, never overwrites history) | 0.3                       |
| FR-U4 | Autosave: debounced draft save with revision check; shows "Saving / Saved / Offline / Conflict"                                        | 0.3                       |
| FR-U5 | Export a project (JSON), import a project (JSON, validated and migrated by schema version)                                             | 0.1 (file), 0.3 (account) |
| FR-U6 | Favourite components and tools, simulation history, learning progress, personal notes                                                  | 0.3                       |
| FR-U7 | Delete account and all data                                                                                                            | 0.3                       |

## 6. Non-functional requirements

| ID     | Category             | Requirement                                                                                                                                                                                                                                                                                                             | How it is checked                      |
| ------ | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| NFR-1  | Accuracy             | DC and AC solutions agree with reference values to a relative error ≤ 1e-9 for well-conditioned circuits (condition number < 1e8). Transient solutions agree with closed-form RC/RL/RLC responses to ≤ 0.1% at the default step                                                                                         | Golden-value tests (section 8)         |
| NFR-2  | Self-verification    | A result is flagged `verified: true` only if all its checks pass tolerances: KCL residual at each node ≤ 1e-9 × the sum of branch-current magnitudes at that node, power balance ≤ 1e-9 relative (exact definitions in `03-circuit-engine.md` section 12). Otherwise it is shown as "unverified" with the failing check | Unit tests; UI                         |
| NFR-3  | Performance, solving | DC/AC solve of a 200-node circuit < 100 ms in the browser; 1,000 nodes < 2 s (dense LU first, sparse solver if measurements demand it)                                                                                                                                                                                  | Benchmark script in CI                 |
| NFR-4  | Performance, UI      | Editor holds 60 fps panning and zooming at 500 components and 800 wires on a mid-range laptop. Property edits re-render only the affected component                                                                                                                                                                     | Profiler checks, e2e perf test         |
| NFR-5  | Performance, plots   | Plots with up to 100k samples remain interactive via decimation (LTTB) to ≤ 2,000 drawn points                                                                                                                                                                                                                          | Manual and automated check             |
| NFR-6  | Responsiveness       | Analysis runs in a Web Worker. The UI thread is never blocked by a solve                                                                                                                                                                                                                                                | Code review; test                      |
| NFR-7  | Reliability          | Unsupported or invalid circuits produce structured diagnostics (code, message, involved element ids). The API never returns a 500 for user-caused input                                                                                                                                                                 | API tests                              |
| NFR-8  | Security             | Argon2id password hashing, short-lived access tokens, rotated refresh tokens in HttpOnly cookies, Zod validation at every API boundary, rate limiting, CORS allow-list, Helmet, parameterised queries via Prisma, body size limits, server-side engine limits (max nodes, max time steps, wall-clock timeout)           | Security tests; dependency audit in CI |
| NFR-9  | Privacy              | Users can export and delete their data. No third-party analytics without opt-in. LLM calls (when enabled) send solver traces, never account data                                                                                                                                                                        | Review                                 |
| NFR-10 | Accessibility        | WCAG 2.2 AA target: keyboard operation of all controls including placing and wiring components by keyboard (section 7 of `06-ui-ux-spec.md`), visible focus, contrast ≥ 4.5:1, equations with accessible text                                                                                                           | axe in CI plus manual audit            |
| NFR-11 | Compatibility        | Current and previous major versions of Chrome, Edge, Firefox, Safari. Designer targets ≥ 1280 px wide, other pages responsive from 360 px                                                                                                                                                                               | Playwright matrix                      |
| NFR-12 | Maintainability      | TypeScript strict mode; ESLint and Prettier; engine package has no DOM or Node imports; ≥ 90% line coverage on `circuit-engine`, ≥ 70% elsewhere                                                                                                                                                                        | CI coverage gate                       |
| NFR-13 | Portability          | Everything runs from `docker compose up`                                                                                                                                                                                                                                                                                | Compose smoke test in CI               |
| NFR-14 | Observability        | Structured JSON logs with request ids, health and readiness endpoints, error tracking hook                                                                                                                                                                                                                              | Review                                 |
| NFR-15 | Data integrity       | Documents carry `schemaVersion`; migrations are pure functions with tests. Autosave uses optimistic concurrency so a stale tab cannot overwrite newer work silently                                                                                                                                                     | Tests                                  |
| NFR-16 | Internationalisation | English in v1. Strings go through a single i18n layer so other languages can be added                                                                                                                                                                                                                                   | Review                                 |
| NFR-17 | Reproducibility      | A saved run stores the engine version, so the same inputs can be re-solved and compared                                                                                                                                                                                                                                 | Test                                   |

## 7. Success metrics

- 100% of the golden-value test corpus passes at tolerance (corpus size target: ≥ 150 circuits by v1.0).
- Zero known cases where a result is shown as verified while violating KCL or power balance.
- A new user places, wires, and solves a voltage divider in under 3 minutes (usability test, 5 participants, by v0.1 beta).
- Editor interaction latency p95 under 50 ms at 500 components.

## 8. Assumptions

1. The initial audience reads English and uses SI units.
2. Hosting is a container platform with PostgreSQL available (not yet chosen).
3. Lesson and practice content will be authored by the team, with instructors reviewing it. Content volume is a schedule risk (see `07-roadmap-risks-testing.md`).
4. Lumped, linear, time-invariant analysis is the core. Nonlinear and time-varying behaviour is handled by the simulator only.
5. Ideal elements (ideal op-amp, ideal transformer, ideal switch) are the default models. Non-ideal behaviour is explicit parameters, and unmodelled effects are documented in the UI.

## 9. Open questions for approval

See `00-README.md`, section "Decisions needed from you".

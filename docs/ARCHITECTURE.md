# Architecture

Part 1 describes the system **as it is built** (verified against the source at commit `95219a2`). Part 2 recommends where
it should go. The original design documents (`docs/02-architecture.md`, `docs/virtual-lab/05-software-architecture.md`)
remain the record of what was decided; this document supersedes them where they differ from the code.

The recommendation is a **modular monolith**: one web application, one API, one database, and shared packages with enforced
dependency direction. No service needs to be split out. The only separate process is the existing worker pool for solves,
which is a thread pool inside the API, not a service.

---

## Part 1. As built

### 1.1 Deployment shape

```
 Browser (React SPA)                      Server (one Node process)                   Data
 ┌───────────────────────────┐            ┌─────────────────────────────┐            ┌────────────┐
 │ UI (features/*)           │  HTTPS     │ Express routes              │  Prisma    │ PostgreSQL │
 │ zustand stores            │──────────▶│  → controllers → services   │──────────▶│ 17 models  │
 │ Web Workers: engine,      │  JSON,     │  → Store (Prisma | memory)  │            └────────────┘
 │   bench solver            │  problem+  │ Analysis worker pool        │
 │ localStorage (drafts)     │  json      │  (worker_threads, timeout)  │            Mailpit (dev mail)
 └───────────────────────────┘            └─────────────────────────────┘
        nginx serves the built SPA and proxies /api (docker/nginx.conf, Content-Security-Policy)
```

Everything runs from `docker compose`. Solves run in the browser (Web Worker) for interactivity and on the server
(`apps/api/src/analysis`) when a result is saved against a project, so a saved run does not depend on trusting the
browser. The Virtual Lab's results are **not** re-solved on the server (finding F2, F-gap in section 1.6).

### 1.2 Package dependency graph

```
              ┌───────────────┐
              │ circuit-engine│  no dependencies
              └───────┬───────┘
        ┌─────────────┼──────────────┬───────────────┐
        ▼             ▼              ▼               ▼
   calculators     lab-core       schemas ◀──── (also imports lab-core types)
   (no engine)        │              │
                      ▼              │
              lab-experiments        │
                      │              │
        ┌─────────────┴──────┬───────┴───────┐
        ▼                    ▼               ▼
     apps/web             apps/api        content (standalone)
```

Rules that hold today and that ESLint enforces (`eslint.config.js`): the engine imports nothing from the workspace;
`lab-core` imports only the engine; no package imports an app; `lab-core` source files import no `node:*` modules (so
they run in a browser); the web app imports packages only through their public index.

### 1.3 Modules

| Module                                | Responsibility                                                                                              | Key files                                                                 |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| **circuit-engine**                    | Pure functions. No I/O, no clock, no randomness except where a seed is passed.                              | `src/index.ts`                                                            |
| ├ model, units, complex               | Component catalogue (`model/elements.ts`), SI formatting and parsing, complex numbers                       | `model/`, `units/`, `complex/`                                            |
| ├ schematic                           | Document, commands, undo history, geometry and hit-testing, wire flow                                       | `schematic/`                                                              |
| ├ compile                             | Schematic → `Circuit` by union-find over terminals, wires, junctions and labels                             | `compile/compile.ts`                                                      |
| ├ linalg, mna                         | Dense LU with scaling and ordering; real and complex MNA assembly                                           | `linalg/lu.ts`, `mna/assemble.ts`, `mna/linear.ts`                        |
| ├ structure, diagnostics              | Structural checks before solving; typed diagnostics with codes                                              | `structure/dc.ts`, `structure/ac.ts`                                      |
| ├ analysis                            | DC, AC, sweeps, transient                                                                                   | `analysis/`                                                               |
| ├ nonlinear                           | Device equations and stamps, Newton with limiting, gmin and source stepping                                 | `nonlinear/devices.ts`, `newton.ts`                                       |
| ├ verify                              | Independent KCL, KVL, power and residual checks; the "verified" marker                                      | `verify/`                                                                 |
| ├ theorems, methods, fundamentals     | Teaching solvers with step traces, cross-checked against MNA                                                | `theorems/`, `methods/`, `fundamentals/`                                  |
| └ templates, marking                  | Parametrised practice problems and answer marking                                                           | `templates/`, `marking/`                                                  |
| **lab-core**                          | Virtual Lab domain, no React                                                                                | `src/index.ts`                                                            |
| ├ document, history                   | `BenchDocument`, edits as a command union (`applyEdit`), undo and redo                                      | `document.ts`, `history.ts`                                               |
| ├ breadboard, connectivity, placement | Board models, hole strips, net resolution, seating rules                                                    | `breadboard.ts`, `connectivity.ts`, `placement.ts`                        |
| ├ catalogue, instruments              | Part and instrument definitions, panel settings, DMM, PSU, generator and scope models                       | `catalogue.ts`, `instruments.ts`                                          |
| ├ netlist                             | Bench → engine `Circuit` per electrical island; wiring of instruments and parts                             | `netlist.ts`                                                              |
| ├ simulate                            | Settle loop (supply limiting, fuses, damage, logic, auto-range), instrument displays, findings, write-backs | `simulate.ts`                                                             |
| ├ models                              | Op-amp, regulator, 74LS logic kernel, semiconductor parameters, ratings                                     | `opamp.ts`, `regulator.ts`, `logic.ts`, `semiconductors.ts`, `ratings.ts` |
| └ scope, dynamic, acMeter             | Time grid planning, transient and phasor readings for instruments                                           | `scope.ts`, `scopeSolve.ts`, `dynamic.ts`, `acMeter.ts`                   |
| **lab-experiments**                   | Experiments as data; progress, comparison with a reference, marks, reports                                  | `src/types.ts`                                                            |
| ├ experiments/*                       | 16 experiment files                                                                                         | `experiments/`, `registry.ts`                                             |
| ├ checks, progress, compare           | Step checks, readings, reference comparison and the named mistake rules                                     | `checks.ts`, `progress.ts`, `compare.ts`                                  |
| ├ reference                           | Compile the diagram and solve expected values with the engine                                               | `reference.ts`, `expr.ts`                                                 |
| └ assess, report, pdf                 | Marks, HTML report, PDF report with diagram                                                                 | `assess.ts`, `report.ts`, `pdf.ts`, `pdfDiagram.ts`                       |
| **schemas**                           | zod schemas for requests, saved documents and DTOs, shared by web and API                                   | `src/*.ts`                                                                |
| **apps/api**                          | HTTP API, persistence, authentication, server-run analyses                                                  | `src/app.ts`                                                              |
| **apps/web**                          | The application                                                                                             | `src/app/App.tsx`                                                         |

### 1.4 Data flows

**Designer analysis.**
`SchematicDocument` (designerStore) → `compile()` → `Circuit` → `engine.worker` → `solveDC` / `solveAC` / `solveTransient`
→ `DCResult` with its verification report → `ResultsView` and plots. Saving a run: `POST /projects/:id/simulations`; the
server solves again in a worker thread with a time limit and stores the result with the engine version.

**Virtual Lab.**
`BenchDocument` (benchStore) → `resolveNets` → `compile` (`netlist.ts`: one `Circuit` per island) → engine solve → settle
loop (`settleOnce`, repeated while something changes) → `BenchSolution` → panels, instruments, findings. Then `adopt()` in
`benchStore` writes three things back into the document without an undo step: fuse and part damage (`withDamage`), flip-flop
memory (`withLogic`) and, in assessment mode, noted mistakes (`withMistakes`). Because each write-back leaves the same
bench solving to the same answer, the loop ends after one extra solve.

**Experiment.**
Experiment data → `startBench` (table set out) → student edits → `evaluateProgress` (step checks, task readings from the
current solution, `compareWithReference` by terminal identity) → `assess` → report HTML or PDF. The reference diagram is a
`SchematicDocument` compiled and solved by `solveOperatingPoint`.

### 1.5 Cross-cutting

| Concern       | How it is done                                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Validation    | zod at every HTTP boundary (`validators/`, `middleware/validate.ts`); saved documents validated by `packages/schemas`                      |
| Errors        | Engine returns diagnostics as values. API: `AppError` → problem+json with request id. Web: `PageErrorBoundary` and an error-report hook    |
| Logging       | pino and pino-http, request ids, health endpoint excluded from access logs                                                                 |
| Security      | argon2id, JWT access tokens, rotating refresh tokens with reuse detection, CSRF header, helmet, CORS allow-list, rate limits, CSP in nginx |
| Concurrency   | `If-Match` revision on project and lab-session saves; generation counters for workers                                                      |
| Limits        | Body size, document size (1,000,000 bytes), sessions per user (200), analysis nodes, steps, workers, queue and time                        |
| i18n          | One catalogue and a translator; pseudo-locale for testing                                                                                  |
| Feature flags | `VITE_VIRTUAL_LAB` (build time), `VIRTUAL_LAB` (API, enables lab-session routes)                                                           |

### 1.6 Where the as-built design is weak

These are the architecture-level items; the rest are in [`TECHNICAL_DEBT.md`](TECHNICAL_DEBT.md).

1. **Two circuit models, no bridge** (finding F5). `compile()` and `netlist.ts` both build engine circuits from different
   documents, and device parameters are held in three places: `engine/nonlinear/devices.ts`, `lab-core/semiconductors.ts`
   and `lab-core/ratings.ts`, plus `opamp.ts`, `regulator.ts` and `logic.ts`.
2. **`simulate.ts` does five jobs**: settle loop, instrument displays, finding generation, logic settling and write-back
   helpers (1,589 lines). `netlist.ts` does part expansion and instrument wiring in two long `switch` statements.
3. **The settle loop is the only place state changes.** Memory, damage and range ratchet inside a DC loop. It cannot hold
   state across the steps of a time solve (finding F6).
4. **Experiments read only DMM values at DC** (finding F7).
5. **No server-side model for assessment** (findings F2, F3). Lab sessions are saved documents and nothing more.
6. **A finding needs five edits to add**: the code in `SimFindingCode`, the finding itself, three maps in the web
   (`FINDING_KEY`, `FIX_KEY`, `describeFinding`, and `MISTAKE_NAME` if it is a mistake) and the catalogue. Only one of those
   is enforced by types.

---

## Part 2. Recommended architecture

### 2.1 Principles

1. **Modular monolith.** One deployable API, one SPA. Boundaries are packages and folders with import rules, not networks.
2. **The engine stays pure and dependency-free.** Anything that needs a clock, storage or a user belongs outside it.
3. **One source of truth for each thing**: a part's electrical parameters, a finding's code and words, an instrument's
   description.
4. **Server decides what counts.** The browser may compute and display anything. Marks, submissions and roles are decided
   and stored by the server, which can re-run the same pure code.
5. **Tests against independent references.** A model is accepted when it agrees with something that is not itself: a closed
   form, a data sheet figure or an external simulator's result, recorded in the repository as a fixture.

### 2.2 Target package layout

```
packages/
  circuit-engine      (unchanged: solver, schematic model, theorems, methods)
  device-models  NEW  Component models as data + the macro-models. Moves out of engine/nonlinear/devices.ts parameter
                      tables, lab-core semiconductors.ts, ratings.ts, opamp.ts, regulator.ts, logic.ts. Each model has:
                      terminals, parameters, operating limits, failure behaviour, and a fixture of reference points.
  lab-core            (bench, connectivity, instruments, settle loop; split simulate.ts, see 2.4)
  lab-experiments     (experiment data, framework, assessment rules)
  assessment     NEW  Pure marking and submission checking used by both the API and the web (today part of
                      lab-experiments: assess.ts). Server calls it to re-verify.
  schemas             (unchanged)
  calculators, content (unchanged)
apps/
  web                 (feature folders as now)
  api                 (adds an `assessment` module and role policies, see 2.6)
```

`device-models` is a **recommendation, not an emergency**: it is worth doing when the next model is added (the 555 or a
relay), so the third copy of parameter tables is never written.

### 2.3 Frontend application

- Keep feature-first folders and zustand. Add a rule that a feature imports another feature only through its `index.ts`.
- Split `virtual-lab` state into three stores with one-way dependencies: `benchStore` (document and history),
  `solutionStore` (results and write-back) and `experimentStore`. `adopt()` is the single seam between them.
- One **findings registry** (`features/findings/registry.ts`): for each code, the message key, the fix key, how its
  parameters are formatted, and whether it is a mistake. Both lab panels and the report read it, and a test fails if a code
  in `lab-core` has no entry. This removes the five-edit problem (section 1.6, item 6).
- Responsive rules in one place: define three layout classes (phone below 768 px, tablet 768 to 1100 px, desktop above)
  and give every page a Playwright check at each, with axe.

### 2.4 Circuit editor and Virtual Lab

- **Keep the two document models** (a schematic and a bench are different things) but **add a bridge in the engine's
  terms**: a function `benchToSchematic(bench)` (net-per-wire drawing for export) and `schematicToBench(schematic)` (parts
  dropped on the table, unwired), used for "open in Designer" and "build this on the bench". Both are optional features; the
  architectural point is that both models are converted to the same `Circuit` and verified by the same checks.
- **Wire the Newton solver into the Designer** (finding F1): `checkDcStructure` and `checkAcStructure` should treat the
  nonlinear types as supported for operating point and transient, and AC should linearise around the operating point
  (small-signal). The engine already has everything but the linearisation.
- **Split `lab-core/simulate.ts`** into `settle.ts` (loop and state), `displays.ts` (PSU, DMM, generator displays),
  `findings.ts` (all rules), `logicSettle.ts`. Behaviour must not change; the existing 380 tests and the 300-bench property
  test are the guard.
- **Instrument registry.** Today adding an instrument means editing `catalogue.ts`, two `switch` statements in
  `netlist.ts`, `simulate.ts` and the web art. Describe each instrument as one object (terminals, panel schema, wiring,
  display function, art component) and have those places read the registry.

### 2.5 Electrical simulation engine and component models

- Keep MNA with Newton, dense LU with ordering. Add a **sparse factorisation reused across Newton iterations** only if
  large nonlinear benches matter (finding F8); until then it is an optimisation without a user.
- Add **small-signal AC at an operating point** and **temperature as a parameter** to the model interface, because both are
  needed by the experiments teachers ask for (amplifier gain and bandwidth, diode drift).
- A **mixed-signal event layer** is the one structural addition: a list of timed or conditional events that change element
  state between transient steps (switch closes, relay pulls in, logic output changes after a delay). It removes blocked
  items in F6 (clocked logic, delay, 555, relay). It must be designed once and tested with closed-form cases (an RC with a
  switch, a gate with a known delay). Do not grow the DC settle loop to do this.
- Every model gets a **reference fixture**: operating points copied from a data sheet or produced by ngspice once and stored
  in the repository with the version of the tool. Tests compare to the fixture, not to the model.

### 2.6 Experiment engine, assessment, user management and instructor portal

```
 web ── student ──▶ POST /lab/sessions/:id/submit ──▶ AssessmentService
                         (document, claimed marks)       ├─ loads the experiment (lab-experiments, by slug and version)
                                                         ├─ re-runs checks and readings on the submitted bench
                                                         │   with the same pure code (worker pool, time limit)
                                                         ├─ computes marks (assessment package), stores them
                                                         └─ sets LabSession.status = SUBMITTED (the lock that exists)
 web ── instructor ─▶ /instructor/* ──▶ role policy ──▶ Assignment, Class, Submission, Moderation
```

- **User management.** Keep the current auth. Add `role` enforcement as small policy functions
  (`canView(user, session)`, `canAssign(user, class)`) called by services, not middleware sprinkled on routes. The role
  column already exists.
- **Assessment.** The server re-verifies a submission: it replays the submitted bench through `evaluateProgress` and
  `assess`, so the stored marks come from the server. The browser's number is shown immediately and replaced by the
  server's. The marks weights become **data per experiment or per assignment**, set by the instructor, with the present
  weights as the default.
- **Instructor portal.** New tables: `Class`, `Enrolment`, `Assignment` (experiment slug and version, mode, due date,
  marks weights), `Submission` (session id, server marks, reviewer comments, moderation status). New pages under
  `/instructor`: classes, assignments, class results, a submission viewer that opens the student's bench read-only in the
  Virtual Lab, and a CSV export. No new service.
- **Experiment versions.** An experiment file gets a `version` so a stored submission is marked against the version it was
  taken on.
- **Experiment framework.** Extend `Task.measure` beyond the DMM: `scopeMeasurement` (Vpp, frequency, mean, time), `acVoltage`
  (RMS), `logicLevel`. Extend the reference to solve AC and transient with the engine so expected values come from the
  engine's linear solvers, which are independently verified. This unblocks the rectifier and RC experiments.

### 2.7 What not to do

- **No microservices.** There is no scaling or ownership reason. The worker pool is enough.
- **No new state-management or UI framework.** zustand and Bootstrap are adequate.
- **No second solver.** Use the engine; add an optional comparison with ngspice in tests and nowhere else.
- **No real-time collaboration, image recognition or AI explanations** until the core above is finished; they were
  explicitly deferred in the first design.

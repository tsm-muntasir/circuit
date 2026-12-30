# Project audit

Audit of the EEE Circuit Studio repository at commit `95219a2` (branch `feature/foundation-and-designer`, also `main`).
Nothing was removed or changed in the application while auditing. The only files added are the five documents named in
[`FEATURE_STATUS.md`](FEATURE_STATUS.md), [`ARCHITECTURE.md`](ARCHITECTURE.md), [`TECHNICAL_DEBT.md`](TECHNICAL_DEBT.md),
[`DEVELOPMENT_ROADMAP.md`](DEVELOPMENT_ROADMAP.md) and this one.

## 1. How the audit was done

- **Read the source**: package manifests, the Prisma schema and migrations, every API route, the web router, the engine's
  public index, the lab packages, the CI workflow and the Playwright configuration.
- **Counted**: files, lines, tests, `eslint-disable`, `any`, skipped tests and TODO markers (section 8).
- **Ran what can be run in the audit sandbox** (section 2) and **read the CI log of the last green run** for the rest.
- **Tested claims against the code** where a finding depends on it, for example by following what sets
  `LabSession.status` (finding F2) and what the Designer's DC path does with a diode (finding F1).

Limits of the audit: the sandbox has no Docker, no PostgreSQL, no browser and no network, so the API tests, web tests and
Playwright tests were **not run here**. Their results are taken from CI. No screen was looked at by a person.

## 2. Evidence that the application still runs and its tests pass

Run in the audit sandbox (Node, no install of web or API dependencies):

| Package           | Command                                                      | Result               |
| ----------------- | ------------------------------------------------------------ | -------------------- |
| `circuit-engine`  | `node --test "src/**/*.test.ts"`                             | 534 passed, 0 failed |
| `lab-core`        | `node --test "src/**/*.test.ts"` (with a loader for imports) | 380 passed, 0 failed |
| `lab-experiments` | same                                                         | 146 passed, 0 failed |
| `schemas`         | same                                                         | 75 passed, 0 failed  |
| `calculators`     | same                                                         | 107 passed, 0 failed |
| `content`         | same                                                         | 28 passed, 0 failed  |
| solver benchmark  | `node scripts/bench.ts --check` (`circuit-engine`)           | within budget, below |
| formatting        | `prettier --check .`                                         | clean                |

Solver benchmark, this sandbox: 200 nodes DC 9 ms, AC 27 ms (budget 100); 500 nodes DC 44 ms, AC 225 ms; 1000 nodes DC
202 ms, AC 962 ms (budget 2000 ms). Every case verified.

From the CI run on the last code commit (`9d51805`, green; the commit after it changes only a document): lint, type
checks, format check, dependency audit, Prisma validate, coverage gates, the solver benchmark, and the Docker stack with
Playwright.

| Package                                             | Tests      | Lines | Branches | Functions | Gate         |
| --------------------------------------------------- | ---------- | ----- | -------- | --------- | ------------ |
| `circuit-engine`                                    | 534        | 96.6% | 90.5%    | 94.4%     | 90 / 85 / 90 |
| `lab-core`                                          | 380        | 99.2% | 93.2%    | 97.1%     | 90 / 85 / 90 |
| `lab-experiments`                                   | 146        | 99.2% | 90.1%    | 96.2%     | 70           |
| `calculators`                                       | 107        | 99.4% | 90.1%    | 97.2%     | 70           |
| `content`                                           | 28         | 96.4% | 89.0%    | 97.8%     | 70           |
| `schemas`                                           | 75         | 98.9% | 92.0%    | 100%      | 70           |
| `api`                                               | 324        | 94.4% | 84.8%    | 95.1%     | 70           |
| `web`                                               | 545        | 85.2% | 76.8%    | 82.4%     | 70           |
| browser (Playwright, 3 engines and a phone profile) | 249 passed |       |          |           |              |

The dependency audit reports two low-severity advisories (`esbuild` under the API's build tool `tsup`, and `katex` in
the web app, a production dependency). The build fails only at high severity for production dependencies.

## 3. What the repository is

A TypeScript monorepo (pnpm workspaces) of two applications and seven packages. About 97,000 lines of TypeScript (tests included), 152
commits.

| Part                       | Role                                                                                                                                                              | Source / tests (files) | Lines  |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | ------ |
| `packages/circuit-engine`  | Pure solver library: units, complex numbers, schematic model and commands, compile, MNA, DC/AC/transient, nonlinear devices, theorems, methods, problem templates | 98 / 37                | 24,302 |
| `packages/lab-core`        | Virtual Lab domain: bench document, breadboard, connectivity, instruments, netlist, settle loop, findings, logic, op-amp and regulator models                     | 25 / 21                | 15,127 |
| `packages/lab-experiments` | Experiment data (16), progress and checks, reference comparison, marks, HTML and PDF reports                                                                      | 32 / 6                 | 6,450  |
| `packages/schemas`         | zod schemas shared by the web and the API (requests, documents, lab sessions)                                                                                     | 12 / 6                 | 2,146  |
| `packages/calculators`     | 20 calculators                                                                                                                                                    | 10 / 5                 | 4,719  |
| `packages/content`         | 10 lessons (Markdown) and their parser                                                                                                                            | 6 / 2                  | 1,233  |
| `apps/api`                 | Express 5 API, Prisma/PostgreSQL, JWT sessions, analysis worker pool                                                                                              | 68 / 17                | 11,629 |
| `apps/web`                 | React 19 and Vite single-page app, Bootstrap, zustand                                                                                                             | 143 / 47               | 29,411 |
| `e2e`                      | Playwright and axe                                                                                                                                                | 14 / 8                 | 1,743  |

The design documents are `docs/00` to `docs/14` (main app) and `docs/virtual-lab/00` to `08` (Virtual Lab, with the
build record in `07-progress.md`). They are accurate as a record of decisions. `README.md` is out of date (technical debt
TD-14).

## 4. Findings, in order of consequence

Each finding names where it was found. Priorities and fixes are in [`TECHNICAL_DEBT.md`](TECHNICAL_DEBT.md).

**F1. The Designer cannot solve circuits that contain nonlinear parts, although the engine can.**
`structure/dc.ts` (lines 100 to 112) and `structure/ac.ts` (lines 111 to 125) refuse any element outside
`LINEAR_SUPPORTED_TYPES`, with the message "cannot be solved in a DC analysis yet. Support is planned for release 0.5".
The Newton solver (`nonlinear/newton.ts`, `solveOperatingPoint`) is used only by the transient solver and by the Virtual
Lab (`lab-core/src/netlist.ts`, `lab-experiments/src/reference.ts`). A student can place a diode in the Designer and gets a
message that is no longer true. The relay has no model anywhere: it is in the catalogue and has a drawing.

**F2. The server never learns that a lab experiment was handed in.**
`LabSession.status` can be `SUBMITTED` and the service refuses saves to a submitted session
(`labSession.service.ts` lines 95 and 123), but no code path sets it: `updateLabSessionSchema` accepts only `name` and
`mode` (`packages/schemas/src/lab.ts` line 303), and the web client sends nothing else (`apiClient.ts` line 287). The
submission and the marks live in `doc.experiment.submission` inside the saved document, which the student can edit. The
server-side lock is therefore dead code, and marks are not trustworthy.

**F3. There is no authorization model beyond ownership.**
`UserRole` has `STUDENT`, `INSTRUCTOR` and `ADMIN` in `schema.prisma`, but no route, service or middleware reads a role.
Every route is `requireAuth` plus a query scoped to the user's id, which is correct for what exists. There is no
instructor portal, no assignment, no class and no way for an instructor to see a student's work.

**F4. Most Virtual Lab experiments are not verified against anything independent of the simulator.**
Seven (Ohm's law, colour code, series, parallel, divider loading, KCL node, Wheatstone bridge) have closed-form checks in
`lab-experiments/src/experiments.test.ts`. The other nine take their expected readings from the engine's own solution of a
reference diagram, or from constants written into the experiment that are the model's own figures (3.4 V and 0.25 V logic
levels, the regulator's 5.00 V and 2 V dropout, the amplifier's 7.5 V saturation). The contract test checks that the bench
agrees with the reference, which cannot catch an error that both share. This is the situation rule 14 of the working
rules forbids calling "passed".

**F5. Two circuit representations with no bridge.**
The Designer works on `SchematicDocument` (engine) and compiles it with `compile()`. The Virtual Lab works on
`BenchDocument` (`lab-core`) and builds the engine `Circuit` in its own `netlist.ts`. They share the engine below that
point and nothing above it. An experiment's reference diagram is a `SchematicDocument` but cannot be opened in the
Designer; a Designer circuit cannot be built on the bench.

**F6. The bench is solved as a DC circuit that is settled by repeating, which sets hard limits.**
Logic parts, flip-flop memory, fuses, damage and auto-range all work inside one settle loop (`lab-core/src/simulate.ts`,
`settleOnce`, up to 60 solves). This is simple and testable but means: no propagation delay, no clock from the generator
into logic, no 555 or relay (state that changes during a time solve), a chain of logic deeper than about 55 gates does not
settle, and a scope or AC solve holds each logic output at its settled level. These are architectural limits, not bugs.

**F7. Experiments can only read a multimeter at DC.**
`Task.measure` has three kinds (voltage, current, resistance) read from a DMM, and expected values are solved by
`solveOperatingPoint` only (`lab-experiments/src/reference.ts`). Rectifier, RC-transient and frequency-response
experiments cannot be written. The scope and AC meter exist on the bench but the experiment framework cannot use them.

**F8. Large nonlinear benches miss the 100 ms target.**
The linear solver meets its budgets (section 2). A bench of 200 diodes, each through a resistor, takes 170 to 340 ms
because each Newton iteration factorises the whole matrix, and 400 of them take 0.5 to 1.2 s. Ordinary benches (a few
nonlinear parts) take 5 to 10 ms. The work runs in a worker, so the page does not freeze.

**F9. Responsive and accessibility coverage is thin where the newest code is.**
axe runs on every page in both themes and on the Virtual Lab experiment screens. Responsive behaviour is tested by one
Playwright test (the navigation drawer on a phone). The Virtual Lab has one CSS breakpoint (1100 px) and no tablet or phone
test. No manual screen-reader audit was done. Several screens were never looked at by a person.

**F10. Marks and the assessment design rest on choices nobody has reviewed.**
The weights (70 readings, 15 circuit, 10 practice, 5 answers) and penalties are the author's choice
(`lab-experiments/src/assess.ts`). Which experiments teachers want, in which languages, and who writes the content, were
never decided.

## 5. Strengths worth keeping

- **Self-verifying solver.** Every result is checked by recomputing Kirchhoff's laws, power balance and the matrix
  residual from the element definitions, not from the matrix; a result that fails is marked unverified. Property tests
  repeat this on random circuits (`analysis/dc.property.test.ts`, `lab-core/src/simulate.property.test.ts`, 300 random
  benches).
- **Independent reference tests for the nonlinear devices**: Jacobians against finite differences, and scalar problems
  against bisection (`nonlinear/nonlinear.test.ts`).
- **Clean dependency direction**: the engine has no dependencies; `lab-core` depends only on the engine; the API depends on
  the packages, never on the web app.
- **Strict typing and tidy code**: no `any`, no `@ts-ignore`, no skipped tests, no TODO markers, nine
  `react-hooks/exhaustive-deps` suppressions only.
- **Security basics are in place**: argon2id password hashing, short-lived JWT access tokens with refresh cookies and a
  CSRF header, rate limits on the API and on login, registration and reset, helmet, a Content-Security-Policy in the
  production image, zod validation on every body, query and parameter, problem+json errors, structured logs with request
  ids, a breached-password check.
- **Revision-checked saves** (`If-Match`) for projects and lab sessions, so a stale save cannot overwrite newer work.
- **Instruments are computed**: every reading comes from a solved circuit; no hardcoded values were found in production
  code.

## 6. Area-by-area audit

### 6.1 Frontend

- **Structure.** Feature folders under `apps/web/src/features/` (designer, analysis, lab, solver, problems, learning,
  practice, projects, auth, notes, favorites, runs, virtual-lab), shared `components/`, `hooks/`, `services/`, `stores/`,
  `i18n/`. Routes are declared in `app/App.tsx` (Designer, Solver, Simulation Lab, Learning, Practice, Calculators,
  Projects, Settings, Sign-in and recovery pages, Virtual Lab and its experiments). The Virtual Lab can be switched off at
  build time (`VITE_VIRTUAL_LAB=false`).
- **State.** zustand stores per feature (`designerStore`, `analysisStore`, `benchStore`, `experimentStore`, auth, theme,
  favourites, learning). Documents are immutable values with undo history held in the store. Solves run in Web Workers
  (`analysis/worker/engine.worker.ts`, `virtual-lab/state/solver.worker.ts`) with a generation counter so a stale answer
  is dropped. Persistence is browser storage plus server sync with revision checks.
- **Circuit editor.** SVG canvas, palette, property editor, wire routing, junctions, net labels, undo and redo, keyboard
  placing and wiring, export to image/SVG, JSON import and export, autosave to the account.
- **Virtual laboratory.** SVG bench (`bench/BenchCanvas.tsx`, 387 lines), parts and instrument art, panels for objects,
  properties, connections (typed hole labels, so the bench can be built without a pointer), console, scope, generator,
  sessions, and the experiment panel. Parts are drawn flat from above; there is no 3D view.
- **Breadboard rendering and connectivity.** Rendering is in the web app; the connectivity rules are in
  `lab-core/src/breadboard.ts` and `connectivity.ts`, with no React in them.
- **Responsive.** Bootstrap grid; the sidebar becomes a drawer below 768 px; the Designer has two breakpoints; the
  Virtual Lab has one. See F9.
- **i18n.** One catalogue (`i18n/en.ts`, 1,302 lines) and a pseudo-locale for finding untranslated text. English only.

### 6.2 Backend

- **Architecture.** Express 5; routes (`routes/`) call controllers, which call services, which use a `Store` interface with
  two implementations (`prisma.store.ts` for PostgreSQL, `memory.store.ts` for tests) kept equal by a contract test
  (`test/store.contract.test.ts`, 1,003 lines).
- **API.** 74 routes: auth (register, login, refresh, logout, reset, verify, sessions), users, projects with versions,
  folders, import and export, simulations (server-run analyses saved against a project), notes, favourites, recent tools,
  dashboard, learning progress, practice, lab sessions, stateless analysis endpoints (`/analysis/*`), health, readiness,
  version, and an error-report endpoint.
- **Authentication.** Passwords hashed with argon2id (`security/password.ts`); access tokens signed with `jose`
  (`security/tokens.ts`); refresh tokens are stored as SHA-256 hashes and rotated, and reuse of a rotated token revokes its whole family; the refresh and logout routes require a CSRF header.
- **Authorization.** Ownership only (finding F3).
- **Database.** 17 models and 9 enums in `prisma/schema.prisma`, three migrations. Lab sessions store the whole bench as
  JSON (limit 1,000,000 bytes, 200 sessions per user).
- **Validation.** zod, strict objects, shared with the web through `packages/schemas`.
- **Error handling.** One `AppError` type and an error handler that answers problem+json with a request id.
- **File storage.** None. Reports and exports are generated in the browser. There are no uploads.
- **Experiment and assessment APIs.** None. Experiments are data in `lab-experiments`, read by the browser. A lab session
  stores the bench and the mode; submission and marks are not on the server (findings F2, F3).

### 6.3 Simulation engine

- **Circuit representation.** `SchematicDocument` (placed components, wires, junctions, net labels) compiled by union-find
  into `Circuit` (nodes, elements with named terminals, ports, source map back to the drawing).
- **Method.** Modified nodal analysis, real for DC, complex for AC, companion models for transient, with Newton iteration
  and voltage limiting around it for nonlinear devices. Dense LU with power-of-two scaling, partial pivoting and a
  minimum-degree order above a size threshold.
- **KCL and KVL.** Not assumed: recomputed from the element definitions after every solve (`verify/`), together with power
  balance, the matrix residual and the condition number.
- **Elements.** Resistor, capacitor, inductor, DC and AC sources (sine, square, triangle, sawtooth, pulse), controlled
  sources, ideal op-amp, ideal transformer, coupled inductors, switch, diode, Zener, LED, NPN, PNP, N- and P-MOSFET.
  Relay: catalogue entry only.
- **Analyses.** DC, AC at one frequency, frequency sweep, transient (backward-Euler restart at source jumps, trapezoidal
  after), Newton operating point, and time-domain nonlinear. Theorems and methods are built on the same core and
  cross-checked against it.
- **Stability.** Structural diagnostics before solving (voltage-source loop, current-source cut-set, floating network, no
  DC path), gmin on every node, source stepping and limiting for convergence. A system that cannot be solved returns a
  named diagnostic.
- **Error handling.** Results are values (`status: 'ok' | 'failed'` with diagnostics), never thrown, so a worker cannot be
  taken down by a bad circuit.
- **Gaps.** F1 (nonlinear in the Designer), F6, F8, no small-signal AC around an operating point, no noise, no temperature.

### 6.4 Testing

- **Unit.** 1,270 tests in the packages (section 2), plus 324 for the API and 545 for the web.
- **Integration.** The API runs against PostgreSQL in CI (`store.contract.test.ts` runs the same cases on the memory and the
  Prisma store); the web tests render pages with the real stores.
- **Browser.** 8 Playwright spec files (39 test declarations; the experiment loop makes one test for each experiment), run on Chromium, Firefox and WebKit (249 in all with the mobile profile):
  journeys, flows, performance (pan and zoom smoothness, property edit latency), accessibility, the Virtual Lab and every
  experiment played through the page.
- **Electrical reference tests.** Engine: closed-form RC, RL and RLC, dividers, bridges; bisection for nonlinear devices;
  property tests with independent KCL and power checks. Lab: AT-C, AT-I, AT-S, AT-N and AT-D acceptance tests, and 300
  random benches. Gap: no comparison with an external simulator (for example ngspice) for any device model.
- **Performance.** The solver benchmark (`scripts/bench.ts --check`) fails CI over budget. Browser performance tests
  exist for the Designer and not for the Virtual Lab (finding F9).
- **Accessibility.** axe (WCAG 2.1 A and AA) on every page and, for the Virtual Lab, in both themes, with the experiment
  panel, report and result open. No manual or screen-reader audit.
- **Not covered by anyone**: how any screen looks. Visual checks (screenshots) exist for four documentation images only.

## 7. Risks, prioritised

| #   | Risk                                                                                           | Likelihood | Impact | Finding |
| --- | ---------------------------------------------------------------------------------------------- | ---------- | ------ | ------- |
| R1  | Marks and submissions can be altered by the student, and the server cannot tell                | Certain    | High   | F2, F3  |
| R2  | Experiments pass because model and expected value share constants, hiding a wrong model        | Medium     | High   | F4      |
| R3  | A student meets "planned for release 0.5" on a circuit the engine could solve                  | Certain    | Medium | F1      |
| R4  | Device and macro-model parameters differ from real parts without anyone knowing                | Medium     | Medium | F4      |
| R5  | New experiments needing waveforms, delay or a clock cannot be built without a framework change | Certain    | Medium | F6, F7  |
| R6  | Layouts that were never looked at are broken on a tablet or phone                              | Medium     | Medium | F9      |
| R7  | `simulate.ts` (1,589 lines) and `netlist.ts` (1,034) become hard to change safely              | Medium     | Medium | TD-5    |
| R8  | Large nonlinear benches feel slow                                                              | Low        | Low    | F8      |
| R9  | Content and marks are not accepted by the people who teach with them                           | Medium     | High   | F10     |
| R10 | A production dependency (`katex`) has an advisory                                              | Low        | Low    | TD-12   |

## 8. Code hygiene measurements

| Measure                                 | Result                                                                                                                                                                                                                                                                                            |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `any`, `@ts-ignore`, `@ts-expect-error` | 0                                                                                                                                                                                                                                                                                                 |
| Skipped or todo tests                   | 0                                                                                                                                                                                                                                                                                                 |
| TODO, FIXME, HACK markers               | 0                                                                                                                                                                                                                                                                                                 |
| `eslint-disable` comments               | 9, all `react-hooks/exhaustive-deps`                                                                                                                                                                                                                                                              |
| Source files over 700 lines (not tests) | `lab-core/simulate.ts` 1,589; `i18n/en.ts` 1,302; `engine templates/catalog.ts` 1,157; `engine analysis/transient.ts` 1,149; `lab-core/document.ts` 1,066; `lab-core/netlist.ts` 1,034; `calculators/ac.ts` 994; `api prisma.store.ts` 815; `web ProjectsPage.tsx` 757; `api memory.store.ts` 720 |
| Test files over 900 lines               | `virtual-lab.test.tsx` 1,240; `store.contract.test.ts` 1,003; `simulate.test.ts` 956                                                                                                                                                                                                              |

## 9. What this audit did not do

- It did not run the API, the web tests or Playwright (no install, database or browser here). CI did, green.
- It did not run the application as a user or look at any screen.
- It did not compare any device model with an external simulator or a data sheet.
- It did not review lesson or problem content for correctness, or the experiments for teaching quality.
- It did not review the Docker and nginx configuration beyond the Content-Security-Policy line, or the deployment (excluded).

## 10. Acceptance of this phase

| Criterion                                 | Result                                                                                       |
| ----------------------------------------- | -------------------------------------------------------------------------------------------- |
| Existing application still runs           | Not run here. CI (build, Docker stack, smoke test, Playwright) green on the last code commit |
| Existing tests still pass                 | Yes: all package suites above pass locally; API, web and browser suites pass in CI           |
| No existing feature intentionally removed | Yes. Only documents were added                                                               |
| All major modules documented              | Yes: [`ARCHITECTURE.md`](ARCHITECTURE.md), [`FEATURE_STATUS.md`](FEATURE_STATUS.md)          |
| Technical risks prioritised               | Yes: section 7 and [`TECHNICAL_DEBT.md`](TECHNICAL_DEBT.md)                                  |
| Realistic phase plan                      | [`DEVELOPMENT_ROADMAP.md`](DEVELOPMENT_ROADMAP.md)                                           |

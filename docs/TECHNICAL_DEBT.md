# Technical debt

Priorities: **P0** wrong or unsafe today, fix before building on it. **P1** weakens trust in results. **P2** slows change or
blocks planned features. **P3** tidy when passing. Effort: **S** under a day, **M** a few days, **L** one to three weeks, **XL**
more.

Evidence is from commit `95219a2`. Finding numbers (F1 to F10) are those of [`PROJECT_AUDIT.md`](PROJECT_AUDIT.md).

| ID    | P   | Debt                                                                             | Evidence                                                                                                                                                           | Effort         |
| ----- | --- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- |
| TD-1  | P0  | The Designer refuses nonlinear parts with a message that is no longer true       | `structure/dc.ts` 100-112, `structure/ac.ts` 111-125; `release: '0.5'` for diode, Zener, LED, BJT, MOSFET                                                          | L              |
| TD-2  | P0  | The server never marks or locks a lab submission                                 | `updateLabSessionSchema` has `name` and `mode` only; nothing sets `LabSession.status`                                                                              | L              |
| TD-3  | P0  | Roles exist in the database and are not enforced; no instructor model            | `UserRole` unused in services; no assignment or class tables                                                                                                       | L              |
| TD-4  | P1  | Nine experiments are checked only against the engine or the model's constants    | `experiments.test.ts` has closed forms for seven; `contract.test.ts` for the rest                                                                                  | M              |
| TD-5  | P2  | `simulate.ts` and `netlist.ts` each do too much                                  | 1,589 and 1,034 lines; `netlist.ts` has two long `switch` statements over part and instrument types                                                                | M              |
| TD-6  | P1  | Device and macro-model parameters are in six places, with no data-sheet fixtures | `nonlinear/devices.ts`, `lab-core/semiconductors.ts`, `ratings.ts`, `opamp.ts`, `regulator.ts`, `logic.ts`                                                         | M              |
| TD-7  | P2  | No small-signal AC at an operating point; the relay has no model                 | `LINEAR_SUPPORTED_TYPES` in `mna/linear.ts`; `relay` in `model/elements.ts` and `schematic/geometry.ts` only                                                       | L              |
| TD-8  | P2  | State that changes in time (clock, delay, 555, relay) cannot be modelled         | Logic settles in `simulate.ts` `settleLogic`; scope holds logic at the settled level                                                                               | XL             |
| TD-9  | P2  | Experiment tasks read a DMM at DC only                                           | `types.ts` `Task.measure` has voltage, current, resistance; `reference.ts` calls `solveOperatingPoint` only                                                        | L              |
| TD-10 | P3  | A bench of 200 nonlinear parts takes 170 to 340 ms                               | Dense factorisation at every Newton iteration (`nonlinear/newton.ts`, `analysis/dc.ts`)                                                                            | L              |
| TD-11 | P2  | Responsive and accessibility cover the oldest pages, not the newest              | One responsive test; three breakpoints in `virtual-lab.css` since Phase 3, looked at in CI screenshots but not asserted; axe only, no screen reader; no pinch zoom | M              |
| TD-12 | P3  | Two low-severity advisories: `katex` (production) and `esbuild` (build tool)     | `pnpm audit` in CI: `katex >=0.11 <0.18.2`; `apps__api>tsup>esbuild`                                                                                               | S              |
| TD-13 | P3  | `style-src 'unsafe-inline'` in the Content-Security-Policy                       | `docker/security-headers.conf` line 9                                                                                                                              | M              |
| TD-14 | P2  | README and document set describe a project that stops before the Virtual Lab     | `README.md` line 4 says "Phase 8 done, next is Phase 9 (deployment)"; `docs/00-README.md` says "No application code has been written"                              | S              |
| TD-15 | P2  | Adding a finding needs edits in five places and only some are type-checked       | `SimFindingCode`, `FINDING_KEY`, `FIX_KEY`, `describeFinding`, `MISTAKE_NAME`, `en.ts`                                                                             | S              |
| TD-16 | P3  | Lab sessions have no retention rule and are stored as whole documents            | `purge.ts` has no lab case; up to 1,000,000 bytes × 200 sessions per user                                                                                          | S              |
| TD-17 | P2  | Two browser tests are flaky on CI                                                | `journeys.spec.ts:138` (password reset, Chromium) and `flows.spec.ts:74` (new project, WebKit) each failed once and passed on retry                                | M              |
| TD-18 | P3  | The marks weights are the author's choice                                        | `lab-experiments/src/assess.ts`                                                                                                                                    | S (decision)   |
| TD-19 | P3  | One language                                                                     | `i18n/locales.ts`: `en` and a pseudo-locale                                                                                                                        | M per language |
| TD-20 | P3  | No mail provider is configured; the log mailer is the default                    | `mail/mailer.ts`                                                                                                                                                   | S              |

## Status after Phase 2

| ID    | Now                         | What changed                                                                                                                                                                                                                                |
| ----- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TD-1  | **Mostly done**, one gap    | The engine solves nonlinear circuits in the Designer's paths (`solveOperatingPoint`, small-signal AC, time domain), and the web and API call sites use it. **No web or API test with a device, and the page was not looked at** (new TD-24) |
| TD-6  | Partly                      | A data sheet envelope suite now exists (`lab-core/src/datasheet.reference.test.ts`). The parameters are still in six files                                                                                                                  |
| TD-7  | Half done                   | Small-signal AC is built. The relay still has no model                                                                                                                                                                                      |
| TD-10 | **Done**                    | 200 diodes 273 ms to 63 ms, 400 diodes 540 ms to 170 ms (the Newton iterations were being verified one by one). A CI benchmark gates it                                                                                                     |
| TD-4  | Not started for experiments | The devices have independent checks now; the nine experiments still take their expected values from the engine or the model's constants                                                                                                     |

New debts found during Phase 2:

| ID    | P   | Debt                                                                                               | Evidence                                                                                            | Effort |
| ----- | --- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------ |
| TD-21 | P3  | A transient assembles the whole system at every step, though only the right-hand side changes      | Profile: 19% in `assembleLinear`, 46% in the dense solve with refinement                            | M      |
| TD-22 | P2  | The data sheet limits were entered by the author and their revisions are not recorded              | `datasheet.reference.test.ts` header                                                                | S      |
| TD-23 | P2  | The engine's circuit has no operating limits, so a Designer circuit is not checked against ratings | `compile/circuit.ts`; ratings are in `lab-core/ratings.ts`                                          | M      |
| TD-24 | P1  | No web or API test with a nonlinear part in the analysis path                                      | `analysis/logic/run.ts`, `analysis/jobs.ts` changed; their suites are linear only                   | S      |
| TD-25 | P3  | A floating part on the bench is read as 0 V (the bench turns the structure check off)              | `lab-core/netlist.ts` passes `checkStructure: false`; there is no finding for an IC input left open | S      |

## Detail

### TD-1. Nonlinear parts in the Designer (P0, L)

A student places a diode and presses Analyse. The engine answers `E_UNSUPPORTED_ELEMENT`: "Support is planned for release
0.5". The Newton solver exists and is tested. **Fix**: let `solveDC` take the operating-point path when the circuit has
devices and report it as `kind: 'dc-nonlinear'` with a convergence report; let transient (already able) pass the structure
check; add small-signal AC (TD-7). **Done when** the same diode circuit gives the same operating point in the Designer and on
the bench, and a failed convergence is reported as a failure with the last iterate's residual, not as numbers.

### TD-2. Lab submissions (P0, L)

A submission is a field inside a document the student can edit; the database column that says "submitted" is never written.
**Fix**: `POST /lab/sessions/:id/submit` that re-runs the checks and the marks on the server with the same pure code, stores
the result, and sets the status. The existing lock in `labSession.service.ts` then works. **Done when** a document edited by
hand to claim full marks is marked by the server at its true value.

### TD-3. Roles and the instructor model (P0, L)

See [`ARCHITECTURE.md`](ARCHITECTURE.md) section 2.6. Policy functions called from services, not route middleware.

### TD-4. Independent references for experiments (P1, M)

For each of the nine: a hand calculation or a data-sheet figure in the test, with the arithmetic shown. Logic levels from the
74LS data sheet (typical VOH, VOL), regulator output and dropout from the 7805 data sheet, amplifier gain from 1 + Rf/Rg and
saturation from the LM741 data sheet output swing. A figure that cannot be sourced is labelled "model figure" in the
experiment and in the report.

### TD-5. File size and `switch` statements (P2, M)

Split `simulate.ts` into settle, displays, findings and logic settle; replace the two `switch` statements in `netlist.ts` with
an instrument and part registry. The tests (380 in `lab-core`, plus the 300-bench property test) are the guard; no behaviour
may change.

### TD-6. Model parameters in one place (P1, M)

A `device-models` package or folder with one table per model, its limits, and a fixture file of reference points with the
source of each (data sheet page, or the version of ngspice that produced it). Tests compare the models to the fixtures.

### TD-14. Documents (P2, S)

Rewrite the status paragraph of `README.md`, link the new documents, add a "where things are" table, and mark the first
design documents as history where the code has moved on.

### TD-17. Flaky browser tests (P2, M)

Both failures were timing: a toast or status expected within 5 seconds. Use the retry-with-reason pattern already used for
axe in `virtual-lab-experiments.spec.ts`, and wait on the state the test needs (a network response or an aria-busy value)
instead of a fixed time.

# Development roadmap

Each phase ends with a report in the format of the working rules and **waits for approval** before the next begins. Effort
is in weeks of one engineer working with an agent and is a range, not a promise. Phase 1 (this audit) is done. Phase 2 is the
brief you gave next and is under way; its status is in [`SIMULATION_ENGINE.md`](SIMULATION_ENGINE.md) once written.

The order follows the risks of [`PROJECT_AUDIT.md`](PROJECT_AUDIT.md): results that cannot be trusted first, then what students
see, then what teachers need, then reach.

| Phase | Name                                                          | Weeks  | Depends on | Main risks it removes     |
| ----- | ------------------------------------------------------------- | ------ | ---------- | ------------------------- |
| 1     | Repository audit and architecture                             | done   | -          | Not knowing the state     |
| 2     | Professional simulation engine and its validation             | 3 to 5 | 1          | R2, R3, R4 (partly)       |
| 3     | One circuit model: Designer, bench and engine                 | 3 to 4 | 2          | R3, F5                    |
| 4     | Virtual Lab quality: layout, accessibility, 3D decision       | 2 to 3 | 3          | R6                        |
| 5     | Experiments with independent verification, and waveform tasks | 3 to 4 | 2, 3       | R2, R5                    |
| 6     | Assessment on the server, roles and the instructor portal     | 5 to 7 | 5          | R1, R9                    |
| 7     | Time-dependent parts: clocked logic, 555, relay               | 4 to 6 | 2          | F6                        |
| 8     | Content, languages and release quality                        | 3 to 5 | 6          | R9                        |
| 9     | Deployment                                                    | 1 to 2 | all        | Excluded until you say so |

## Phase 2. Professional simulation engine and its validation (3 to 5 weeks)

The brief is yours; this is how it is divided. Each item ends with a test, not with code.

| Task | Content                                                                                                                                                                                                                                                                                                                                         | Exit test                                                                             |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| 2.1  | **Unified circuit representation**: record what the engine's `Circuit` holds today (terminals, nodes, wires through `sourceMap`, ground, parameters, initial conditions) and add what it lacks: simulation settings and operating limits as data on the circuit; one connectivity rule for schematic and bench, written down and tested on both | The same circuit built as a schematic and as a bench gives identical nodes            |
| 2.2  | **Independent DC reference suite** (hand-calculated and published circuits): dividers, loaded dividers, bridges, dependent sources, Thevenin, Norton, superposition, maximum power                                                                                                                                                              | Each expected value carries its arithmetic; no expected value is read from the engine |
| 2.3  | **Nonlinear**: the Newton path used by the Designer; reported convergence failure (no readings invented); reference points from data sheets (diode, Zener, LED, BJT, MOSFET), op-amp and regulator operating points                                                                                                                             | A circuit that cannot converge returns a failure with a reason and the last residual  |
| 2.4  | **AC reference suite**: RC, RL, RLC, resonance, phase, RMS and peak, frequency response, against closed forms                                                                                                                                                                                                                                   | Magnitude and phase within 1e-9 of the formula                                        |
| 2.5  | **Transient reference suite**: RC and RL charge and discharge, RLC (under, critical and over damped), switching, initial conditions, a rectifier with and without a filter capacitor, with the timestep rule documented                                                                                                                         | Waveform error against the analytic solution bounded and stated                       |
| 2.6  | **Performance**: profile assembly, factorisation, Newton and the time stepping; add benchmarks for nonlinear and transient; optimise only what a profile shows                                                                                                                                                                                  | A benchmark table with budgets enforced in CI                                         |
| 2.7  | **Document** equations, assumptions, methods and limits in `docs/SIMULATION_ENGINE.md`                                                                                                                                                                                                                                                          | The document and the tests say the same thing                                         |

**Status.** Tasks 2.2 to 2.5, 2.6 and 2.7 are done, and 2.3 and 2.1 in part; see [`SIMULATION_ENGINE.md`](SIMULATION_ENGINE.md) and the report that goes with it. Not done: operating limits as data on the circuit (2.1), web and API tests with a device (TD-24), sparse factorisation and incremental assembly (2.6), data sheet revisions (TD-22).

Exit criteria (yours): existing experiments still work; DC and AC pass independent tests; transient waveforms are
plausible and checked; non-convergent circuits give meaningful errors; instruments read real solver outputs; no hardcoded
readings.

## Phase 3. One circuit model (3 to 4 weeks)

- Designer solves nonlinear circuits (TD-1) using the Phase 2 path, including small-signal AC (TD-7).
- `benchToSchematic` and `schematicToBench` (architecture section 2.4): "open this experiment's diagram in the Designer",
  "build this circuit on the bench".
- Split `simulate.ts` and `netlist.ts` (TD-5) and add the findings registry (TD-15). No behaviour change; the 380 lab tests
  and the 300-bench property test must still pass unchanged.
- **Exit**: one diode circuit gives the same operating point from the Designer, the bench and the reference; the refactor
  changes no test.

## Phase 4. Virtual Lab quality (2 to 3 weeks)

**Status.** The bench workspace work of the second Phase 3 (the 2D laboratory) took part of this: tablet and phone layouts, a keyboard shortcut list and a context menu. See [`PHASE3_VIRTUAL_LAB.md`](PHASE3_VIRTUAL_LAB.md). The component library (Phase 4 of the second plan) added 72 library entries; see [`COMPONENT_LIBRARY.md`](COMPONENT_LIBRARY.md). Not done: assertions at each layout, a screen-reader pass, the 3D decision, TD-12, TD-14, TD-17. The AC laboratory (second plan, Phase 6) added a mains supply, a centre-tap transformer, a waveform study and eight experiments (24 in all); see [`AC_LAB.md`](AC_LAB.md). The analog laboratory (second plan, Phase 7) added op-amp offset, bias, slew and current limit, regulator line regulation, current limit and thermal shutdown, the LM317, closed forms for diode, transistor, op-amp and regulator circuits, a frequency-response tab and ten experiments (34 in all); see [`ANALOG_LAB.md`](ANALOG_LAB.md). The digital laboratory (second plan, Phase 8) added an event-driven logic simulator with delays and set-up and hold times, twelve logic ICs, the logic analyzer and a timing diagram on the logic, long gate chains and eight experiments (42 in all); see [`DIGITAL_LAB.md`](DIGITAL_LAB.md). The instruments (second plan, Phase 5) added an analog voltmeter and ammeter, an LCR meter and a logic analyzer, scope persistence and a peak measurement, and a selectable generator output impedance; see [`INSTRUMENTS.md`](INSTRUMENTS.md).

- Three layout classes (phone, tablet, desktop) with a Playwright check and axe at each, for the lab and the experiment pages
  (TD-11). A manual screen-reader pass on the Designer and the bench.
- Decision on 3D: either leave parts flat (nothing to do), or a read-only tilted preview, or true 3D models with a 3D
  library. **Needs your decision**; the last needs a dependency added through the lockfile workflow.
- Flaky browser tests fixed (TD-17), README and document set brought up to date (TD-14), `katex` upgraded (TD-12).
- **Exit**: Virtual Lab usable at 768 px width in tests; no flaky test in ten consecutive CI runs.

## Phase 5. Experiments with independent verification (3 to 4 weeks)

- Independent references for the nine experiments that lack them (TD-4), with the source of each figure.
- Extend `Task.measure` to the scope and the AC meter and the reference to AC and transient solves (TD-9). Then the
  rectifier, the RC transient on the scope, and an RC frequency response become possible.
- Experiment `version` field.
- **Exit**: every experiment's expected values are traceable to a hand calculation, a data sheet figure or an engine linear
  solve that is itself verified; a model figure is labelled as one.

## Phase 6. Assessment, roles, instructor portal (5 to 7 weeks)

Architecture section 2.6. In order: role policies and tests; `submit` endpoint that re-marks on the server (TD-2); marks
weights as data; classes, enrolment, assignments; instructor pages (classes, assignments, class results, submission viewer,
CSV export); moderation notes; audit log entries for each of these.
**Exit**: a student cannot change a mark; an instructor sees only their own classes; every route has a test for a user who
must be refused.
**Needs your decisions**: the marks weights, who may create classes, whether a submission can be reopened.

## Phase 7. Time-dependent parts (4 to 6 weeks)

The event layer in the time solve (architecture section 2.5), then, each with a closed-form test: a switch closing in an RC,
a gate with a known delay, a clock from the generator into a counter, the 555 as an astable (period 0.693 (R1 + 2 R2) C), the
relay with pick-up and drop-out currents.
**Exit**: a 555 astable on the bench has the period of the formula within the tolerance stated.

## Phase 8. Content, languages and release quality (3 to 5 weeks)

- Review of the ten lessons and nineteen problem templates by a person who teaches the subject; the marks weights.
- A second language through the existing catalogue, if wanted (TD-19).
- Retention rule for lab sessions (TD-16); CSP without `unsafe-inline` (TD-13); a mail provider through `SMTP_URL` (TD-20).
- **Exit**: sign-off from the teaching staff on the content and the marks.

## Phase 9. Deployment

Excluded until you say so. When asked: choose a host that runs containers and PostgreSQL, set `JWT_SECRET`, `COOKIE_SECURE`,
`CORS_ORIGINS`, `SMTP_URL`; run migrations; back up; run `scripts/smoke.sh` against it.

## Decisions needed from you

| #   | Decision                                                                 | Needed by |
| --- | ------------------------------------------------------------------------ | --------- |
| D1  | 3D: leave flat, a tilted preview, or true 3D with a library              | Phase 4   |
| D2  | Marks weights and who reviews them                                       | Phase 6   |
| D3  | Instructor model: who creates classes, whether students can join by code | Phase 6   |
| D4  | A Control Systems module (root locus, step response), or lessons only    | Phase 8   |
| D5  | Which languages, and who translates and reviews                          | Phase 8   |
| D6  | Which experiments the teachers want (the 24 now are the author's choice) | Phase 5   |
| D7  | Hosting target                                                           | Phase 9   |

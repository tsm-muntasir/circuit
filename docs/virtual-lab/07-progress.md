# 07. Progress

Updated at the end of each phase (rule 20 of the master prompt). Figures come from the CI run named in each entry. Nothing is listed as passing that did not run.

## Phase 1: specification. Approved.

You approved the architecture and its recommendations (D1 to D10) and confirmed that deployment stays excluded.

## Phase 2: the laboratory workspace. Built, CI green (`verify` and `docker`).

### What was built

| Part                          | Where                                                                                                                          | What it does                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@eee/lab-core` (new package) | `packages/lab-core/src`                                                                                                        | Pure logic with no dependency: geometry (rotation, snapping, boxes), the four breadboard models and the position of every hole, hole lookup by arithmetic, the catalogue of 12 mock parts and 4 mock instruments, the bench document, 12 kinds of edit, undo and redo, the view (zoom about a point, fit), the interaction state machine, the resistor colour code. |
| Bench document schema         | `packages/schemas/src/lab.ts`                                                                                                  | Zod validation of a whole bench: catalogue types, valid property values, unique ids and references, limits. The same schema serves the browser, the file and the API.                                                                                                                                                                                               |
| Sessions API                  | `apps/api/src/{services/labSession.service,controllers/labSession.controller}.ts` and the routes in `routes/account.routes.ts` | Create, list, open, autosave with `If-Match` (409 with the current revision when stale), rename, delete. Ownership enforced in every query. Part of the account export. `VIRTUAL_LAB=false` removes the routes.                                                                                                                                                     |
| Database                      | migration `20261215000000_virtual_lab_sessions`                                                                                | Table `LabSession` and two enums.                                                                                                                                                                                                                                                                                                                                   |
| Bench page                    | `apps/web/src/features/virtual-lab`, `pages/VirtualLabPage.tsx`, route `/virtual-lab`                                          | The table and a full-size breadboard drawn to scale, the library (search, drag, click, Enter), select, marquee, move, rotate, duplicate, delete, zoom, pan, undo and redo, properties panel with values in engineering notation, Objects list, console, saving (browser, account, conflict choice), "My benches".                                                   |
| Rename (decision D1)          | `i18n/en.ts`                                                                                                                   | The existing page that plays back a stored run is now "Run Playback". The route is unchanged.                                                                                                                                                                                                                                                                       |

### Acceptance criteria for Phase 2 (from `06-testing-plan-risks.md`)

| Criterion                                                                 | Result                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Drag, drop, rotate, zoom, pan, undo, redo, save and reset with mock parts | Met. Unit tests of the state machine (27), the store (13), the page (30), saving (8) and storage (5), and browser tests on three browsers.                                                                                                                                                                              |
| Pointer and keyboard parity                                               | Met for every action the bench has: each keyboard action is the same machine as the pointer action, tested without a browser. A person without a pointer can pick a part up, put it at the keyboard cursor, choose it from the Objects list, move it by arrow keys or by typing its position, turn, copy and delete it. |
| 60 fps with a full board, four instruments and 40 parts                   | Met in CI: panning 298 frames, median 16.7 ms, 95th percentile 16.7 ms, worst 33.3 ms, none over 34 ms. Zooming 247 frames, the same. A CI runner is slower than a laptop.                                                                                                                                              |
| Translation ratchet and axe                                               | Met. Ten files are added to the ratchet. Axe passes on `/virtual-lab` in both themes on Chromium, Firefox and WebKit, and with parts placed and selected.                                                                                                                                                               |
| Migration, export and delete cover the data                               | Met for `LabSession`: the PostgreSQL contract tests pass, deleting an account removes its sessions (database cascade, and the in-memory store), and the export includes them.                                                                                                                                           |

### Tests, at this commit

| Package          | Tests                                                                           |
| ---------------- | ------------------------------------------------------------------------------- |
| `lab-core`       | 91 (97% of lines, 93% of branches)                                              |
| `schemas`        | 58 (11 new)                                                                     |
| `api`            | 324 (the session routes, six store contract cases run on memory and PostgreSQL) |
| `web`            | 457                                                                             |
| `circuit-engine` | 482                                                                             |
| browser          | 165 passed, on Chromium, Firefox and WebKit, with the mobile layout             |

### Where this differs from the Phase 1 specification, and why

1. **The interaction state machine is in `lab-core`, not in the web feature.** It is pure, and in the package it is tested here without a browser. Behaviour is unchanged.
2. **The migration adds one table, not five.** `LabMeasurement`, `LabReport`, `LabSubmission` and `LabProgress` have no code that reads or writes them yet. Each arrives with its phase and its own migration, and with its share of the data export. This avoids shipping tables nothing uses.
3. **A session is deleted for good, not moved to a trash.** There is no trash screen to restore from. The page asks first. If you want a trash, it is a column and a purge rule.
4. **The module is on by default.** The specification said to hide it until Phase 6. You asked for it to be built and used, so it is visible. `VITE_VIRTUAL_LAB=false` and `VIRTUAL_LAB=false` hide it.
5. **Only the physical view exists.** The schematic, measurement and analysis views read the compiled circuit and arrive with the simulation (Phase 5).
6. **The silkscreen on the instrument drawings is English** ("DC POWER SUPPLY", "VOLTAGE"). It is part of the picture, as the print on a real instrument is. The drawings are left out of the translation ratchet on purpose, and the file says so.
7. **The drag-and-drop browser test runs on Chromium only.** Playwright drives HTML5 drag reliably only there. Dropping is covered on the other two by the unit tests and by the keyboard route.

### Known limits

- Every part and instrument is a mock. Nothing is simulated, and the instruments show no readings. The properties panel says so for each one.
- Parts are placed on the table freely. They do not yet seat in the breadboard's holes. The holes are drawn and positioned, and the nearest-hole function is tested against a search of every hole, but a part has no seating until Phase 3.
- `wires` exists in the document and in the schema, and is always empty.
- The property-edit timing test in the Designer had a median of 120 ms against a gate of 150 ms with samples from 51 to 211 ms. The gate is relaxed to 200 ms: the runner is shared.

## Phase 3: breadboard connectivity, seating and jumper wires. Built, CI green (`verify` and `docker`).

### What was built

| Part             | Where                                                                                         | What it does                                                                                                                                                                                                                                                                                                                                                        |
| ---------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Strips and names | `packages/lab-core/src/breadboard.ts`, `labels.ts`                                            | Which strip a hole belongs to (`L12` and `R12` for the two halves of a column, one key for each rail or rail segment), the holes and outline of a strip, and the printed name of a hole (`e12`, `T+23`, `B-5`) in both directions.                                                                                                                                  |
| Seating          | `placement.ts`, `document.ts`                                                                 | A part's leads go into holes or none do. The first lead snaps to the nearest hole within 1.2 pitch, and every other lead must then land on a free hole. If not, the part stays on the bench and the console says so. Moving or turning a board carries its seated parts and the bends of its wires. Deleting a board or a part frees the wire ends that were in it. |
| Jumper wires     | `document.ts`, `placement.ts`                                                                 | Six colours, a length of 50, 100, 150, 200 or 300 mm (the shortest that reaches), bends, ends that can be moved, recoloured and removed. A wire carries a net from one hole to another. Where it is drawn, and what it crosses, never changes a net.                                                                                                                |
| Connectivity     | `connectivity.ts`                                                                             | A union-find over strips, leads and wire pins gives the nets. The same function gives the findings: a part with two leads in one net, a wire with a loose end, a wire between holes that were already joined, a part lying on the bench, and two things in one hole.                                                                                                |
| Bench page       | `apps/web/src/features/virtual-lab` (`BoardOverlay`, `WireView`, `ConnectionsPanel`, toolbar) | The wire tool (W, click, click) with a colour choice, tinted strips for the nets of the selection, dots in used holes, a hole field in the properties of a seatable part, wire properties, and a Connections tab that lists the findings and the nets as text and adds a wire between two holes typed by name.                                                      |
| Bench file       | `packages/schemas/src/lab.ts`                                                                 | `seating` is optional on a part, so a Phase 2 bench is still valid and `schemaVersion` stays 1. A file is refused if a part has only some leads seated, a hole does not exist, two things share a hole, a wire is over 300 mm, or a wire has two loose ends.                                                                                                        |

### Acceptance criteria for Phase 3

| Criterion                                                         | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AT-C1: strips, the centre gap, columns, and a wire across the gap | Met. `connectivity.test.ts`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| AT-C2: split rail                                                 | Partly met. The test shows that the two halves of a split rail are different nets and a continuous rail is one. The second half of the criterion (a part on the dead half reports `OPEN_CIRCUIT`) needs the solver and is checked in Phase 5.                                                                                                                                                                                                                                                                            |
| AT-C3: wires that cross connect nothing                           | Met. Crossing wires, and a wire lying across a hole or a part, leave the net count unchanged. A second test moves every route and every part's drawn position at random and gets the same nets.                                                                                                                                                                                                                                                                                                                          |
| Union-find against an independent search                          | Met. 300 random benches (several boards, parts and wires) give the same nets from the union-find and from a separate breadth-first search that is written from the strip table and shares no code with it.                                                                                                                                                                                                                                                                                                               |
| Parts seat and unseat, and a DIP straddles the gap                | Met. The 11 seatable catalogue types have footprints that fit the holes. Seven of them (resistor, LED, capacitor, NPN transistor, potentiometer, push button, 8 pin IC) are seated at random in the independent-search test, and the 14 pin IC has its own test. The others share the same footprint rules but have no test of their own. A DIP has each pin in its own strip, and one on a single side of the gap is reported as shorted. The LED is a two-terminal placeholder with a polarity mark, as the plan says. |
| Only a valid seating connects                                     | Met. A part that is not in holes is in no net, and a wire end that is not in a hole carries nothing.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| A student can build, and see the nets                             | Met in the page and by keyboard: a series circuit is built in the browser test by typing hole names, with no pointer, and read back from the Connections tab. Drawing a wire with the pointer is tested without a browser (page tests that send pointer events), not in a real one: the browser tests do not yet click on holes.                                                                                                                                                                                         |

### Tests, at this commit

| Package             | Tests                                                                   |
| ------------------- | ----------------------------------------------------------------------- |
| `lab-core`          | 181 (99% of lines, 93% of branches, 95% of functions)                   |
| `schemas`           | 66                                                                      |
| `api`               | 324 (unchanged: the API did not change)                                 |
| `web`               | 473                                                                     |
| browser             | 168 passed on Chromium, Firefox and WebKit, with the mobile layout      |
| bench with 30 wires | panning 228 frames, zooming 239 frames, median 16.7 ms, none over 34 ms |

### Where this differs from the specification, and why

1. **Part footprints are fixed.** A resistor spans 4 holes. `02` allowed a span the person can change. That arrives with the part editors in Phase 6.
2. **Wires join holes only.** An end on an instrument jack or a part terminal is refused until Phase 4 brings instruments. The wire kinds `banana` and `alligator` exist in the file format and are not offered.
3. **A part is in holes with all its leads or with none.** The specification did not say. Half-seating (one lead in, one out) would be a connection that looks real and is not, so it is refused.
4. **`seating` is optional, with no version bump.** An older bench has no seatings and opens as it was.
5. **Deleting a board or a part does not delete the wires on it.** Their ends become loose and the check lists them, so a delete cannot silently take a wire along.
6. **Changing the breadboard model is refused while a part or wire is in a hole the new model does not have.** The console says why.
7. **The default board moved to y = 38.1 mm** so that its rows fall on the 1.27 mm snap grid.
8. **Tints use four colours.** The colour is a second cue. The Connections tab says the same thing in words.

### Known limits

- Nothing is simulated yet. A net is a set of connected leads, not a voltage. The properties panel still says so for each part.
- The seating is fixed on a part's own footprint: there is no bending of leads, and no resistor laid at a custom span.
- The wire route (bends) is cosmetic. It is drawn, kept, and not used for anything else.
- The browser tests do not draw a wire with the mouse on a real canvas. Pointer drawing is covered by page tests in a simulated browser and by the state machine tests.
- One WebKit run of an existing Phase 2 test timed out once on `page.goto` and passed on its retry. That is one flaky run in the first CI attempt, not seen again.

## Phase 4: the bench supply and the digital multimeter. Built, CI green (`verify` and `docker`).

### What was built

| Part                  | Where                                                       | What it does                                                                                                                                                                                                                                                                                                                                                        |
| --------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Leads and sockets     | `lab-core` `document.ts`, `placement.ts`, `connectivity.ts` | A wire end can now be in a socket of an instrument (a plug), or on the lead of a part (a clip). The kind of the wire follows from its ends: jumper, banana lead, alligator lead. Leads come in 25, 50, 75, 100 and 150 cm. A socket takes any number of plugs, a lead any number of clips, a hole one pin. Every earthed socket with a lead on it is one conductor. |
| Instruments as data   | `lab-core` `instruments.ts`                                 | The supply (0 to 30 V, 0 to 3 A, 10 mΩ output, 1 MΩ across the output in current limit) and the multimeter (ranges, steps, input resistances, shunts, fuses, test currents) as numbers, with the rounding of a 4000 count display.                                                                                                                                  |
| Bench to netlist      | `lab-core` `netlist.ts`                                     | The bench is compiled to engine circuits: resistors, potentiometers, inductors, switches and the 9 V battery from the parts, the supply and the meter from the instruments, by the jack that is occupied. The circuit is cut into islands, each given a reference (earth, else the supply's negative post, else the first net) and solved by the engine.            |
| Settling              | `lab-core` `simulate.ts`                                    | A pure function of the bench. It solves again when an instrument changes the circuit: a supply that passes its limit becomes a current source, a fuse over its rating opens and takes its shunt out, auto-range goes up. The same bench settles the same way on every run.                                                                                          |
| Readings and findings | `lab-core` `simulate.ts`, `apps/web` `ConnectionsPanel`     | What each display shows, from the solution only. Findings with their numbers and what to do: ammeter across a source, voltmeter in series, wrong sockets, resistance on a live circuit, blown fuse, current limit, range exceeded, parts with no model, a solve that failed, a solve that did not verify.                                                           |
| Bench page            | `apps/web/src/features/virtual-lab`                         | Live fronts for the supply and the meter (displays, CV and CC lamps, selector, jacks), plugs and clips on the leads, controls and a text readout in the properties panel, sockets and leads as targets of the wire tool, leads added by name (`PSU1.POS`, `DMM1.COM`, `R1.A`), potentials of the groups in the Connections tab.                                     |
| Bench file            | `packages/schemas/src/lab.ts`                               | Instrument panels are validated like part values, a wire's kind must follow from its ends, and a lead may be up to 1.5 m. A bench saved in Phase 3 or before is still valid.                                                                                                                                                                                        |

### Acceptance criteria for Phase 4

All of AT-I1 to AT-I9 are tests in `packages/lab-core/src/simulate.test.ts` that build the bench with the same edits the page makes and read the display.

| Criterion | Result                                                                                                                                                                                                                                                                                                           |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AT-I1     | Met. 10 V, two 1 MΩ, meter across the lower: 4.7619 V (display 4.76), checked against the closed form to 1e-6. The result is verified by the engine.                                                                                                                                                             |
| AT-I2     | Met, with a correction to the specification: with the 10 mΩ output resistance the current is 5 / 101.01 = 49.500 mA. The 49.505 mA of the specification neglects it. Burden voltage 49.5 mV.                                                                                                                     |
| AT-I3     | Met. 1 kΩ reads 1000 Ω on the 4 kΩ range with a 0.1 mA test current and 0.1 V across it. Two 1 kΩ in parallel read 500 Ω.                                                                                                                                                                                        |
| AT-I4     | Met. With the supply output on in the circuit the meter shows ---- and no number, and the finding is raised. A supply that is off, or whose output is off, does not stop the measurement.                                                                                                                        |
| AT-I5     | Met. 5 V, 50 mA limit, 50 Ω: constant-current mode, 50.0 mA, 2.50 V.                                                                                                                                                                                                                                             |
| AT-I6     | Met. The posts joined by a lead: constant-current mode, the voltage 0, the current the limit.                                                                                                                                                                                                                    |
| AT-I7     | Met. 5 V, 0.5 A limit, meter on mA across the posts: the supply limits at 0.5 A, which is over the 0.4 A fuse, the fuse opens and the supply then sees an open circuit (5 V, 0 A, constant voltage). The damage is one event, the same on every run, and `FUSE_BLOWN` and `AMMETER_IN_PARALLEL` are both raised. |
| AT-I8     | Met. Voltmeter in series with 1 kΩ: reads 5 × 10 MΩ / (10 MΩ + 1 kΩ), the load drops under a millivolt, `VOLTMETER_IN_SERIES` is raised.                                                                                                                                                                         |
| AT-I9     | Met. Reversed probes read the same magnitude with a minus sign.                                                                                                                                                                                                                                                  |

Also tested: the 400 mV range loads with 1 GΩ and the others with 10 MΩ; fixed ranges show OL and say why; continuity beeps at 50 Ω and less; probes on nothing and a capacitor read OL; the potentiometer splits its track; the battery has an internal resistance; two supplies across each other settle with the stronger limiting; two inductors in parallel have no one answer and the finding says so; saving the open fuse in the bench and reading it back gives the same displays; moving things does not change the electrical key.

### Tests, at this commit

| Package                                      | Tests                                                            |
| -------------------------------------------- | ---------------------------------------------------------------- |
| `lab-core`                                   | 243 (99% of lines, 93% of branches, 97% of functions)            |
| `schemas`                                    | 71                                                               |
| `api`                                        | 324 (unchanged)                                                  |
| `web`                                        | 489                                                              |
| browser                                      | 174 passed on Chromium, Firefox and WebKit, with mobile          |
| bench with 30 wires and the four instruments | panning 292 frames, zooming 249, median 16.7 ms, none over 34 ms |

### Where this differs from the specification, and why

1. **The compile and the solve are in this phase, not Phase 5.** A reading needs a solution, so the compiler for the parts that have a DC model arrives with the first instruments. It is a pure function that runs on the main thread when something electrical changes (not when things move). The worker with cancellation, the verification marker for every result, and the random-bench property test for KCL and power balance stay in Phase 5.
2. **A probe is a lead (a wire) with a plug in a socket.** The specification had a separate `Probe` object. A lead already has two ends, a colour, a length, a route and an edit history, and a probe with a loose tip is just a lead with a loose end (`PROBE_OPEN`).
3. **The kind of a lead follows from its ends.** Clip on a lead: alligator. Plug in a socket: banana. Two holes: jumper. `mf` and `ff` stay in the file format and are not offered.
4. **The output resistance is on the negative side of the supply.** It is electrically the same. The engine's own check of Kirchhoff's current law is strict, and a 10 mΩ resistor on the positive side next to megohm loads lost 1e-8 of the current to rounding, which the engine rightly reports as not verified. On the negative side it is verified.
5. **Capacitors are left out of the DC solve.** They are open in DC. Leaving them out also stops a lead that floats from making the solver refuse the whole circuit. Phase 7 brings them back with the transient.
6. **The supplies settle before the fuses.** A fuse opens only on the current that is left after the supply has limited, which is what AT-I7 needs.
7. **An open fuse is kept in the bench without a step in the history.** Undoing the lead that caused it takes the damage back, and redoing it causes it again the same way. The explanation `AMMETER_IN_PARALLEL` is worked out from the first solution of the session. After a reload the fuse is still open and `FUSE_BLOWN` is shown, but the bench no longer has the shunt that was across the supply, so the explanation of why is not shown again.
8. **Auto-range only goes up while the bench settles.** Otherwise the 400 mV range (1 GΩ input) and the 4 V range (10 MΩ input) could flip, since they load the circuit differently.
9. **How the two meter mistakes are recognised.** An ammeter is across a source when the resistance between its probe points, with its shunt taken out, is at most twice the shunt (measured on the first solution, from the voltage with the shunt out and the current with it in). A voltmeter is in series when each of its probe points has exactly one other object on it and they are different objects. These are rules of this release. A voltmeter in series with an open switch is flagged as well, since the circuit is the same.
10. **The 600 V range steps by 1 V.** The specification gave no step for it.

### Known limits

- The AC functions of the meter, the diode test and the analog meter (4b) are not built. The AC functions need the waveform sources of Phase 7, the diode test the nonlinear solver of Phase 8. The selector offers off, DC volts, DC milliamps, DC amps, resistance and continuity.
- The scope and the function generator are still mock-ups: they have sockets and show no readings.
- LEDs, the transistor, the ICs and the push button have no model: the calculation leaves them out and says so for each. The part models arrive in Phase 8.

### Phase 4, completed after the first report

The first report listed what was left. These are now built:

- **The overcurrent trip of the supply** (`PSU_PROTECTION_TRIPPED`). With the trip on, a supply that would pass its limit switches its output off instead, the display says PROT, and pressing Output tries again. The trip is written into the bench like a blown fuse, with no step of its own in the history.
- **"Show the worst the stated accuracy allows"**, as a bench setting. The meter then adds ±(0.5 % of the reading + 2 counts) in the direction that makes the number larger, the same every time, and keeps the solved value. The data panel of the meter states the accuracy either way.
- **The bench settings** are on the properties panel when nothing is selected: fuses can open (with it off a meter just shows OL over its range), accuracy, values of parts (as marked, or inside their tolerance), and the resistance of a contact.
- **Drawing a lead with the mouse from a socket** has a browser test now (Chromium, Firefox, WebKit): the supply to the meter, then the reading 7.50 V.
- **Timing.** A random bench settles in a median of 0.56 ms and at worst 1.2 ms on the CI runner (60 benches of 3 to 10 parts, up to two supplies and two meters, 4 to 17 leads and wires).

Still not built from `03`: the AC functions and the diode test (they wait for Phases 7 and 8), the analog meter (4b), and the scope and generator (Phase 7).

## Phase 5: the bench solved in a worker, with its checks. Built, CI green (`verify` and `docker`).

### What was built

| Part               | Where                                                    | What it does                                                                                                                                                                                                                                                                                                                                                       |
| ------------------ | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Solver worker      | `apps/web/.../state/solver.worker.ts`, `solverClient.ts` | The bench is settled in a Web Worker. The latest request wins and an answer to an older one is thrown away. A request that has been running over 200 ms when a newer one arrives is cancelled for real, by stopping the worker. A worker that fails or does not answer in 20 s is stopped and the bench is solved on the page instead, so it never has no numbers. |
| Results cached     | `benchStore.ts`                                          | By the electrical key of the bench (what is seated, values, settings, fuses, not where things are drawn). Undo, redo and moving things do not solve again. The last 40 are kept.                                                                                                                                                                                   |
| Verification marks | `simulate.ts`, instrument art, readouts, Connections tab | A reading from an island that did not pass the engine's own checks, or could not be solved, carries a red ! on the display, the words "Not verified" in the readout, and "not verified" beside its groups in the Connections tab. The failing checks are named in a finding.                                                                                       |
| Contact resistance | `netlist.ts`, `connectivity.ts`                          | With a resistance set, each lead of a part in a hole has a resistor of that size between it and its strip.                                                                                                                                                                                                                                                         |
| Sampled tolerances | `netlist.ts`                                             | A part takes a value inside its tolerance from the seed of the bench and its own id, the same on every run and in every browser.                                                                                                                                                                                                                                   |
| Short circuits     | `simulate.ts`                                            | `SHORT_CIRCUIT` for a supply or a battery with less than 1 Ω across its output, or with its terminals on one conductor.                                                                                                                                                                                                                                            |
| Property test      | `simulate.property.test.ts`                              | Random benches checked against Kirchhoff's current law and the balance of power, worked out again from the node voltages and the element definitions, not from the solver's report. Also: the same answer twice, and the same answer with the parts, wires and instruments listed in another order.                                                                |

### Acceptance criteria for Phase 5

| Criterion                                               | Result                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The bench to netlist compile is covered by tests        | Met. The nine AT-I cases and the others in `simulate.test.ts` (56 tests), and the random benches.                                                                                                                                                                                                                                                                                                                                 |
| A worker solves, and a newer request cancels an older   | Met in unit tests with a worker that is made for the test: overtaking, a worker stopped when overdue, a timeout, a worker that fails, a worker that cannot be made. A browser test on Chromium, Firefox and WebKit checks that the bench really is calculated in a worker (the Connections tab says where it was calculated). A real worker was not made to run long, so the 200 ms cancellation has not been seen on a real one. |
| Readings come from results                              | Met. Every number on a display is read from one of the solutions. There is no other path.                                                                                                                                                                                                                                                                                                                                         |
| The verification mark is shown                          | Met in tests that give a display the mark and one without. A bench that does not verify is hard to build on purpose, so the mark is shown for real only on the benches the property test finds (about one island in a hundred of the random ones mixes a 0.01 Ω supply with megohm loads).                                                                                                                                        |
| KCL and power balance on random benches (property test) | Met. 300 benches in CI: 1352 islands solved, worst KCL imbalance 9.2e-11 and worst power imbalance 9.2e-11, relative, against a bound of 1e-5. 5000 benches were run locally with the worst at 9.2e-8. The test does not check that the netlist means what the bench shows: that is what the AT-I cases do.                                                                                                                       |

### Tests, at this commit

| Package         | Tests                                                                                                                                                    |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lab-core`      | 257 (99% of lines, 94% of branches, 97% of functions)                                                                                                    |
| `schemas`       | 71                                                                                                                                                       |
| `api`           | 324 (unchanged)                                                                                                                                          |
| `web`           | 505                                                                                                                                                      |
| browser         | 176 passed on Chromium, Firefox and WebKit, with mobile (one WebKit axe test on the registration page passed on its retry; it is not a Virtual Lab test) |
| bench, 30 wires | panning 212 frames, zooming 105, median 16.7 ms, none over 34 ms                                                                                         |

### Where this differs from the specification, and why

1. **The reference netlist and the expected values are left to Phase 6.** They exist for experiments (`04` section 8.3), and there are none yet. For the same reason the rules that compare with an experiment's reference (`OPEN_CIRCUIT`, `NO_GROUND`, `UNEXPECTED_CONNECTION`, `MISSING_CONNECTION`) wait for it. `SHORT_CIRCUIT` does not need a reference and is built.
2. **The solver is asked at most once per electrical change, with no 30 ms debounce.** A solve takes under a millisecond for the benches tried, and the latest-wins rule already drops what is overtaken. A debounce would only add delay.
3. **Contact resistance applies to the leads of parts in holes.** The pins of wires and the plugs of leads are ideal.
4. **The engine is asked in a fixed order.** The elements of an island are sorted by name before the solve. The engine's check of Kirchhoff's current law is strict enough that two orders of the same elements could verify differently on an ill-conditioned island, and the property test found one.

### Known limits

- About one island in a hundred of the random benches does not verify, because they mix 0.01 Ω with megohms or 0.05 Ω contacts with kilohms. Their numbers are marked, and are right to a few digits.
- The first report said a worker was to cancel a long solve. Solves here take under a millisecond, so the cancel is a safeguard for much bigger benches than the ones built so far, and untested on a real long solve.

## Phase 6: the first experiments. Built, CI green (`verify` and `docker`).

### What was built

| Part                   | Where                                                                                     | What it does                                                                                                                                                                                                                                                                                                  |
| ---------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@eee/lab-experiments` | `packages/lab-experiments` (new package)                                                  | An experiment is data: the circuit as a drawing, its steps, its readings, its tables, its questions and a scripted solution. Pure functions follow a bench against it. Guide: `08-experiments.md`.                                                                                                            |
| Seven experiments      | `src/experiments/*.ts`                                                                    | Ohm's law; resistor colour code and the ohmmeter; resistors in series and Kirchhoff's voltage law; resistors in parallel; voltage dividers and the loading of a meter; Kirchhoff's current law at a node; the Wheatstone bridge.                                                                              |
| Expected values        | `reference.ts`                                                                            | The drawing is compiled by the engine into the ideal circuit and solved, with the elements a reading sets (the supply at 3 V) overridden. Expected values are solved from it by expressions such as `v('R1.A','R1.B')`.                                                                                       |
| Expression language    | `expr.ts`                                                                                 | Hand-written parser and evaluator. Numbers, operators, calls. No `eval`, and nothing is reachable but the names it is given.                                                                                                                                                                                  |
| Following the bench    | `checks.ts`, `progress.ts`, `compare.ts`                                                  | Which steps are done, which readings can be taken (right function, probes on the task's points either way round, the supply set, a number on the display), and the circuit against the reference by terminal identity: `MISSING_CONNECTION`, `UNEXPECTED_CONNECTION`, `OPEN_CIRCUIT`. Layout does not matter. |
| Observation tables     | `table.ts`                                                                                | Filled from the readings and the reference. A cell is empty until what it needs is recorded. A reading outside the tolerance of its task is marked in words as well as colour.                                                                                                                                |
| Reports                | `report.ts`, `ReportPanel`                                                                | An HTML page with a print style: student, objective, circuit diagram, procedure, results against expected with the error, the tables, what was wrong with the circuit, the answers and the conclusion. Previewed on the page, printed from the preview, and saved as a file. Everything typed is escaped.     |
| The bench              | `lab-core` `document.ts`, `schemas` `lab.ts`                                              | A bench can belong to an experiment: its readings, answers and conclusion are in the bench document, so they are saved and restored with it. Older benches are still valid.                                                                                                                                   |
| The pages              | `ExperimentsPage`, `ExperimentPage`, `ExperimentPanel`, `ObservationsPanel`, `DiagramSvg` | A list by group, a page for each experiment, a Start button that sets the bench up, and beside the bench the steps (ticked as they are done), the readings with a Record button each, and the checks against the circuit. Two more tabs under the bench: Observations and Report.                             |

### Acceptance criteria for Phase 6

| Criterion                                     | Result                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Each experiment passes its contract test      | Met for all seven. The contract is generic (`contract.test.ts`, 70 tests in the package): the reference solves and verifies, everything it names exists, the start has nothing done, the scripted solution finishes it with every reading inside its tolerance, no finding against the circuit and nothing but verified results.                                                                                    |
| A build-and-measure test through the browser  | Met for all seven, on Chromium, Firefox and WebKit: the experiment is started, its solution is played through the controls of the page (Objects list, properties, Connections tab, Record buttons), and the test checks that every step is ticked, the circuit joins up as the reference says, the tables are full, no reading is marked outside its tolerance, and the report shows the diagram and every reading. |
| The observation table fills from the readings | Met. Tested in the package (formulas, empty cells, errors) and in the page.                                                                                                                                                                                                                                                                                                                                         |
| Reports as HTML                               | Met: preview, print, file. PDF is Phase 9 as planned.                                                                                                                                                                                                                                                                                                                                                               |
| Results against closed forms                  | Met. The ohm's law readings are those of 1 kΩ with the 1 Ω shunt and the 10 mΩ supply; the 1 MΩ divider gives 4.76 V from 10 V × (1 MΩ ∥ 10 MΩ) / (1 MΩ + 1 MΩ ∥ 10 MΩ); the bridge reads 0 balanced and the difference of the two dividers when not.                                                                                                                                                               |

### Tests, at this commit

| Package           | Tests                                                   |
| ----------------- | ------------------------------------------------------- |
| `lab-experiments` | 70 (98% of lines, 91% of branches, 93% of functions)    |
| `lab-core`        | 260 (99% of lines, 94% of branches)                     |
| `schemas`         | 73                                                      |
| `api`             | 324 (unchanged)                                         |
| `web`             | 530                                                     |
| browser           | 207 passed on Chromium, Firefox and WebKit, with mobile |

### Where this differs from the specification, and why

1. **The seven experiments are my choice.** The specification fixes the number, not the list. With a DC bench the ones that can be done well are the ones above. Thevenin was left out: measuring the resistance seen from the terminals needs the supply replaced by a wire in the middle of the experiment, which changes the circuit that the reference describes. It fits when a reference can change with the step.
2. **Experiments and reports are not served by the API and have no tables.** `GET /lab/experiments`, `LabReport`, `LabProgress` and `LabMeasurement` are not built. The experiments are in the web bundle, since they are code-reviewed data, and the readings, answers and conclusion are in the bench document, which already has an API, a table, an export and a delete. The tables are for instructors reading what students did (Phase 9).
3. **An experiment is checked by hand-written validation and the contract test, not Zod.** The experiment is TypeScript with functions in it (the diagram is built by calls), which a schema cannot describe. The contract test does what the schema was for.
4. **The diagram is drawn by a small component of its own** from the same drawing that is solved, with presentation attributes, so that the same picture is right on the page in both themes and, as markup, in a report that carries no stylesheet of ours.
5. **The report preview is a sandboxed frame.** It allows no scripts. It is the same HTML that is downloaded.
6. **Readings are recorded as the display shows them.** A student can record a reading only where the task asks for it, but a reading that is far from the expected value is recorded and marked, not refused: a wrong reading is part of what a report has to say.

### Known limits

- Only learning mode: steps, hints and findings are shown at once. Assessment mode (nothing shown until submission) and marks are Phase 9.
- The text of the experiments is in English, in the files. It is content, not interface, and is not in the message catalogue. Who writes it and in which languages is still an open question.
- The questions have a model answer in the data. It is not shown to the student anywhere yet.
- `NO_GROUND` is not built (the experiments here always use the supply's own negative post).
- `OPEN_CIRCUIT` is a finding of one kind: everything joined as it should be, the supply on and no current. A circuit open at a switch or a loose part is seen only that way.
- The experiment panel on a narrow screen was not checked: the plan is that narrow screens show the experiment, the table and the report, and not the bench.
- AC and nonlinear experiments wait for Phases 7 and 8.

## Phase 7: AC and the scope. Built, CI green (`verify` and `docker`).

### What was built

| Part                  | Where                                                                                    | What it does                                                                                                                                                                                                                                                                                                                                 |
| --------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Waveform sources      | `circuit-engine` `model/waveform.ts`, `model/elements.ts`                                | The AC sources take an optional `shape` (sine, square, triangle, sawtooth, pulse) and `duty`. A source without them is the sine it was. Closed-form values, the side of a jump (`before` or `after`), and the times of the jumps.                                                                                                            |
| The restart at a jump | `circuit-engine` `analysis/transient.ts`                                                 | The solver arrives at a jump with the value before it and restarts from the state with the value after it. The first step after it is sixteen backward-Euler steps. A jump between two samples is reached by a shorter step. Described in `04` section 6.3.                                                                                  |
| Phasor analysis       | `circuit-engine` `structure/ac.ts`                                                       | Refuses a source that is not a sine, and names it, instead of reading its amplitude as a sine.                                                                                                                                                                                                                                               |
| The generator         | `lab-core` `instruments.ts`, `netlist.ts`; web `FgenControls`                            | Off at power-up and open when off. On, a source of the chosen shape with 50 Ω in series, returning through the chassis. The amplitude is the open-circuit peak; the 50 Ω load setting changes what the setting means and doubles the open-circuit peak. In the DC solve it is its mean value, which is what a DC meter reads.                |
| The scope             | `lab-core` `scope.ts`, `scopeSolve.ts`, `dynamic.ts`; web `ScopeScreen`, `ScopeControls` | Two channels with an input and a ground clip each. A channel puts its coupling and its R and C across the circuit and nothing else. The circuit is solved in time from switch-on on a grid chosen from the time base (`04` section 6.2). Trigger, screen, measurements, cursors, phase, run and stop, normal and single triggering, autoset. |
| The meter on AC       | `lab-core` `acMeter.ts`; web `InstrumentPanel`                                           | `V~`, `mA~` and `A~`. The true RMS of the AC part, from the phasors when every AC source of the island is a sine of one frequency, and from the solved waveform over ten periods otherwise. The display says which, and warns outside 40 Hz to 1 kHz.                                                                                        |
| Findings              | `simulate.ts`, `scopeSolve.ts`                                                           | `SCOPE_GROUND_LOOP`, `SCOPE_NO_GROUND`, `SCOPE_REFUSED`, `SCOPE_LIMITED_BY_SAMPLING`, `METER_FREQUENCY_RANGE`.                                                                                                                                                                                                                               |

### Acceptance criteria for Phase 7

| Criterion                                                              | Result                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AT-S1: 5 V step into 1 kΩ and 1 µF                                     | Met. With a 10× probe the 10 to 90 % rise time is 2.197 ms and the voltage at one time constant is 0.6321 of 5 V, both within 0.1 %. With the 1× probe the 1 MΩ input is in the circuit and shortens the time constant and lowers the final value by 0.1 %: the numbers are within 0.1 % of the closed form with the input in it, and within 0.2 % of the textbook ones. |
| AT-S2: 1 kHz, 2 V peak sine into the scope                             | Met, from the record: 1 kHz within 0.1 %, peak to peak 3.9998 V, RMS 1.4137 V (1.4142 V is the closed form; the 0.03 % is the straight line drawn between the 1000 points of the screen).                                                                                                                                                                                |
| AT-S3: a square wave into an RC low pass                               | Met. Every edge is on a point of the grid, the trace is within 4 mV of the closed form for a 1 V wave, and verified. With the step ten times the time constant the trace overshoots by 0.06 % (the test allows 1 %) where the trapezoidal rule alone swings by two thirds. A pulse of 25 % has its duty measured within 3 % of that.                                     |
| AT-S4: clips on different nodes                                        | Met. `SCOPE_GROUND_LOOP` names the two points, and the solve ties them: the scope reads zero.                                                                                                                                                                                                                                                                            |
| Waveform sources and the restart, with closed-form tests in the engine | Met. 22 tests in `analysis/waveform.test.ts`: every shape, the sides of a jump, the times of the jumps, the RC step, a square wave against its exponentials with the edges on and off the grid, the restart count, the stiff case, the limit on jumps, and the phasor analysis refusing a non-sine.                                                                      |
| RLC and phasor readings                                                | Met. A series RC gives the voltage across R from I R within 0.2 %. A series RLC at its resonant frequency gives V R / (R + 50 Ω) across R within 0.2 %. A square wave read as AC volts gives its amplitude within 0.1 % (by the waveform method), and a sine reads from the phasors.                                                                                     |
| Readings and traces come from results                                  | Met. The scope's trace is the solved node voltage, the measurements are computed from the displayed points, and the meter's reading comes from the phasor or the record. Nothing is made up in the web layer; `holdScope` and `autoset` are in `lab-core` and tested there.                                                                                              |

### Tests, at this commit

| Package           | Tests                                                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `circuit-engine`  | 504 (22 new, in `analysis/waveform.test.ts`; 96.6% of lines, 90.6% of branches, 94.3% of functions)                       |
| `lab-core`        | 294 (34 new, in `scope.test.ts`; 98.9% of lines, 92.2% of branches, 96.5% of functions)                                   |
| `lab-experiments` | 70 (unchanged)                                                                                                            |
| `schemas`         | 73                                                                                                                        |
| `api`             | 324 (unchanged)                                                                                                           |
| `web`             | 539 (from 530)                                                                                                            |
| browser           | 210 passed on Chromium, Firefox and WebKit, with mobile (3 new: the generator, scope and meter, one on each of the three) |

The scope and the generator are also in the axe test of the bench, in both themes.

### Where this differs from the specification, and why

1. **Waveforms are parameters of the AC source, not new elements** (`04` section 7.1 said `waveform_voltage` and `waveform_current`). A new part type would have appeared in the palette of the circuit designer, needed a drawing and a place in the schematic schema, and every table keyed by part type in the main application would have had to be extended, for no gain in the solver. The cost is that the designer's property editor now offers a waveform and a duty cycle on an AC source, which is harmless, and that a phasor analysis has to refuse the shapes it cannot describe, which it does.
2. **Rise and fall times of the edges are not built.** The edges are ideal. The 50 Ω of the generator and the scope's input capacitance are in the circuit, so the edge a scope sees has a rise time that comes from the circuit.
3. **The restart is exact, and then backward Euler for one step, not a backward-Euler step at the jump.** At the jump the state is found by solving with the capacitor voltages and inductor currents held, which gives the capacitor currents and inductor voltages that go with the new source value. The first step after is sixteen backward-Euler sub-steps. A single backward-Euler step at the jump would lose accuracy for the whole step; the exact restart does not. The same restart is used at t = 0 when the circuit has any source, which stops the trapezoidal rule ringing on a small capacitance behind a small resistance, such as the scope's input behind the generator's 50 Ω.
4. **A record starts at switch-on** (`04` section 6.4). A scope on a DC supply and an RC shows the step. The cost is that an AC-coupled channel shows the offset draining with its 10 ms time constant, and a slow circuit shows its start-up. The test that checks AC coupling reads the end of the screen, where the offset has gone.
5. **The scope has no EXT input, and the generator has no SYNC output.** They were jacks of the Phase 2 pictures with no model, so they are taken off rather than left as sockets that do nothing. In their place each scope channel has its ground clip (`CH1G`, `CH2G`) and the generator has `GND`, all earthed jacks. The return of the generator is the chassis whether or not a lead is on `GND`, as the BNC shell is on a real one.
6. **The scope is in the DC solve as well.** A DC-coupled channel puts 1 MΩ (or 10 MΩ with the 10× probe) across what it is on, so a DC meter on the same node reads the loaded value, as it would at the bench. The generator is its mean value there, which is what a DC meter averages the waveform to.
7. **The grid does not follow the scope's own input capacitance.** 15 pF behind 50 Ω is a time constant of 0.75 ns, which would ask for a step of 40 ps at every time base. The grid follows the time constants of the circuit built on the bench, and says it is limited by sampling when one of those is shorter than a twentieth of what the display needs.
8. **The fuse of the meter does not see AC overload.** Fuses open on the DC solve. The 50 Ω of the generator keeps the current it can give under 0.1 A, below the 0.4 A fuse, so no bench built so far can overload one with AC.
9. **The measurements need the signal on the screen.** The rise and fall levels are the minimum and maximum of the screen, so a step needs to settle on it. The mean, RMS, frequency and duty need a full period between two rising crossings of the 50 % level, and the display says so when there is less.

### Known limits

- A bench is solved in at most 50 000 steps for a screen. At 1 ms a division that is a 20 kHz signal; at 20 µs a division, 1 MHz. Past that the scope refuses and says which setting asked for too much. At 1 MHz the display is marked not verified: the estimated error of the trapezoidal rule is over 0.1 % of the peak.
- There is no bandwidth limit in the scope, and no probe compensation: a 10× probe is the same circuit with a different input resistance and capacitance, and the labels of the scale are the volts at the tip.
- The sample at an edge is the value just after it. A trace has a second sample at the same time holding the value just before, so edges are vertical in the record; the 1000 points of the screen are 10 µs apart at 1 ms a division, so an edge on the screen is one sample wide.
- The AC meter by the waveform method settles for five of the longest time constants and reads over ten periods of the slowest source. It marks the reading not verified when the second half of the window holds more than 2 % more or less than the first. A bench of several frequencies that are not multiples of the slowest has a reading good to about a percent.
- The analog meter and the diode test are not built (Phase 8).
- Only learning mode. The e2e test shows the screen, the measurements and the findings, but the scope screen itself was not looked at in a browser by me: it was built from the drawing code and the tests, and the screenshots were not taken.

## Phase 8, first part: the nonlinear parts. Built, CI green (`verify` and `docker`). The rest of Phase 8 follows it.

Phase 8 as written in `06` is larger than one step: the solver and the devices, the parts and the meter, and also the op-amp and regulator macro-models and the rectifier and amplifier experiments. This is the first part, which is the solver, the devices, the parts on the bench and the diode test. The rest is listed at the end, and Phase 8 is not accepted until it is done.

### What was built

| Part               | Where                                                         | What it does                                                                                                                                                                                                                                                                                                |
| ------------------ | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Device equations   | `circuit-engine` `nonlinear/devices.ts`                       | Diode, Zener, LED (one junction each), bipolar transistors (Ebers-Moll transport model with the Early effect, NPN and PNP), level-1 MOSFETs (N and P, cut-off, triode and saturation, channel-length modulation, either direction of the channel). Derivatives by hand, checked against finite differences. |
| Newton-Raphson     | `circuit-engine` `nonlinear/newton.ts`                        | `solveOperatingPoint`: SPICE's limiting of junction and gate voltages, gmin stepping, source stepping, and a refusal that names the node that was still moving. A circuit without devices goes to the linear solver unchanged. Section 6.5 of `04`.                                                         |
| Verification       | `nonlinear/newton.ts`                                         | Kirchhoff's current law and the balance of power recomputed with each device's own equation at the final voltages, held to a part in a million. A source across a junction with nothing to limit the current is refused as a made-up number.                                                                |
| Newton in time     | `circuit-engine` `analysis/transient.ts`                      | Every step, and every restart at a jump, solves the devices by the same iteration around the same companion models. Rectifiers, transistor switches and anything else with devices run in the transient analysis, so the scope shows them.                                                                  |
| Parts on the bench | `lab-core` `semiconductors.ts`, `catalogue.ts`, `netlist.ts`  | Diode (1N4148, 1N4007), Zener, LED (five colours), NPN (2N3904, BC547), PNP (2N3906, BC557), N-channel MOSFET (2N7000, BS170), each with a series resistance where it has one, in the DC solve and in the time solve.                                                                                       |
| The diode test     | `lab-core` `netlist.ts`, `simulate.ts`; web `InstrumentPanel` | A tenth position of the meter: a 2.8 V source behind 2.2 kΩ, the forward voltage as the reading, `OL` reversed or open, refused with a source on.                                                                                                                                                           |
| LEDs that light    | `lab-core` `simulate.ts`; web `PartArt`                       | The current of each LED is in the solution, and the drawing glows in proportion to it against the 20 mA it is rated for.                                                                                                                                                                                    |

### Tests, at this commit

| Package           | Tests                                                                                                |
| ----------------- | ---------------------------------------------------------------------------------------------------- |
| `circuit-engine`  | 534 (30 new in `nonlinear/nonlinear.test.ts`; `newton.ts` 89% of lines, `devices.ts` 96%)            |
| `lab-core`        | 303 (9 new in `semiconductors.test.ts`; 98.9% of lines, 92.2% of branches)                           |
| `lab-experiments` | 70 (unchanged)                                                                                       |
| `schemas`         | 73                                                                                                   |
| `api`             | 324 (unchanged)                                                                                      |
| `web`             | 541                                                                                                  |
| browser           | 210 passed on Chromium, Firefox and WebKit, with mobile (no new test: the diode test is a unit test) |

### Acceptance criteria for the part built

| Criterion                                                  | Result                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AT-N1: a diode on 5 V through 1 kΩ                         | Met. V_d from a bisection on the diode equation that does not use Newton, agreeing within 1 part in a million; the current is (5 - V_d) / 1 kΩ; verified. The reverse-biased case, an LED, a string of ten diodes and a 1 Ω LED all converge and verify.                                                                                                                                                     |
| Jacobians against finite differences                       | Met for all seven device types at points in each region (including the reversed channel of a MOSFET and the breakdown of a Zener), and the currents into the terminals add to zero.                                                                                                                                                                                                                          |
| Convergence aids                                           | Source stepping is exercised: with plain Newton given too few iterations it finds the same answer for a string of ten diodes, verified, and a solve that cannot settle fails with the node that was still moving. The limiters are tested against SPICE's behaviour. Gmin stepping is in the code and **no test reaches it**: on every circuit tried either plain Newton or source stepping got there first. |
| Nonlinear results are verified against the exact equations | Met, and found a real mistake on the way: the first version checked the result against current sources frozen at the answer, which leaves a chain of devices with nothing to fix its voltages and gave a wrong "verified". It was replaced by the companion circuit and the check on the exact currents.                                                                                                     |
| Devices in the transient solve                             | Met. A half-wave rectifier follows the diode equation at every instant to 2 mV, against a scalar solve; a smoothed rectifier has the ripple I T / C; a transistor switch turns the collector over; all verified. The scope draws them (`semiconductors.test.ts`).                                                                                                                                            |
| Transistor and MOSFET circuits on the bench                | Met. An NPN biased through 930 kΩ has its collector current at the gain times the base current within 6 %, with the Early effect; a MOSFET at a gate voltage of 3 V gives the drain voltage of the level-1 equation.                                                                                                                                                                                         |

### Where this differs from the specification, and why

1. **Newton converges on the change in voltage and on the agreement of each device with the point it was linearised at**, not on `abstol` and the KCL residual as `04` section 7.2 says. The KCL residual is checked afterwards, with the device equations, as the verification.
2. **A diode's or an LED's series resistance is a resistor in the netlist**, not a term of the junction equation. It gives the same current-voltage curve, keeps the junction from carrying an unlimited current, and the resistor appears in the results on its own.
3. **The Zener's breakdown is defined at 5 mA** and has a fixed knee, and the part has one setting, its voltage. The equation of `02` section 5.3 has a saturation current of its own for the breakdown branch; that figure has no meaning to a person at the bench.
4. **Every node has 1 pS to ground, and every junction 1 pS across it**, as SPICE does, so that a reverse-biased diode or a transistor with its base open is not a singular circuit. Currents below a nanoamp are therefore not meaningful.
5. **The transistors have an Early voltage of 100 V and no junction capacitance**; the MOSFET has no body diode and no capacitance. The amplifier experiments will have to say there is no high-frequency roll-off from the device, as `02` says.

### Known limits

- Not built from the Phase 8 list: the op-amp and regulator macro-models (LM741, LM358, 7805, 7812) and the ICs on the bench, which are still parts that the calculation leaves out; the rectifier, diode and amplifier experiments (the experiment reference is still solved by the linear solver and would refuse a circuit with a device); the damage rules for devices (an LED burning out, a Zener beyond its power rating) and the analog meter.
- A transient Newton iteration that does not settle in 100 iterations at a time point stops the solve with a message. There is no step halving, so a very hard switching circuit needs a smaller step.
- Gmin stepping is untested, as above.
- The scope screen with devices has not been looked at in a browser by me.
- At the edge of a rectifier's conduction the trapezoidal rule can ring in a current when the step is far larger than the time constant of the conducting loop. The restart handles jumps of sources, not the sudden change of a diode turning on; the estimated error of the run says when this matters, and the display is then marked not verified.

## Phase 8, the rest, and Phase 9: the education system. Built, CI green on `7b4c027`.

### What was built for the rest of Phase 8

| Part                | Where                                                                | What it does                                                                                                                                                                                                                                                                                                                                       |
| ------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Op-amp macro-models | `lab-core` `opamp.ts`, `netlist.ts`                                  | LM741 and LM358 (both amplifiers) on the 8-pin IC, with their own pins. Built of the engine's own parts: open-loop gain, input resistance, a pole at GBW / A0, swing to a margin of the supply by two diodes against the supply pins, output resistance, a quiescent current. Gain, saturation and the fall of gain with frequency are tested.     |
| Parts that fail     | `lab-core` `ratings.ts`, `simulate.ts`; web `ConnectionsPanel`       | Each resistor, diode, Zener, LED, transistor and MOSFET has a rating. At the rating the bench says so (`RATING_EXCEEDED`); at twice it, with the damage setting on, the part fails open, the bench is solved again and the failure is written into it as `damaged`, like a blown fuse (AT-D1, AT-D2). The most stressed fails first, ties by name. |
| Three experiments   | `lab-experiments` `diode-drop`, `zener-regulator`, `transistor-bias` | The forward drop of a diode at three currents, a 5.1 V Zener fed through 470 Ω at three supplies, and a transistor biased through 1 MΩ with its three voltages. The reference is solved by the nonlinear solver. Each passes the contract test.                                                                                                    |

### What was built for Phase 9

| Part                    | Where                                                                              | What it does                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Learning and assessment | `lab-core` `document.ts`; web `ExperimentPanel`, `ConnectionsPanel`, `ReportPanel` | The bench has a mode, chosen in the experiment panel. In learning mode the steps are ticked, with their reasons and hints, and the checks are shown. In assessment mode none of that is shown, not in the panel, the Connections tab or the report, until the experiment is handed in.                                                                                                                                                   |
| Mistakes                | `lab-core` `simulate.ts`                                                           | In assessment mode, once a supply or a generator is on, each mistake the bench shows is noted in the bench, once (a short circuit, a fuse blown, an ammeter across a source, a voltmeter in series, a meter on the wrong sockets, resistance measured with a source on, a rating exceeded, a part failed, an LED reversed, an IC with no supply, the scope clips on two points).                                                         |
| Two new rules           | `lab-core` `simulate.ts`                                                           | `LED_REVERSED` (more than half a volt across an LED the wrong way round) and `IC_NOT_POWERED` (an op-amp with less than 3 V between its supply pins), in both modes.                                                                                                                                                                                                                                                                     |
| Handing in              | `lab-core` `document.ts`; `lab-experiments` `assess.ts`                            | An edit `submit` records the date and the marks, and from then on the bench refuses every edit but starting again. The marks are out of 100: 70 for the readings (an equal share each, whole when inside the tolerance of the reference), 15 for the circuit (5 off for each connection missing or wrong), 10 for practice (2 off for each mistake noted), 5 for the answers (given, not judged). A person can see where each came from. |
| The result              | web `AssessmentResult`                                                             | The marks, each reading and whether it was inside its tolerance, the circuit, the mistakes by name, the answers.                                                                                                                                                                                                                                                                                                                         |
| PDF report              | `lab-experiments` `pdf.ts`; web `ReportPanel`                                      | The report as a PDF file, written by the application: text and tables in the standard fonts, A4 pages, with the same words as the HTML page.                                                                                                                                                                                                                                                                                             |

### Tests, at this commit (CI, `7b4c027`)

| Package           | Tests                                                                  |
| ----------------- | ---------------------------------------------------------------------- |
| `circuit-engine`  | 534 (unchanged)                                                        |
| `lab-core`        | 321 (18 new: op-amp, damage, mistakes and the two new rules)           |
| `lab-experiments` | 98 (28 new: marks, the PDF, the three new experiments in the contract) |
| `schemas`         | 75                                                                     |
| `api`             | 324 (unchanged)                                                        |
| `web`             | 544                                                                    |
| browser           | 222 passed on Chromium, Firefox and WebKit, with mobile                |

The first two runs of this phase failed, and the causes were fixed: an import used only as a type in `education.test.ts` (lint), a `Uint8Array` that TypeScript would not take as a `BlobPart` in `ReportPanel.tsx`, and an experiment diagram that did not draw diodes, Zener diodes or transistors.

### Acceptance criteria

| Criterion                                                  | Result                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Op-amp and regulator macro-models, with their limits shown | **Half met.** The op-amp is built, with its limits listed here and in `opamp.ts`. The regulators (7805, 7812) and the 555 are **not built**. The limits are not yet shown on the part in the interface; they are in the documentation.                                                                                                          |
| Rectifier and amplifier experiments                        | **Partly met.** Diode, Zener and transistor experiments are built and tested, in a DC setting. There is **no rectifier experiment and no amplifier experiment**: a DC meter cannot read a rectified waveform, and an experiment that reads a scope or an AC meter needs the experiment framework to take those readings, which it does not yet. |
| AT-D1, AT-D2                                               | Met. A resistor at twice its rating fails open, is named, and the circuit is solved again with no current; with two overstressed parts the more stressed fails first, ties by name, the same on every run.                                                                                                                                      |
| Step guidance, mistake rules in both modes                 | Met for what is built: guidance in learning mode, hidden in assessment mode; the rules above, in both. The rules of `04` section 9 that need the experiment's reference (`TRANSISTOR_PINS_WRONG`, `NO_GROUND`, `PSU_POLARITY_REVERSED`, `IC_REVERSED`) are **not built**.                                                                       |
| Assessment submit and findings                             | Met. The marks, the locked bench, the mistakes noted, the result, in unit tests and in the browser on the three engines.                                                                                                                                                                                                                        |
| PDF export                                                 | Met for text and tables. The circuit diagram is **not in the PDF**; it is in the HTML page, which prints from the browser.                                                                                                                                                                                                                      |

### Where this differs from the specification, and why

1. **The mode is the student's choice.** An instructor setting the mode for a class needs the API (assignments, `LabReport`, `LabProgress`), which is not built, as in Phase 6. The marks are worked out on the page and kept in the bench document; a student who wants other marks can edit the file. This is therefore a practice mode, not a secure examination.
2. **The marks are mine.** The weights (70, 15, 10, 5) and the penalties are a choice, written in `assess.ts` and in the progress document, and need the people who teach with them to say what they should be.
3. **A mistake is noted the first time the bench shows it with something switched on**, including while it is still being built. A meter with one lead in the wrong socket for a moment is noted. A hold-off that waits for the mistake to last would be fairer and is not built.
4. **A part that fails is written into the bench as `damaged`**, which the student can clear in the properties of the part to replace it. The specification has a replacement from a shelf with a cost; there is no shelf.
5. **The op-amp's output current is not taken from the supply.** The output stage is a controlled source returning through the negative supply pin, so a supply's ammeter does not see what the op-amp delivers to its load. Offset, bias current, slew rate, the output current limit and the common-mode range are not modelled.
6. **The PDF is text only.** The standard fonts have no Ω, so it is written as "ohm", and other characters outside Latin-1 are written in plain form or as a question mark.

### Known limits

- Not built from the plan for Phase 8: the 7805 and 7812, the 555 (state held across steps: the event layer), the damage of the supply's own output stage, the analog meter, a rectifier or amplifier experiment.
- Not built for Phase 9: rules that compare with the reference for transistor pins, ground and the polarity of the supply; instructor assignments, class results and moderation; the diagram in the PDF.
- The convergence of the nonlinear solver with an op-amp in the circuit was checked on the cases in the tests (follower, non-inverting amplifier, saturation, gain at 100 kHz). A circuit with several op-amps, or a comparator with no feedback, was not tried.
- No part of the new interface (the scope screen, the part drawings, the assessment panel) was looked at in a browser by me.

## Phase 10: hardening (performance, security review, accessibility). Built in part, CI green on `e50a8e1`.

Deployment stays excluded (D8). This phase is a review with measurements and three changes, not a rebuild. The numbers below were measured in the sandbox with Node, on one machine, and not in the worker in a browser.

### Performance (VNFR-2: a DC re-solve of a 200-node bench within 100 ms)

| Case                                                                       | Time           | Against VNFR-2  |
| -------------------------------------------------------------------------- | -------------- | --------------- |
| Bench of 16 parts with 8 LEDs, solved with verification                    | 5 to 8 ms      | Met             |
| Linear ladder, 100 / 200 / 400 nodes (engine `solveDC`)                    | 16 / 6 / 18 ms | Met             |
| Rectifier with a capacitor on the scope, 1 Hz to 1 MHz, six time bases     | 56 to 103 ms   | (not in VNFR-2) |
| The same at 1 Hz and 10 Hz after the finer grid below                      | about 270 ms   | (not in VNFR-2) |
| 200 diodes, each through its own resistor, from one source (nonlinear, DC) | 170 to 340 ms  | **Not met**     |
| 400 of them                                                                | 540 to 1170 ms | **Not met**     |

- **What is slow:** the nonlinear solve takes 16 to 17 Newton iterations on the 200-diode ladder, and each iteration factorises a dense matrix of the whole circuit. That is about 10 ms an iteration at 200 nodes. A bench of the limit of 300 parts could be slower than this. A classroom bench with a handful of diodes and transistors is in the range of the first row.
- **What was not done:** a sparse factorisation, or a factorisation that is kept between iterations. Both change the engine's linear solver and need their own tests. They are the way to meet VNFR-2 for large nonlinear benches. The solve runs in the worker, so the page does not stop while it runs.
- **Not measured:** 60 fps while dragging (VNFR-2, first half). There is no Playwright performance test for the Virtual Lab, and the sandbox has no browser.

### Accuracy found by the performance runs

A half-wave rectifier with a 10 µF capacitor and a 1 kΩ load, at 1 Hz and at 10 Hz, was reported **not verified** with the scope's own step. The cause was the estimate of the integration error (4 parts in 1000, against the limit of 1 in 1000): the planned step comes from the time base and from the time constants, and the engine finds no time constant for a capacitor that a diode charges. The bench said so, which is right, but a rectifier is an ordinary circuit.

- `packages/lab-core/src/scopeSolve.ts` now solves the window again on a grid four times finer, up to 16 times finer than planned and never past the most steps the bench takes (`SCOPE_MODEL.maxSteps`), when the only check that failed is the integration error. All the islands of one scope use the same grid. The grid shown (`display.grid`) is the one that was used.
- The rectifier at 1 Hz is then verified, on a grid of 1.25 ms and 6400 steps. Anything that fails another check is still reported as not verified, and so is a window that is still too coarse at the finest grid.
- Test: `semiconductors.test.ts`, "a slow rectifier with a capacitor is solved on a finer grid than planned, and then verified".

### Security review

| Area                        | Finding                                                                                                                                                                                                    | Action                                      |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Access to saved benches     | Every route is behind `requireAuth` and every query is by the user's id, so another user's session is "not found".                                                                                         | None                                        |
| Size and number             | The body is limited, the document is limited to 1,000,000 bytes, every list and string in the schema has a maximum, and a user has a fixed number of sessions.                                             | None                                        |
| Rate                        | The global limiter of the API applies to the lab routes.                                                                                                                                                   | None                                        |
| Stale or competing saves    | `If-Match` with a revision; a stale save is refused with the current revision. A submitted session cannot be saved over.                                                                                   | None                                        |
| Numbers inside a document   | The schema checks that numbers are finite, not that they are in the range of the part. A saved bench can hold a resistance of 1e308 or −1.                                                                 | **Tested** in `hostile.test.ts` (below)     |
| The marks of a submission   | The marks are worked out in the browser and stored in the document. A person who edits the saved document can change them (D-note in the Phase 9 section). They must not be used as an examination result. | Documented; needs the API that is not built |
| Output written into the PDF | Text in the report is mapped to Latin-1 and escaped for the PDF's string syntax by `pdfText`; the file is built from strings and not from markup.                                                          | None                                        |

`packages/lab-core/src/hostile.test.ts` sets every numeric parameter of every part and every numeric setting of every instrument of a bench with a resistor, a diode, a capacitor, a supply, a generator, a scope and a meter to 0, −1, 1e-30, 1e30, 1e308, −1e308 and the smallest positive number, 126 cases. None throws, the slowest takes under 100 ms, and a bench that says it is verified has no reading that is not a finite number.

Not done: a review of the pnpm audit results of the web dependencies (the two low-severity findings of the report-only audit are in `esbuild` under the API's build tool `tsup`, and in KaTeX of the main app, neither in the Virtual Lab. KaTeX is a production dependency, with a fix in 0.18.2 or later), a penetration test, and range checks of part parameters in the API.

### Accessibility audit

- The axe checks that already ran in both themes: the list of experiments, the page of one experiment, the bench with the experiment panel, the Observations, Report and Console tabs, and the bench with parts on it.
- Added (`e2e/tests/virtual-lab-experiments.spec.ts`): the pages of the diode, Zener and transistor experiments, which are the first to draw those symbols, and the **Result** of a handed-in experiment, with its marks and its table of readings.
- Not audited: the scope screen with traces, the Connections tab with findings listed, the analog parts of the op-amp on the board, keyboard use of the new mode select and the Hand in button beyond what the existing tests do, and a screen reader. Axe finds only a part of the problems; none of this was tried with a person.

### Tests, at this commit (CI, `e50a8e1`)

| Package           | Tests                                                   |
| ----------------- | ------------------------------------------------------- |
| `circuit-engine`  | 534 (unchanged)                                         |
| `lab-core`        | 324 (3 new: finer grid, hostile numbers twice)          |
| `lab-experiments` | 98 (unchanged)                                          |
| `schemas`         | 75                                                      |
| `api`             | 324 (unchanged)                                         |
| `web`             | 544 (unchanged)                                         |
| browser           | 231 passed on Chromium, Firefox and WebKit, with mobile |

### Also fixed in this phase

- **The name of the Record button.** The new axe check of the handed-in experiment found `label-content-name-mismatch`: once a reading was recorded, the button said "Record again" and was named "Record: ...". The name is now "Record again: ..." (`ExperimentPanel.tsx`, key `vlab.exp.recordAgainLabel`), and the tests that look it up take either name.
- **The first CI run of the result check failed in WebKit on `color-contrast`** while the page was changing theme. The check now asks axe again until the page settles (8 s), and prints what axe found if it never does. It then passed on all three engines. I did not establish more than that: the screenshot of the failed run showed readable text.

The experiment diagrams (`apps/web/src/features/virtual-lab/experiments/DiagramSvg.tsx`) drew nothing for a diode, a Zener diode or a transistor, so the three Phase 8 experiments showed a diagram without their main part. They now have symbols: a triangle and bar for the diodes, and a base bar with an arrow on the emitter for the transistor (NPN out, PNP in). The unit test that checks that every part of every diagram is labelled found it.

### Not done in Phase 10

- Sparse or reused factorisation for large nonlinear benches.
- A performance test of dragging, in a browser.
- The accessibility work listed above, and a check with a screen reader.
- Range checks of parameters in the API.

## Phase 8D: digital electronics. Built in part, CI green on `ced1db8`. The first run failed on one web test that said the Digital group was not listed; it is listed now.

The kernel of `04` section 10 is built, with eight parts and four experiments. The way it is built (in the settle loop of the DC solve, with memory in the settings of the part) is written at the end of `04` section 10.

### What was built

| Part                 | Where                                                                                    | What it does                                                                                                                                                                                                                                        |
| -------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The kernel           | `lab-core` `logic.ts`                                                                    | Three-valued levels, the thresholds and output levels of the 74LS family, the supply modes, the truth tables of 7400, 7402, 7404, 7408, 7432, 7486, the 7474 dual D flip-flop with clear and preset, and the 7493 four-bit counter with its resets. |
| On the bench         | `lab-core` `netlist.ts`, `simulate.ts`, `catalogue.ts`                                   | The 14-pin IC takes a `device`. Its pins read the circuit, its outputs are sources in it, and its supply current is drawn from the supply. Settled gate by gate; a latch settles and a ring of inverters reports that it does not.                  |
| Memory               | `lab-core` `simulate.ts` (`withLogic`); web `benchStore.ts`                              | What a flip-flop or counter holds is written into the part as each solution arrives, and is saved with the bench.                                                                                                                                   |
| Findings             | `lab-core` `simulate.ts`; web `ConnectionsPanel.tsx`                                     | `IC_NOT_POWERED` for logic parts too, `IC_SUPPLY_OUT_OF_RANGE`, `LOGIC_LEVEL_UNDEFINED`, `OUTPUT_CONTENTION`. The last three count as mistakes in assessment mode.                                                                                  |
| Four experiments     | `lab-experiments` `nand-truth-table`, `half-adder`, `toggle-flip-flop`, `binary-counter` | The truth table of a NAND gate, a half adder from an XOR and an AND gate, a flip-flop that toggles on the rising edge of a switch, and a four-bit counter read at two counts by four meters. 14 experiments in all.                                 |
| The part on the page | web `PartArt.tsx`, `names.ts`                                                            | The part number is printed on the chip.                                                                                                                                                                                                             |

### Tests, at this commit (CI, `ced1db8`)

| Package           | Tests                                                                                                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `circuit-engine`  | 534 (unchanged)                                                                                                                                                        |
| `lab-core`        | 369 (45 new: `logic.test.ts` 25, `digital.test.ts` 20)                                                                                                                 |
| `lab-experiments` | 122 (24 new, the four experiments in the contract and results tests)                                                                                                   |
| `schemas`         | 75                                                                                                                                                                     |
| `api`             | 324 (unchanged)                                                                                                                                                        |
| `web`             | 544 (unchanged)                                                                                                                                                        |
| browser           | 242 passed on Chromium, Firefox and WebKit, with mobile (the four experiments are played through the page); 1 flaky, the password-reset journey, which passed on retry |

### Where the expected value comes from

The framework solves an expected reading from an analog diagram. For a digital experiment the diagram is the output of the part as a circuit (a source of the level's voltage, 100 Ω, the 10 MΩ of the meter), and the voltage of each task is written in the task from the truth table: 3.4 V for a 1 and 0.25 V for a 0. The contract test then runs the scripted solution on the bench, with the real kernel, and compares each reading with that. A wrong truth table in the kernel, or a flip-flop that does not count an edge, fails the contract test. What it does not check is that 3.4 V and 0.25 V are the right levels: they are the figures of a 74LS part and are the same constants in `logic.ts`.

### Tests

`logic.test.ts` has the truth tables, the edges, the clear and preset, and the counter. `digital.test.ts` has them on the bench: every row of a NAND gate read as a voltage, an input left alone, an LED driven from a low and from a high output, a chain of two and of eighteen inverters, a latch set, reset and holding, a ring that does not settle, two outputs in contention, supplies of 0 V, 3.5 V and 9 V, an input pulled down through 4.7 kΩ and through 330 Ω, a flip-flop that toggles on rising edges only and not at power-up, a counter that goes 0 to 15 and round, and the same bench again when solved again. The four experiments pass the contract test, with the readings of each within tolerance of the table.

### Where this differs from the specification, and why

1. **No propagation delay and no clock from the generator.** The bench is solved as a DC circuit, so a gate answers at once, and a clock has to be a switch. An experiment that shows the delay of a gate on the scope, or counts a generator's pulses, is not possible.
2. **Memory is in the settings of the part.** Two numbers, `state` and `clock`, which a student can see and change in the properties of the IC. A student who sets them is presetting the part, which is allowed.
3. **A 74LS input is a 12.5 kΩ pull-up (changed from 10 kΩ by the data sheet check of Phase 2: IIL at 0.4 V is 0.37 mA, inside the limit of 0.4 mA).** An input left alone reads high, which is what a 74LS input does. The voltage it floats to on a real part is about 1.4 V, not the supply.
4. **Power-up state is zero.** A real flip-flop powers up in a state that cannot be known.
5. **A part's damage is not modelled.** A supply of 9 V gives `IC_SUPPLY_OUT_OF_RANGE` and an undefined output, and the part does not fail.
6. **The first solution, before any instrument changed the circuit, has the gates undriven.** The check for an ammeter across a source reads that first solution, so a bench of logic with an ammeter across a gate output may be judged by it. Not tried.

### Known limits

- Eight parts of the 74 series: no shift registers, decoders, multiplexers, seven-segment display, 555 or logic probe.
- A chain of gates deeper than about 55 does not settle in the 60 passes of the loop.
- None of the new interface was looked at in a browser by me. The page-driven test of each experiment has to play a pulse (a switch closed and opened) with a pause between the two so that the bench is solved between them. A person cannot close and open a switch inside the 30 ms the bench waits before it solves, but a script can, and the test pauses for that reason.

## Regulators: the 7805 and 7812. Built, CI green on `2f650f3`.

This finishes the regulator half of the Phase 8 criterion "op-amp and regulator macro-models, with their limits shown", which the Phase 8 section above recorded as not built.

### What was built

| Part          | Where                                                   | What it does                                                                                                                                                                                                                                                |
| ------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The model     | `lab-core` `regulator.ts`, `netlist.ts`, `catalogue.ts` | A part `regulator` with leads IN, COM and OUT and a `model` of 7805 or 7812. Built of the engine's parts like the op-amp: a reference, a clamp 2 V below the input, a buffer, an output resistance (20 mΩ and 40 mΩ) and 5 mA of quiescent current at 10 V. |
| A finding     | `lab-core` `simulate.ts`; web `ConnectionsPanel.tsx`    | `REGULATOR_DROPOUT` (information) when the input is more than 1 V and the output is below 98% of its nominal value.                                                                                                                                         |
| On the page   | web `PartArt.tsx`, `names.ts`, `en.ts`                  | A TO-220 part with its number printed on it, in the Integrated circuits group.                                                                                                                                                                              |
| An experiment | `lab-experiments` `regulator-7805`                      | The output at inputs of 12, 9, 7.5, 6 and 5 V into 100 Ω: 5, 5, 5, 4 and 3 V. 15 experiments in all.                                                                                                                                                        |

### Limits of the model

- The output is 5.00 V and 12.00 V exactly, not the 4.8 V to 5.2 V of a real part. The dropout is 2 V at any load.
- No line regulation, no ripple rejection, no current limit, no thermal shutdown. A load that asks for more than a 7805 can give is not refused.
- Below an input of 2 V the two clamps of the model leave the output within 0.2 V of zero, not exactly at zero.
- The expected values of the experiment are written in it (the output is the smaller of 5 V and the input less 2 V), and are the figures of the model. They are not read from a part.

### Tests, at this commit (CI, `2f650f3`)

| Package           | Tests                                                         |
| ----------------- | ------------------------------------------------------------- |
| `circuit-engine`  | 534 (unchanged)                                               |
| `lab-core`        | 377 (8 new in `regulator.test.ts`)                            |
| `lab-experiments` | 128 (6 new: the experiment in the contract and results tests) |
| `schemas`         | 75                                                            |
| `api`             | 324 (unchanged)                                               |
| `web`             | 544 (unchanged)                                               |
| browser           | 246 passed on Chromium, Firefox and WebKit, with mobile       |

## The four rules left after Phase 9. Built, CI green on `f5bd4c3`.

| Rule                    | Where                          | What it does                                                                                                                          |
| ----------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `PSU_POLARITY_REVERSED` | `lab-experiments` `compare.ts` | The supply's plus is where the reference has its minus and the other way round. One finding, not one for each connection it breaks.   |
| `NO_GROUND`             | `lab-experiments` `compare.ts` | The supply's plus is connected and its minus goes nowhere. Replaces the connection it lacks.                                          |
| `TRANSISTOR_PINS_WRONG` | `lab-experiments` `compare.ts` | Two or more leads of a transistor on the nets of other leads of it (collector and emitter, or drain and source, swapped).             |
| `IC_REVERSED`           | `lab-core` `simulate.ts`       | An op-amp or logic IC with its supply the wrong way round: named instead of "no supply". Also counts as a mistake in assessment mode. |

They are worded in `en.ts` and shown in the experiment panel (the first three, as comparison findings, which cost 5 marks each in assessment mode, as the others do) and in the Connections tab (the last). A test builds each mistake from the scripted solution of an experiment and checks that it is the only finding.

Limits: `NO_GROUND` is only for a supply whose minus is unconnected; `IC_REVERSED` does not know where pin 1 should be, because the digital experiments have no reference circuit to compare with. A regulator put in backwards is not named. A rule of `04` section 9 about bias outside the active region (`TRANSISTOR_PINS_WRONG`) is not built.

Tests at this commit (CI): `lab-core` 380, `lab-experiments` 133, `web` 545, the others unchanged, and 246 in the browser on Chromium, Firefox and WebKit. The first two runs failed on a web test that expected the old "needs PSU1.NEG joined to R1.B" text for a supply minus that goes nowhere, which is `NO_GROUND` now, and on `NO_GROUND` taking out a missing lead at the plus along with the one at the minus.

## An amplifier experiment: the non-inverting amplifier. Built, CI green.

This is the amplifier half of the Phase 8 criterion "rectifier and amplifier experiments", in a DC setting, which the Phase 8 section recorded as not built. It is possible now because an experiment takes its readings by the pins of the bench (`U1.6`) and its expected values from the reference by the ids of the diagram (`U1.OUT`): the two do not have to share names, and the experiment does not compare with the reference (`compare: false`).

- **The experiment** (`lab-experiments` `non-inverting-amplifier`): an LM741 on 9 V with a 10 kΩ and a 1 kΩ resistor, gain 11, an input from a second supply at 0.2, 0.4, 0.6 and 1.0 V. The expected output is read from the ideal op-amp of the reference (2.2, 4.4 and 6.6 V) and, for the last, written in the experiment as the 7.5 V the model stops at (the supply less 1.5 V). 16 experiments in all.
- **What it shows:** the output follows the gain, then stops at the limit of the supply: the amplifier is saturated.
- **Limit:** the gain is the DC gain, read with a multimeter. An AC amplifier, a frequency response, or a rectifier needs a reading of a waveform, which the experiment framework does not take. **No rectifier experiment is built.** The 7.5 V is a figure of the model (`opamp.ts`), as the 3.4 V and 0.25 V of the digital experiments are.

CI green on `3fa9d1f`: 16 experiments, and the diagram of the amplifier draws the ideal op-amp (the first run failed on the diagram test, which found the op-amp undrawn).

## The circuit in the PDF report. Built, CI green on `9d51805` (146 tests in `lab-experiments`).

The PDF of Phase 9 was text and tables only. It has the drawing of the circuit now, under its own heading, as vector graphics.

- `lab-experiments` `pdfDiagram.ts` reads the SVG that the page makes for the HTML report (`DiagramSvg`, already in the report as `diagramSvg`) and writes it as PDF operators: lines, polylines, polygons, rectangles and circles (four curves each), groups that are moved and turned, strokes and fills in black, and text in Helvetica. `pdf.ts` puts it after the objective, scaled to the width of the text and held to 230 points in height, and paginates around it.
- Nothing is rasterised and no library is used. The page needed no change: the report already carried the markup.
- Tests (`pdfDiagram.test.ts`): the viewBox, transforms in order, the scaling and the box, one operator for each shape, a rectangle that turns with its group, every point inside the box, the escaping of brackets in text, and a PDF whose streams are as long as they say and whose table of objects is where it says.
- Limits: it draws what `DiagramSvg` draws and nothing else of SVG. No colours (the page's theme is not in a report), no gradients, no clip paths. A text is placed by an estimate of its width (half its size for each character), which is right enough for the labels of a diagram and not for anything longer. Ω is written as "ohm" there as in the rest of the PDF. I did not look at the PDF in a viewer: the test reads the operators, not the picture.

## Phase 3 of the engineering plan: the 2D laboratory workspace. Built, CI green on `38a9c65`.

Press-and-drag wires, a refusal of a wire across a supply, align and distribute, switches for snap, grid and lead names, a context menu, a shortcut list, badges and a status strip for findings, a data sheet in the properties, fit-to-content, and layouts for a tablet and a phone. A browser test does the whole workflow with the mouse (drag parts, wire, measure 6.00 V, save, reload). The audit, design, tests and limits are in [`../PHASE3_VIRTUAL_LAB.md`](../PHASE3_VIRTUAL_LAB.md). Not built: curved wires, pinch zoom, a Run button (the circuit is solved after every change).

## Phase 4 of the engineering plan: the component library. Built; CI result in `COMPONENT_LIBRARY.md` section 10.

72 entries over 38 types: 17 new part types with models (rheostat, transformer, fuse, relay, photodiode, bridge rectifier, P-channel MOSFET, SCR, TRIAC, optocoupler, 79xx regulators, SPDT switch, seven-segment display, logic probe, logic indicator, clock source, a 16-pin IC), the NE555 and the LM324, and six more logic ICs (74164, 74138, 74139, 74148, 74151, 74153). A relay, a thyristor and a 555 keep a state that is solved for and saved with the bench. The browser has groups, search, filters, favourites, recent entries, a pinout picture and a data sheet. What is simplified or missing is in [`../COMPONENT_LIBRARY.md`](../COMPONENT_LIBRARY.md) section 8: there is no time in the latches (a 555 astable does not run), the figures were not re-read from the data sheets, four parts have the pin order of another part, and 36 entries have no schematic symbol.

## Phase 5 of the engineering plan: the virtual instruments. Built; the sheets, the checks and the CI result are in [`../INSTRUMENTS.md`](../INSTRUMENTS.md).

Four new instruments (analog voltmeter, analog ammeter, LCR meter, logic analyzer), each in the netlist as a model of its own and read from the solution; scope persistence and a peak measurement; a generator output impedance of 50, 75 or 600 ohm; five new findings (`ANALOG_REVERSED`, `LCR_ENERGISED`, `LCR_OUT_OF_RANGE`, `LA_NO_GROUND`, and `RANGE_EXCEEDED` now also for a pointer). Each instrument is shown in a circuit in the browser spec `virtual-lab-instruments.spec.ts`, against a hand calculation. Not built: a clock in the logic parts (a counter does not count in the timing diagram), AC ranges and damage for the analog meters, a DC bias for the LCR meter.

## Phase 6 of the engineering plan: AC circuits and waveform simulation. Built; the design, closed forms, validation tables and limits are in [`../AC_LAB.md`](../AC_LAB.md).

A mains supply and a centre-tap transformer; a steady-state start for circuits with a source that varies and a part with memory; recovery for diode switching in the transient solver; a module of closed forms and measures of a record (`lab-core/src/ac`); a waveform study of the bench (voltage across, current through, phase, power, ripple, PIV) as a tab of the bench; and eight experiments, which take the experiment count from 16 to 24: measuring an AC voltage, RC, RL and RLC circuits, and half-wave, full-wave (centre tap), bridge and filtered bridge rectifiers. Their readings are waveform measurements of the scope and multimeter readings, and every expected value is a closed form that does not call the simulator; `acExperiments.test.ts` checks those against the engine's phasor solver, and `waveforms.test.ts` checks the traces against Kirchhoff's laws and a balance of power. Not built: parallel resonance and power factor correction as experiments (their closed forms and a bench test are), saturation of the transformer, a DC bias for the AC coupling of the scope.

## Phase 7 of the engineering plan: analog electronics and semiconductor experiments. Built; the design, closed forms, validation tables and limits are in [`../ANALOG_LAB.md`](../ANALOG_LAB.md).

The op-amp has an input offset voltage, bias and offset currents, a slew rate and an output current limit, in the engine's own elements; the regulators have line regulation, a current limit, thermal shutdown from the power in the part, and the LM317 is a new adjustable part; a module of closed forms (`lab-core/src/analog`) solves the diode, Zener, transistor, op-amp and regulator circuits without the engine; a frequency-response tab sweeps the generator and reads the cutoff, bandwidth and gain-bandwidth product off the curve; and ten experiments take the count from 24 to 34: diode V-I, Zener characteristics, the Zener regulator, the transistor's characteristics, the common-emitter amplifier, the inverting and non-inverting op-amp amplifiers, the integrator and the differentiator, and the 7805 and 7812. An expected value can now read the bench (`part('R1', 'resistance')`) and the value it had when the reading was taken is stored with the reading. Two defects of earlier phases were found and fixed on the way: a time solve was started before its capacitors had settled (the scope read a slow integrator 10 percent high and an amplifier with coupling capacitors not at all), and a supply set to 0 V across a small resistance was named a short circuit. Not built as experiments: the PNP, common-collector and common-base stages, summing and difference amplifiers, the comparator, the Schmitt trigger, the active filters, the clipper, the clamper and the LED, which have bench tests against closed forms.

## Phase 8 of the engineering plan: digital electronics and logic simulation. Built; the design, the cells, the validation tables and the limits are in [`../DIGITAL_LAB.md`](../DIGITAL_LAB.md).

An event-driven simulator (picosecond time, delta cycles, inertial delays, set-up and hold, a guard on loops); a library of cells that defines each logic IC once for the bench and for the simulator, with twelve new ICs (JK flip-flop, registers, synchronous and decade counters, an up and down counter, a universal shift register, an adder, a comparator, a seven-segment decoder, a converter to BCD, an XNOR); the older parts run in it as cells, tested against `logic.ts`; the bench run in time with its clocks; the logic analyzer reading the logic with its delays, and a timing diagram tab; chains of gates that settle in a few passes however long they are; and eight experiments, which take the count from 34 to 42. The experiments read the analyzer, as a whole number of levels or as a timing, and expect truth tables and arithmetic written in them. A defect of Phase 7 was found: a bench with only 16-pin ICs did not keep the state of its parts between the steps of a solution.

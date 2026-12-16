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

### Phase 7 starts with

The function generator and the oscilloscope, the waveform sources of the engine with the backward-Euler restart, AT-S1 to AT-S4, RLC and phasor readings, and the transient solve with its time grid.

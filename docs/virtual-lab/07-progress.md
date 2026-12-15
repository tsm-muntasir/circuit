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

### Phase 4 starts with

The instrument jacks and wire kinds banana and alligator, the power supply (voltage, current limit and its indicator), the digital multimeter and its probes as parts of the bench, and the first connection of an instrument to the breadboard through wires.

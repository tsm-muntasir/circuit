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
| Drag, drop, rotate, zoom, pan, undo, redo, save and reset with mock parts | Met. Unit tests of the state machine (27), the store (13), the page (30), saving (8) and storage (5), and browser tests on three browsers.                                                                                                                                                                                                       |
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

### Phase 3 starts with

The seating model (`02` section 4), the connectivity graph and the strip table (`04` sections 2 and 3), jumper wires, leads that snap into holes with the DIP straddling the gap, the tests AT-C1 to AT-C3, and the property test of the union-find against an independent search.

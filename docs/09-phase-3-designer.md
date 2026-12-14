# Phase 3: Circuit Designer. Decisions and Verification

## Objectives

An editor that models electrical connectivity correctly, and a `compile()` step that turns the drawing into the netlist the solvers will use. Crossing wires must never connect by accident.

## What was built

### Engine (`packages/circuit-engine`), tested and verified

| Module                           | Contents                                                                                                                                                                                                                                                    |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `model/`                         | Catalog of all 27 component types: terminals, parameters with limits and defaults, reference prefixes, release in which the solver supports each part. `validateParam` parses `4.7k`, `2.2 kΩ`                                                              |
| `schematic/types.ts`             | `SchematicDocument`: components, junctions, wires with bend points, net labels, analysis ports                                                                                                                                                              |
| `schematic/geometry.ts`          | Terminal positions for all 16 rotate/flip orientations, grid snapping, point-on-wire and segment-crossing tests                                                                                                                                             |
| `schematic/commands.ts`          | Add, move, rotate, flip, delete, copy, cut, paste. Edit values and references. Add wires. Split a wire with a junction. Finish a wire on a terminal, a junction or the middle of another wire. Net labels, ports, document settings. All pure and immutable |
| `schematic/history.ts`           | Undo and redo (200 steps), as snapshots                                                                                                                                                                                                                     |
| `schematic/hit.ts`, `routing.ts` | What is under a point, rubber-band selection, nearest point on a wire, document bounds, orthogonal routing                                                                                                                                                  |
| `schematic/session.ts`           | Selection, clipboard, undo history and error message as one state with pure transitions. A drag is one undo step                                                                                                                                            |
| `schematic/samples.ts`           | Two example circuits from the golden corpus (divider, series-parallel)                                                                                                                                                                                      |
| `compile/`                       | `compile(doc)` produces the `Circuit` netlist and diagnostics                                                                                                                                                                                               |

### Web (`apps/web/src/features/designer`), written but not run

Custom SVG canvas with pan, zoom, drag, box selection, wire drawing with orthogonal routing, junction creation on drop; component palette (search, categories, click or drag to place); property editor with inline validation; toolbar; problems list and parts table; autosave to browser storage; open and download JSON; export SVG and PNG; keyboard shortcuts; 27 symbols in ANSI and IEC styles.

## How the connectivity rule is enforced

1. A wire connects only the two endpoints it names. Its drawn path is decoration.
2. A wire reaches the middle of another wire only through a junction that `connectAnchors` creates by splitting the target wire. Splitting keeps both original endpoints, so connectivity is unchanged by it.
3. `compile()` unions terminals through wires, junctions, equal net-label names and ground symbols, and nothing else.
4. Things that **look** connected but are not produce warnings: terminals that touch, a junction or terminal lying on another net's wire, a junction within one grid cell of a terminal. Optionally, crossings are reported as information.

## Changes from the Phase 1 design

| Change                                                         | Reason                                                                                                                                   |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Custom SVG canvas instead of React Flow (ADR-014)              | The engine already holds the editing logic. The spike could not be run                                                                   |
| Snapshot undo instead of Immer patches (ADR-015)               | Simpler, no dependency, enough for single-user editing                                                                                   |
| Snap to grid is always on. The grid can be hidden (`G`)        | Terminals must sit on grid points for wires to meet them cleanly. A snap toggle would allow off-grid parts that cannot be wired reliably |
| Rotate and flip act on each selected part in place             | Rotating a group about its centre is not built yet                                                                                       |
| `Ctrl+S` is not bound                                          | There are no named versions yet (Phase 7). Autosave runs continuously, and `Ctrl+S` would suggest otherwise                              |
| PDF export is not built                                        | Scheduled for 0.2 in the PRD. SVG and PNG are done                                                                                       |
| Voltage and current annotations on the canvas wait for Phase 4 | There is no solver to produce them yet                                                                                                   |

## Verification

### Run in the planning sandbox

| Check                        | Result                                                                                                                                                                                                                             |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine tests (`node --test`) | **162 of 162 pass** (44 from Phase 2, 118 new)                                                                                                                                                                                     |
| Engine coverage              | 98.5% lines, 90% branches, 94% functions                                                                                                                                                                                           |
| `tsc --strict` on the engine | No errors                                                                                                                                                                                                                          |
| Mutation checks              | Four deliberate bugs. Three were caught by tests (net labels not merged, ground symbols not merged, split dropping bend points). One was not (removing a sort), because the numbering was already ordered by construction          |
| Immutability                 | Test documents are deep-frozen, so any command that modified its input would throw                                                                                                                                                 |
| Connectivity                 | Voltage divider matches the netlist in the design. Crossing wires stay separate. A wire dropped on a wire connects all four terminals. Reordering the document's keys, and rotating or flipping parts, leave the circuit unchanged |
| Sample circuits              | Both compile with no diagnostics, including crossing reports                                                                                                                                                                       |
| Web code against the engine  | A `tsc` run with stubbed third-party types found no misuse of the engine API in the designer, pages or store                                                                                                                       |
| Prettier                     | All files parse and are formatted                                                                                                                                                                                                  |

### Run by GitHub Actions on the pushed branch (all steps green)

First real run, with a fresh `pnpm install`: `prisma validate`, Prettier, ESLint (including the dependency rules), `tsc` in every package, all tests (engine 162, `schemas` 2 files, API 4 files, web 11 files, all passing), and the production builds of the web app and the API. This also clears the Phase 2 items that were marked "not run" in `08-phase-2-foundation.md`.

### Still not verified

- Anything that needs a person and a browser: how the canvas looks and feels, drag and zoom, wire drawing, symbol proportions, the PNG export, responsive layout
- Performance against NFR-4 (500 parts at 60 fps)
- Docker image builds and `docker compose up`
- The database migration (`prisma migrate dev`) against a running PostgreSQL

## Known gaps and risks

1. **The canvas has never been looked at in a browser.** Its tests pass, but expect visual and interaction bugs on first use: symbol proportions, label positions, pointer handling, the PNG export (it relies on the browser decoding an SVG image).
2. **Keyboard-only editing is incomplete.** Placing and wiring need a pointer. The Parts table gives screen-reader users the structure, and shortcuts cover edit operations, but NFR-10 (every control keyboard-operable, including wiring) is **not met** yet. It must be fixed before the 0.1 release. _(Phase 8: Enter places a part from the library, and the Parts tab has a form for wiring. See [14-phase-8-hardening.md](14-phase-8-hardening.md).)_
3. **Rendering performance** is untested. The whole drawing layer re-renders when the document changes. Per-part memoisation is the first step if NFR-4 fails.
4. **Wire routing is basic**: one elbow, no avoidance of parts. Bend points can be added by clicking, but there is no way to drag an existing wire's bend points yet.
5. The document schema in `@eee/schemas` is compiled in CI and matches the engine type.
6. **Net-label placement** has no UI yet. The engine supports labels and tests them, but the toolbar has no label tool.
7. **Port selection** for Thevenin and Norton has no UI yet. The engine supports ports. It arrives with the analysis panel in Phase 4.

## Next

Phase 4 (analysis engine) can start in the engine package without a browser: MNA assembly, dense LU, structure checks, DC analysis, and then the theorem solvers, all testable here against the golden corpus. The web items above need a machine with packages installed.

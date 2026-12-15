# 05. Software Architecture, Data and API

## 1. Rendering technology (decision D2)

The master prompt asks to evaluate rendering libraries before choosing. The requirements that decide it: exact hole targeting on a board with up to 830 tie points, 40 to 100 movable objects, instruments that are mostly text and controls, keyboard and screen-reader paths (NFR-10), testability without a pixel comparison, and consistency with the Designer, which is already measured at 60 fps with 500 parts.

| Option                           | For                                                                                                                                                                                                                                                    | Against                                                                                                                                                                                             | Verdict                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| **Custom SVG** (as the Designer) | One DOM, so keyboard focus, ARIA, text and browser zoom work. Instruments are ordinary HTML and SVG controls, which are testable with Testing Library and Playwright. Geometry is arithmetic on a grid. Same technique and test tools as the Designer. | Heavy drawing needs care: memoised views, one pattern for the holes.                                                                                                                                | **Chosen**                                                                    |
| React Konva (canvas)             | Fast for thousands of shapes                                                                                                                                                                                                                           | Canvas content is invisible to assistive technology and to DOM tests. Text controls (knobs with numeric entry, LCDs) must be re-implemented. A second interaction system next to the Designer's.    | Rejected                                                                      |
| React Flow                       | Quick node-and-edge graphs                                                                                                                                                                                                                             | A node graph is the wrong model: a hole is not a node, a lead is not an edge, and strips are implicit. The conversion code would be larger than a custom layer. Its handles do not model insertion. | Rejected for the bench. Not needed for the schematic view either (see below). |
| Three.js or other 3D             | Realistic look                                                                                                                                                                                                                                         | Hit testing and keyboard access are much harder, assets cost much more, and it adds no electrical meaning.                                                                                          | Out of scope                                                                  |

The **schematic view** reuses the Designer's SVG symbols and its layout code on the netlist, so no graph library is added. Recharts stays for the report graphs and the oscilloscope's secondary plots. The oscilloscope screen itself is an SVG path, drawn from sampled data with the same decimation utility used elsewhere.

Dependencies to add: none for Phase 2. A PDF library is chosen in Phase 9 after a spike (D6).

## 2. Frontend architecture

```
apps/web/src/features/virtual-lab/
  bench/               BenchCanvas, BoardView, PartView, WireLayer, ProbeLayer, DragGhost, geometry/
  breadboard/          drawing of boards from lab-core models, hole highlight, rail marks
  parts-library/       Tray, part SVG components (resistor bands from value, LED, TO-92, DIP ...)
  instruments/         PowerSupply, Multimeter, Oscilloscope, FunctionGenerator, knobs, LCD
  wire-editor/         wire drawing, route editing, recolour
  interactions/        pointer state machine, keyboard cursor, hit tests (all pure, DOM-free)
  state/               benchStore, uiStore, resultsStore, experimentStore
  views/               Physical, Schematic, Measurement, Analysis
  panels/              Properties, Findings, Console, ObservationTable, ExperimentSteps
  hooks/               useSolve (worker), useAutosave, useBenchShortcuts
  i18n keys:           'vlab.*' in the shared catalogue

apps/web/src/pages/virtual-lab/   route pages: Bench, ExperimentLibrary, ExperimentDetails, Reports, Report
apps/web/src/workers/             lab.worker.ts (compile and solve)
```

The master prompt's suggested layout is followed where it matches (`features/virtual-lab/...`, `pages/...`). The `circuit-engine` folder it lists is the existing package. The `experiments`, `measurements` and `visualization` entries become packages (`lab-experiments`) or modules inside the feature, as below.

### 2.1 Separation of concerns

| Concern              | Lives in                                                  | May import                                                   |
| -------------------- | --------------------------------------------------------- | ------------------------------------------------------------ |
| Visual rendering     | `bench/`, `breadboard/`, `parts-library/`, `instruments/` | React, `lab-core` types and geometry, state selectors        |
| User interaction     | `interactions/`                                           | `lab-core` (geometry, validity) and state actions. No React. |
| Circuit topology     | `lab-core` (`connectivity`)                               | nothing from the web                                         |
| Simulation state     | `resultsStore` (a cache of worker output)                 | worker client                                                |
| Instrument behaviour | `lab-core` (`instruments`)                                | `circuit-engine`                                             |
| Educational content  | `lab-experiments`                                         | `lab-core` types                                             |

The rule is enforced by an ESLint import restriction and a test that lists each package's imports.

### 2.2 State

- **`benchStore`** holds the `BenchDocument` and an undo history (the Designer's history module is reused as a pattern: a past and future stack of document snapshots, with commands grouped into one entry per gesture, so dragging a part is one undo step).
- **`uiStore`** holds view, selection, zoom, pan, open panels, keyboard cursor. Not saved in the document, not undoable.
- **`resultsStore`** holds the latest solved results, findings and the readings, keyed by the connectivity hash. It is written only by the worker client.
- **`experimentStore`** holds the loaded experiment, current step, observation records.

Instrument knob changes are document changes (they alter the circuit), so they go into the undo history, grouped by a short time window so turning a knob is one step.

### 2.3 Interaction state machine

A pure reducer `(state, event) -> (state, effects)` with states `idle`, `draggingPart`, `drawingWire`, `draggingProbe`, `panning`, `marquee`, `editingKnob`. Events are abstract (`pointerDown(target, point)`, `key(...)`), so the machine is unit-tested without a browser, and the Designer's approach is the model. Keyboard actions map to the same events, so the keyboard path cannot drift from the pointer path.

## 3. Backend architecture

New modules inside the existing `apps/api/src` structure.

| Layer        | Files                                                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Routes       | `routes/lab.routes.ts`                                                                                                                      |
| Controllers  | `controllers/lab.controller.ts`                                                                                                             |
| Services     | `services/labSession.service.ts`, `labMeasurement.service.ts`, `labSubmission.service.ts`, `labReport.service.ts`, `labProgress.service.ts` |
| Repositories | `repositories/` additions for each table, behind the existing store interface (so the in-memory contract tests also cover them)             |
| Validators   | Zod schemas in `packages/schemas/src/lab*.ts`                                                                                               |
| Simulation   | The service uses `packages/lab-core` in the existing worker pool, with the same timeouts and limits as `analysis`                           |

The master prompt's directories `experiments/`, `instruments/`, `reports/` map to: experiments are data in a package (section 6), instruments are in `lab-core`, and report generation is client-side (section 7), so the API stores reports and does not render them.

Server limits (checked at the boundary, in addition to the schema):

| Limit                                  | Default                                 |
| -------------------------------------- | --------------------------------------- |
| Session document size                  | 1 MB                                    |
| Parts per document, wires per document | 300, 600                                |
| Sessions per user                      | 200                                     |
| Measurements per session               | 500                                     |
| Solve wall-clock timeout               | same as analysis worker timeout         |
| Transient steps                        | same cap as the existing analysis route |

## 4. API specification

Base path `/api/v1`. All routes require authentication unless noted. Errors use the existing problem format. Optimistic concurrency follows `PUT /projects/:id/draft`.

| Method and path                              | Purpose                                                                                                                                                       | Request                                               | Response                                                     |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------ |
| `GET /lab/experiments`                       | List experiments (static data, cacheable)                                                                                                                     | query `group`, `q`                                    | `{ data: ExperimentSummary[] }`                              |
| `GET /lab/experiments/:slug`                 | One experiment definition                                                                                                                                     |                                                       | `Experiment`                                                 |
| `GET /lab/parts`                             | Part catalogue (static)                                                                                                                                       |                                                       | `PartDefinition[]`                                           |
| `POST /lab/sessions`                         | Create a session, empty or from an experiment                                                                                                                 | `{ name?, experimentSlug?, mode }`                    | `LabSession` (201)                                           |
| `GET /lab/sessions`                          | List own sessions                                                                                                                                             | `experimentSlug?`, `status?`, `page`, `pageSize`      | page                                                         |
| `GET /lab/sessions/:id`                      | Open a session                                                                                                                                                |                                                       | `LabSession` with `document`, `revision`                     |
| `PUT /lab/sessions/:id/document`             | Autosave                                                                                                                                                      | `{ document, baseRevision }`                          | `{ revision }`, **409** with the current revision when stale |
| `PATCH /lab/sessions/:id`                    | Rename, change mode (before submit)                                                                                                                           |                                                       | `LabSession`                                                 |
| `DELETE /lab/sessions/:id`                   | Soft delete                                                                                                                                                   |                                                       | 204                                                          |
| `POST /lab/sessions/:id/measurements`        | Record a reading. The server **re-solves the stored document** at `revision` and derives the reading itself. The client sends which instrument and the label. | `{ revision, instrumentId, label, quantity }`         | `LabMeasurement` (201)                                       |
| `GET /lab/sessions/:id/measurements`         | List                                                                                                                                                          |                                                       | `LabMeasurement[]`                                           |
| `DELETE /lab/sessions/:id/measurements/:mid` | Remove                                                                                                                                                        |                                                       | 204                                                          |
| `POST /lab/sessions/:id/submit`              | Assessment: run the rules and the experiment's checks on the stored document, store the findings, freeze the session                                          | `{ revision }`                                        | `LabSubmission`                                              |
| `GET /lab/sessions/:id/submission`           | Read the submission                                                                                                                                           |                                                       | `LabSubmission`                                              |
| `POST /lab/sessions/:id/reports`             | Create a report from the session's records                                                                                                                    | `{ title, studentName, studentNumber?, conclusion? }` | `LabReport` (201)                                            |
| `GET /lab/reports`, `GET /lab/reports/:id`   | List and open                                                                                                                                                 |                                                       |                                                              |
| `PUT /lab/reports/:id`                       | Edit                                                                                                                                                          | `{ title?, conclusion?, tables? }`                    | `LabReport`                                                  |
| `DELETE /lab/reports/:id`                    | Delete                                                                                                                                                        |                                                       | 204                                                          |
| `GET /lab/progress`                          | Per-experiment status and best score                                                                                                                          |                                                       | `LabProgress[]`                                              |

Principles:

- **The server never trusts a reading from the browser.** A saved measurement is recomputed from the stored document, so a stored record means "this bench, this engine version, this number". This is the same rule the saved-runs feature already follows.
- Interactive solving does **not** go through the API. Mouse movement and knob changes stay in the browser, as the prompt requires.
- Only the owner reads or writes a session. An instructor read route is part of a later release (D9).
- Rate limits on create, autosave and measurement routes follow the existing limiter setup.

## 5. Database

Static content (the part catalogue, the instrument specs, the experiments) is **in the repository**, versioned with the code, not in the database. The reason: part models are code (equations), so a database copy of the _catalogue_ would have to carry code or would drift from the code that implements it. Experiments are reviewed content with tests (section 6). The database stores everything a **user** creates.

The master prompt lists catalogue, models and experiments as tables. The additive way to honour the intent is a later `LabCustomExperiment` table for instructor-authored experiments that use the same schema. It is not in v1 (D3).

```prisma
enum LabMode          { LEARNING ASSESSMENT }
enum LabSessionStatus { IN_PROGRESS SUBMITTED }
enum LabProgressState { NOT_STARTED IN_PROGRESS COMPLETED }

model LabSession {
  id             String           @id @default(uuid()) @db.Uuid
  userId         String           @db.Uuid
  name           String
  experimentSlug String?
  mode           LabMode          @default(LEARNING)
  status         LabSessionStatus @default(IN_PROGRESS)
  document       Json             // the BenchDocument
  schemaVersion  Int
  revision       Int              @default(1)
  createdAt      DateTime         @default(now())
  updatedAt      DateTime         @updatedAt
  deletedAt      DateTime?
  user           User             @relation(fields: [userId], references: [id], onDelete: Cascade)
  measurements   LabMeasurement[]
  reports        LabReport[]
  submission     LabSubmission?
  @@index([userId, updatedAt])
  @@index([userId, experimentSlug])
}

model LabMeasurement {
  id               String     @id @default(uuid()) @db.Uuid
  sessionId        String     @db.Uuid
  instrumentId     String
  label            String
  quantity         String     // 'dcVoltage', 'dcCurrent', 'resistance', 'scope.vpp', ...
  value            Float?     // null when the instrument showed OL or an error
  display          String     // what the instrument showed, so a report matches the screen
  unit             String
  sessionRevision  Int        // the document revision it was computed from
  connectivityHash String
  engineVersion    String
  verified         Boolean
  createdAt        DateTime   @default(now())
  session          LabSession @relation(fields: [sessionId], references: [id], onDelete: Cascade)
  @@index([sessionId, createdAt])
}

model LabReport {
  id          String     @id @default(uuid()) @db.Uuid
  sessionId   String     @db.Uuid
  userId      String     @db.Uuid
  title       String
  studentName String
  studentNumber String?
  content     Json       // tables, calculations, graphs data, conclusion; schema-versioned
  schemaVersion Int
  createdAt   DateTime   @default(now())
  updatedAt   DateTime   @updatedAt
  session     LabSession @relation(fields: [sessionId], references: [id], onDelete: Cascade)
  user        User       @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@index([userId, updatedAt])
}

model LabSubmission {
  id             String     @id @default(uuid()) @db.Uuid
  sessionId      String     @unique @db.Uuid
  userId         String     @db.Uuid
  experimentSlug String
  findings       Json       // rule findings with evidence
  score          Float?
  maxScore       Float?
  engineVersion  String
  submittedAt    DateTime   @default(now())
  session        LabSession @relation(fields: [sessionId], references: [id], onDelete: Cascade)
  user           User       @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model LabProgress {
  userId         String           @db.Uuid
  experimentSlug String
  state          LabProgressState @default(NOT_STARTED)
  attempts       Int              @default(0)
  bestScore      Float?
  lastSessionId  String?          @db.Uuid
  updatedAt      DateTime         @updatedAt
  user           User             @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@id([userId, experimentSlug])
}
```

**Parts, wires and connections as tables?** The prompt lists "circuit components" and "electrical connections" as entities. They are stored inside `document`, as the Designer's `Project.draft` is. Reasons: the session is always loaded and saved whole, the document is validated by one schema, undo/redo and autosave work on the whole, and the app needs no query across other users' parts. If a later feature needs "which sessions used a BJT", a derived index table can be filled from the document without changing the source of truth. Relational integrity is kept for everything that is queried and owned: users, sessions, measurements, reports, submissions, progress.

**Restoring a complete session** needs: positions, board placements, seatings and wire routes, part values and tolerance factors, damage states, instrument front-panel settings and seatings, simulation settings, experiment step and records. All of these are in `BenchDocument` (`04` section 2.1).

The data export and account-deletion features already cover every table with `userId` and must be extended in Phase 2's migration, with tests, so no Virtual Lab data is missed by export or erase.

## 6. Experiment definition format (decision D3)

An experiment is a TypeScript object in `packages/lab-experiments/src/experiments/<slug>.ts`, validated by a Zod schema when loaded and by a generic contract test in CI. Adding an experiment is adding a file. No engine or application code changes.

```ts
interface Experiment {
  slug: string; // 'ohms-law'
  title: string;
  group: 'basic' | 'theorems' | 'ac' | 'electronics' | 'digital';
  level: 1 | 2 | 3;
  minutes: number;
  objective: string;
  theory: Block[]; // paragraphs and KaTeX
  requires: { parts: PartNeed[]; instruments: string[]; board: string };
  reference: ReferenceCircuit; // the ideal netlist by terminal identity (R1.A joins V1.+ ...)
  start: Partial<BenchDocument>; // initial instrument state, board, parts on the tray
  steps: Step[]; // guided procedure
  tasks: MeasurementTask[]; // what to measure and record
  table: ObservationTableSpec; // columns, rows, formulas
  questions: Question[];
  grading: { checks: Check[]; weights: Record<string, number> };
}
interface Step {
  id: string;
  text: string;
  why: string;
  hint?: string;
  done: Check;
}
type Check =
  | { kind: 'partPlaced'; ref: string; on?: 'board' }
  | { kind: 'joined'; a: string; b: string } // terminals or jacks are on one net
  | { kind: 'notJoined'; a: string; b: string }
  | { kind: 'meterMode'; instrument: string; mode: string }
  | { kind: 'meterJack'; instrument: string; jack: string }
  | { kind: 'setting'; instrument: string; key: string; within: [number, number] }
  | { kind: 'outputEnabled'; instrument: string }
  | { kind: 'recorded'; task: string };
interface MeasurementTask {
  id: string;
  label: string;
  instrument: string;
  quantity: string;
  expected: Quantity;
  unit: string;
  tolerance?: number;
}
```

`expected` is an expression evaluated against the **reference solve** (`04` section 8.3), for example `v('R1.A','R1.B')` or `i('R1')`, or a formula. Expressions use a small safe expression language with a hand-written parser. `eval` and `Function` are never used (the app's CSP forbids them as well).

Observation-table formulas (`R = V / I`) use the same language over the cell names in the table.

**The contract test** runs for every experiment: the schema is valid, the reference netlist solves and verifies, every check refers to a part, terminal or instrument that exists, every task's expression parses and evaluates to a finite number, every table formula parses, and the experiment completes when a scripted solution (also data, `solution`) is applied to the start state. An experiment without a working scripted solution fails CI, so a published experiment can always be finished.

## 7. Reports and PDF

The report document (`LabReport.content`) holds: experiment title and objective, student details, date, the observation tables with the recorded readings and display strings, the calculations (the formulas used and their values), the graphs' data series, the percentage error between measured and expected, the circuit diagram as stored SVG, a findings summary for assessment mode, and the student's conclusion.

PDF export is **client-side** from the stored report (D6), so account data does not leave the browser. A short spike in Phase 9 picks the library by these criteria: output of vector text and the SVG diagram, embedded fonts for non-Latin text, bundle size, licence, and keeping the CSP (no `eval`). Until then the report is an HTML page with a print stylesheet, which is a working fallback.

## 8. Security

- Every document is parsed by Zod on load and on save, with size and count limits, and rejects NaN, infinities, and out-of-range values.
- The server solves only with the same limits as the existing analysis endpoint.
- No `eval`, no dynamic code from experiment data. Experiment data is code-reviewed content, but it is also schema-validated at load.
- Session ownership is checked on every route. Tests include cross-user access.
- Rate limits on write routes. Audit-log entries for submit and delete.

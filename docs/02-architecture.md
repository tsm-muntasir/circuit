# System Architecture

## 1. Architectural principles

1. **The engine is a library, not a service.** `circuit-engine` is pure TypeScript with no DOM, React, Express, or Node-specific imports. The browser (in a Web Worker) and the API server both import the same code, so results cannot differ between the two.
2. **One canonical circuit representation.** The editor produces a `SchematicDocument`. A deterministic compiler turns it into a `Circuit` (netlist). Solvers consume only `Circuit`.
3. **The editor library is a view.** The source of truth is our own document model in a store. React Flow renders it. Replacing React Flow later means replacing one adapter.
4. **Never trust the client.** The server re-validates and re-compiles documents. Server-side analysis has hard resource limits.
5. **Explanations come from data.** Solvers emit a structured trace. Text and LaTeX are rendered from it. Language models are optional, downstream, and cannot change numbers.
6. **Defer rather than approximate.** An element or analysis whose model isn't implemented returns an explicit "unsupported" diagnostic.

## 2. System context

```mermaid
flowchart LR
    U[User browser] -->|HTTPS| WEB[Static web app<br/>React + Vite]
    WEB -->|REST /api/v1| API[Express API]
    WEB -.->|postMessage| WK[Web Worker<br/>circuit-engine]
    API --> ENG[circuit-engine<br/>same package]
    API --> DB[(PostgreSQL)]
    API -->|SMTP provider| MAIL[Email service]
    API -.->|optional, feature-flagged| LLM[LLM provider<br/>explanations only]
    API -.-> OBS[Logs / error tracking]
```

Solid lines are v1. Dotted lines are optional or later.

### Where each computation runs

| Computation                                                         | Runs in                                         | Reason                                                                              |
| ------------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------- |
| Live validation, DC/AC solve, theorem solve, calculators            | Browser Web Worker                              | Instant feedback, works offline, no server cost                                     |
| Transient simulation (interactive)                                  | Browser Web Worker, streaming samples to the UI | Pause/resume and animation need low latency                                         |
| Saved analysis, report generation, practice marking, Problem Solver | Server (same engine)                            | Authoritative result, stored with engine version; marking must not trust the client |
| LLM explanation                                                     | Server                                          | Keeps keys off the client, enables the number check                                 |

## 3. Technology decisions

Versions are pinned at the start of Phase 2 after checking current stable releases. Nothing below depends on a specific version.

| Area             | Choice                                                                                                                                                            | Why                                                                                                                            | Alternatives considered                                                                                |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Language         | **TypeScript (strict)** everywhere                                                                                                                                | A circuit model with terminals, units, and complex numbers is much safer with types. Shared types between web, API, and engine | JavaScript: faster to start, but errors in the engine would appear at runtime in the middle of a solve |
| Monorepo         | **pnpm workspaces** (npm workspaces as fallback)                                                                                                                  | Shared packages, one install, strict dependency isolation                                                                      | Polyrepo: harder to keep the engine and API in sync                                                    |
| Frontend build   | **React + Vite**                                                                                                                                                  | Required; fast dev server; Worker support via `?worker`                                                                        |                                                                                                        |
| Routing          | **React Router**                                                                                                                                                  | Required                                                                                                                       |                                                                                                        |
| UI               | **Bootstrap 5.3 + react-bootstrap**, plus co-located plain CSS files per component, CSS custom properties for themes (`data-bs-theme`)                            | Matches the requirement (Bootstrap plus separate CSS files). react-bootstrap gives accessible modals, dropdowns, tabs          | Tailwind/MUI: not requested                                                                            |
| Schematic editor | **React Flow** (`@xyflow/react`) behind an adapter, see ADR-001                                                                                                   | See below                                                                                                                      | Custom SVG editor                                                                                      |
| State            | **Zustand + Immer**                                                                                                                                               | Minimal boilerplate, selector-based subscriptions limit re-renders, Immer patches give undo/redo                               | Redux Toolkit: heavier for this use                                                                    |
| Plots            | **Recharts**, with decimation. Re-evaluate at the Phase 5 spike                                                                                                   | Required; fine up to a few thousand points                                                                                     | uPlot (much faster, less ergonomic) if Recharts misses NFR-5                                           |
| Math rendering   | **KaTeX**                                                                                                                                                         | Faster than MathJax, small, synchronous render, adequate coverage for circuit math                                             | MathJax: broader coverage, slower                                                                      |
| Numerics         | **Own dense complex LU with partial pivoting**, see ADR-003                                                                                                       | Small, auditable, no dependency, supports complex numbers, can return pivots and a condition estimate for diagnostics          | mathjs (large, general), ml-matrix (no complex numbers)                                                |
| Backend          | **Node.js + Express**                                                                                                                                             | Required                                                                                                                       |                                                                                                        |
| Validation       | **Zod** (schemas shared with the web app)                                                                                                                         | One schema yields types, runtime validation, and API docs                                                                      |                                                                                                        |
| ORM / DB         | **PostgreSQL + Prisma**                                                                                                                                           | Required. JSONB for documents, relational for everything else                                                                  |                                                                                                        |
| Auth             | Access JWT (15 min, `jose`, HS256) + rotating opaque refresh token in HttpOnly cookie; **Argon2id** from `node:crypto` (Node 24.7+, see `13-phase-7-accounts.md`) | See section 7                                                                                                                  | Server sessions: also fine, but JWT access tokens suit the stateless API and worker split              |
| Tests            | **Vitest** (unit/integration), **Supertest** (API), **Playwright** (e2e), **fast-check** (property tests)                                                         | Vitest shares the Vite config; Playwright for editor interactions                                                              | Jest: acceptable, but a second config                                                                  |
| API docs         | OpenAPI generated from Zod (`zod-to-openapi`)                                                                                                                     | Single source of truth                                                                                                         |                                                                                                        |
| Container        | Docker, `docker compose` for dev and CI                                                                                                                           | Required                                                                                                                       |                                                                                                        |
| CI               | GitHub Actions                                                                                                                                                    | Required (GitHub)                                                                                                              |                                                                                                        |
| PDF              | Diagram PDF: client side (`svg2pdf.js`/`jsPDF`). Reports: server side, library chosen in a Phase 6 spike (pdfkit vs headless Chromium rendering KaTeX HTML)       | Avoid choosing before measuring                                                                                                |                                                                                                        |
| Realtime         | Socket.IO is **not** in v1                                                                                                                                        | See ADR-009                                                                                                                    |                                                                                                        |

## 4. Architecture decision records

| ID      | Decision                                                                                                                                                                                                                                                                                                          | Rationale and consequences                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ADR-001 | ~~**React Flow for the canvas~~ Superseded by ADR-014. **React Flow for the canvas, behind a `CanvasAdapter`.** Components map to nodes, terminals to handles, wires to edges, junctions to a `junction` node type                                                                                                | Gives pan/zoom, selection, virtualisation, and minimap. The graph model has the property we need: two edges do not connect unless they share a node, so crossings are not connections (FR-D4). Cost: custom work for orthogonal routing, grid-snapped waypoints, handle updates on rotate/flip, and wire-to-wire junction creation. **Gate:** a 1-week spike at the start of Phase 3 builds these five behaviours. If any cannot reach NFR-4, fall back to a custom SVG canvas. The adapter boundary makes that fallback a localised change                                                                                                                                        |
| ADR-002 | **Two models: `SchematicDocument` (what the user drew) and `Circuit` (what the engine solves).** `compile()` converts one to the other                                                                                                                                                                            | Geometry, routing, and labels do not belong in the solver. The compiler is a pure function with its own tests. It is the only place where "what is connected" is decided                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ADR-003 | **Dense complex LU with partial pivoting first.** Sparse solver (e.g. CSC with Markowitz ordering) only if benchmarks fail NFR-3                                                                                                                                                                                  | Student-scale circuits are small. A dense solver is easy to verify. It also returns the data for singularity diagnostics. The `LinearSolver` interface keeps a later sparse implementation a drop-in                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ADR-004 | **MNA is the single numerical core.** Named methods (nodal, mesh, supermesh...) produce their own equations for teaching, and their numeric results are cross-checked against MNA                                                                                                                                 | One trusted solver gives consistent results. Method-specific code is about presentation and equation generation, which keeps correctness in one place                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ADR-005 | **Solution traces are data.** Each solver returns `Step[]`, each with a template id, structured values, and LaTeX built from them                                                                                                                                                                                 | Learning mode, PDF reports, and the optional AI explanation all consume the same trace. Tests can assert on trace values                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ADR-006 | **Engine runs in a Web Worker in the browser and directly on the server.** Same package, same version, version string recorded in each saved run                                                                                                                                                                  | Offline and instant feedback on the client, authority on the server                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ADR-007 | **Document JSON stored as JSONB with `schemaVersion`.** Autosave writes `Project.draft` with `draftRevision`. Versions are immutable snapshots                                                                                                                                                                    | Documents are read and written whole. Querying inside them is not needed. Migrations are pure functions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ADR-008 | **Lessons and practice problems live in the repository (`packages/content`), not in the database.** Only user progress is stored                                                                                                                                                                                  | Content is reviewed through pull requests, versioned, testable (every worked example is solved by the engine in CI)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ADR-009 | **No real-time collaboration in v1.** `draftRevision` and the patch-based edit history leave room for it later (CRDT or operational transform over the document)                                                                                                                                                  | It is a large feature with its own risks (see `07`). The master prompt marks it conditional                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ADR-010 | **LLM output is never numeric authority.** See `03-circuit-engine.md` section 7                                                                                                                                                                                                                                   | Meets the requirement in section 11 of the master prompt                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ADR-011 | **The engine owns the domain types; `schemas` depends on the engine, not the reverse.** `Circuit`, `SchematicDocument`, `Diagnostic` and similar types are plain TypeScript in `circuit-engine`. `schemas` builds Zod validators for them and a compile-time annotation fails if a validator drifts from its type | Keeps the engine free of every runtime dependency (no `zod`), which suits an auditable solver and lets it run with nothing installed. Replaces the earlier rule "engine imports `schemas`". Added in Phase 2                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ADR-012 | **Engine tests use Node's built-in test runner (`node:test`) with native TypeScript; other packages use Vitest.**                                                                                                                                                                                                 | The engine has no dependencies to install, so its tests run anywhere Node 22.18+ runs, including this planning sandbox. Coverage comes from `node --test --experimental-test-coverage`. Replaces "Vitest everywhere" for this one package. Engine source uses only erasable TypeScript syntax (no enums, namespaces or parameter properties), enforced by `erasableSyntaxOnly`                                                                                                                                                                                                                                                                                                     |
| ADR-013 | **Conservative version pins.** Vite 7 with `@vitejs/plugin-react` 5, Vitest 4, Prisma 6, Express 5, Zod 4, React 19, React Router 7.                                                                                                                                                                              | Chosen because these combinations are well established. Newer majors (Vite 8, Prisma 7+) change configuration in ways that could not be tested without network access in this sandbox. Upgrading is a separate, tracked task                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ADR-014 | **Custom SVG canvas replaces React Flow. This supersedes ADR-001.**                                                                                                                                                                                                                                               | The engine already owns what a library would have provided: hit testing, selection boxes, wire geometry, junction creation, undo and clipboard (`schematic/` in `circuit-engine`, 75 tests). A library would duplicate that state in its own node and edge model. The one-week spike that ADR-001 required could not be run (no browser and no package access), and the costly parts of a custom editor are now done and tested. Cost: we own pan, zoom and rendering performance. NFR-4 (500 parts at 60 fps) must be measured in a browser, and the drawing layer re-renders as a whole when the document changes, which is the first thing to optimise if the measurement fails |
| ADR-015 | **Undo and redo keep immutable snapshots, not Immer patches.**                                                                                                                                                                                                                                                    | Commands are pure functions that share unchanged parts between documents, so a snapshot costs only the changed branches. This needs no dependency and is simple to test (`schematic/history.ts`). Revisit when real-time collaboration needs patches (ADR-009)                                                                                                                                                                                                                                                                                                                                                                                                                     |

## 5. Repository structure

```
eee-circuit-studio/
├─ apps/
│  ├─ web/                         React + Vite client
│  │  ├─ src/
│  │  │  ├─ pages/                 Route-level screens (Dashboard, Designer, Solver, ...)
│  │  │  ├─ features/              Feature slices; each owns components, hooks, store, services
│  │  │  │  ├─ designer/           canvas adapter, palette, property editor, wiring, history
│  │  │  │  ├─ analysis/           analysis panel, results, trace viewer, equivalent diagrams
│  │  │  │  ├─ simulation/         controls, animation layer, plots, worker client
│  │  │  │  ├─ solver/             problem solver wizard
│  │  │  │  ├─ calculators/        calculator shell + per-calculator forms
│  │  │  │  ├─ learning/           lesson viewer, step-by-step mode, practice
│  │  │  │  ├─ projects/           project list, folders, versions
│  │  │  │  ├─ auth/               login, register, reset
│  │  │  │  └─ dashboard/
│  │  │  ├─ components/            Shared presentational components (Button, Panel, Math, Plot, ...)
│  │  │  ├─ hooks/                 Shared hooks
│  │  │  ├─ services/              API client, worker client, storage (IndexedDB)
│  │  │  ├─ stores/                Cross-feature Zustand stores (auth, theme, project)
│  │  │  ├─ utils/                 Formatting (SI prefixes), keyboard, geometry
│  │  │  ├─ styles/                tokens.css, themes.css, global.css (+ co-located *.css per component)
│  │  │  ├─ assets/                Component symbols (SVG), icons, fonts
│  │  │  └─ workers/               engine.worker.ts
│  │  └─ index.html
│  └─ api/                         Express API
│     ├─ src/
│     │  ├─ config/                env parsing (Zod), constants
│     │  ├─ routes/                One router per resource
│     │  ├─ controllers/           HTTP in/out only
│     │  ├─ services/              Business logic (auth, projects, analysis, learning, ...)
│     │  ├─ repositories/          Prisma access, one per aggregate
│     │  ├─ middleware/            auth, validate, rate-limit, error-handler, request-id
│     │  ├─ validators/            Request schemas (re-exports from packages/schemas)
│     │  ├─ utils/                 logger, tokens, hashing, problem+json helpers
│     │  ├─ app.ts                 builds the Express app (importable by tests)
│     │  └─ server.ts              listens
│     └─ prisma/
│        ├─ schema.prisma
│        └─ migrations/
├─ packages/
│  ├─ schemas/                     Zod schemas and inferred types: SchematicDocument, API DTOs, diagnostics
│  ├─ circuit-engine/              Pure TS solver (section 6)
│  ├─ calculators/                 20 calculators as pure functions with metadata
│  ├─ domain-modules/              machines, power, electronics, digital, signals (pure functions)
│  └─ content/                     Lessons (Markdown), practice problem definitions, worked-example circuits
├─ docker/                         Dockerfiles, compose files, nginx.conf
├─ docs/                           This document set
├─ .github/workflows/              CI
├─ pnpm-workspace.yaml
├─ tsconfig.base.json
└─ package.json
```

### Dependency rules (enforced by ESLint `no-restricted-imports` and checked in CI)

```mermaid
flowchart TD
    web --> schemas
    web --> circuit-engine
    web --> calculators
    web --> domain-modules
    web --> content
    api --> schemas
    api --> circuit-engine
    api --> calculators
    api --> content
    schemas --> circuit-engine
    calculators --> circuit-engine
    domain-modules --> calculators
    content --> circuit-engine
    content --> calculators
```

`circuit-engine` imports nothing from the workspace and no third-party packages (ADR-011). `schemas` imports the engine's types. Nothing imports from `apps/*`. `web` never imports `api`.

## 6. Frontend architecture

### Layers

| Layer         | Responsibility                                      | Rule                                                                       |
| ------------- | --------------------------------------------------- | -------------------------------------------------------------------------- |
| `pages/`      | Route components. Compose features.                 | No business logic                                                          |
| `features/*`  | A vertical slice. Owns its store, hooks, components | A feature does not import another feature's internals, only its `index.ts` |
| `components/` | Reusable presentational pieces                      | No store or API access                                                     |
| `services/`   | API client, worker client, IndexedDB                | The only code that does I/O                                                |
| `stores/`     | Zustand stores for cross-feature state              | Selectors required; no component subscribes to a whole store               |

### Designer internals (keeps editor logic separate from presentation)

```
features/designer/
├─ model/            Pure TS, no React: document operations
│  ├─ commands.ts      addComponent, moveNodes, connect, rotate, flip, setProp, delete, paste
│  ├─ geometry.ts      terminal positions after rotate/flip, grid snapping, hit tests
│  ├─ routing.ts       orthogonal route between two terminals around obstacles
│  ├─ junctions.ts     wire-to-wire junction creation and merging
│  ├─ validation.ts    calls engine compile() for live diagnostics
│  └─ history.ts       Immer patches, undo/redo stacks
├─ store/            Zustand store: document, selection, viewport, tool mode
├─ adapter/          CanvasAdapter: document <-> React Flow nodes/edges
├─ components/       Canvas, Palette, PropertyEditor, Toolbar, StatusBar
└─ symbols/          SVG symbol definitions with terminal anchors (ANSI and IEC)
```

`model/` is unit-tested without a browser. Every user action is a command that produces a new document and an Immer patch. Undo applies the inverse patch.

### Rendering performance

- Component nodes are `React.memo` and subscribe to their own slice by id.
- Dragging updates positions in a transient store slice. The document is committed once on drop (one undo step).
- Analysis overlays (voltage/current labels, animated flow) render in a separate SVG layer so analysis updates do not re-render component nodes.
- Animation uses `requestAnimationFrame` and CSS `stroke-dashoffset`, with speed derived from current magnitude (log-scaled so it stays readable).

### Web Worker protocol

`engine.worker.ts` accepts `{ id, kind, circuit, options }` messages and replies with `{ id, ok, result | diagnostics }`. Transient runs stream `{ id, samples[] }` chunks and accept `pause`, `resume`, `stop`. A new request with the same `kind` cancels the previous one.

## 7. Backend architecture

```
Request → request-id → helmet/cors → rate-limit → body parser (size-limited)
        → auth (verify access token) → validate (Zod) → controller
        → service → repository → Prisma → PostgreSQL
        → response           errors → central error handler → problem+json
```

| Layer        | Responsibility                                                                | Not allowed            |
| ------------ | ----------------------------------------------------------------------------- | ---------------------- |
| Routes       | URL, method, middleware chain                                                 | Logic                  |
| Controllers  | Read validated input, call a service, shape the response                      | Prisma, business rules |
| Services     | Business rules, authorisation checks (ownership), orchestration, engine calls | HTTP objects           |
| Repositories | All Prisma queries                                                            | Business rules         |
| Middleware   | Cross-cutting concerns                                                        |                        |
| Validators   | Zod request schemas                                                           |                        |
| Config       | Env parsing. The process refuses to start with a missing or invalid variable  |                        |

**Error handling.** Services throw typed `AppError(code, status, detail, meta)`. The central handler converts these, Zod errors, and Prisma errors to `application/problem+json`. Unknown errors become a generic 500 with a request id, and the details go to the log only.

**Ownership.** Every project, folder, run, and note query includes `ownerId = currentUser.id` in the repository call. There is no "fetch by id, then check" pattern.

**Engine in the API.** Analysis requests run inside a `worker_threads` pool, with limits from config: maximum nodes (default 500), maximum transient steps (default 200,000), wall-clock timeout (default 10 s), maximum request body size (default 2 MB). A timeout terminates the worker.

## 8. Security design

| Threat              | Control                                                                                                                                                                                                                                                                    |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Password theft      | Argon2id with parameters from current OWASP guidance; minimum length 10; breached-password check (k-anonymity API) in a later hardening step                                                                                                                               |
| Token theft         | Access token 15 min, kept in memory only. Refresh token opaque, 7-day sliding expiry, stored hashed (SHA-256), in an `HttpOnly; Secure; SameSite=Strict` cookie scoped to `/api/v1/auth`. Rotated on each refresh. Reuse of a revoked token revokes the whole token family |
| CSRF                | Refresh and logout endpoints require a custom header and `SameSite=Strict`. Other endpoints use the bearer header, which browsers do not attach automatically                                                                                                              |
| Brute force         | Per-IP and per-account rate limits on login and reset (section 5 of `05-api-spec.md`); generic error text; audit log entries                                                                                                                                               |
| Account enumeration | Registration and reset responses are the same whether or not the e-mail exists                                                                                                                                                                                             |
| Injection           | Prisma parameterised queries; Zod validation; no dynamic SQL                                                                                                                                                                                                               |
| XSS                 | React escaping; no `dangerouslySetInnerHTML` except through a sanitising Markdown renderer for lessons (content is repository-controlled); CSP via Helmet; user-supplied labels rendered as text only. SVG export escapes text                                             |
| Resource exhaustion | Body size limits, engine limits, worker timeouts, per-user limits on project count and version count                                                                                                                                                                       |
| Malicious import    | Imported JSON passes the Zod schema and size checks, then the compiler's sanity limits, before any use                                                                                                                                                                     |
| Secrets             | Environment variables only; `.env` git-ignored; `.env.example` committed with placeholders                                                                                                                                                                                 |
| Supply chain        | Lockfile, `pnpm audit` and Dependabot in CI, minimal dependencies in the engine                                                                                                                                                                                            |
| LLM misuse          | Server-side only, trace-only input, output number check, rate limited, feature flag                                                                                                                                                                                        |

## 9. Deployment architecture

```mermaid
flowchart LR
    CDN[Static hosting / nginx<br/>web build] --> LB
    LB[Reverse proxy / TLS] --> API1[api container x N]
    API1 --> PG[(PostgreSQL)]
    API1 --> MAILP[Mail provider]
```

- `docker/web.Dockerfile`: multi-stage build, nginx serving the static bundle, SPA fallback, security headers.
- `docker/api.Dockerfile`: multi-stage, non-root user, `prisma migrate deploy` as a separate release step, not at container start.
- `docker-compose.yml`: `web`, `api`, `db` (Postgres), `mailpit` (dev mail catcher).
- Config via environment variables. Health: `GET /health` (process up) and `GET /ready` (database reachable).
- CI: install → lint → typecheck → unit tests (engine first) → API tests against a Postgres service container → build → e2e → image build. Deploy on tag.

## 10. Application module breakdown

| #   | Module                     | Frontend                     | Backend                        | Engine / library          | Release    |
| --- | -------------------------- | ---------------------------- | ------------------------------ | ------------------------- | ---------- |
| 1   | Shell and design system    | layout, theming, nav, search |                                |                           | 0.1        |
| 2   | Circuit Designer           | `features/designer`          |                                | `compile`, validation     | 0.1        |
| 3   | Component library          | palette, symbols             |                                | element models            | 0.1        |
| 4   | Analysis workspace         | `features/analysis`          | `/analysis/*`                  | MNA, methods, theorems    | 0.1 to 0.2 |
| 5   | Simulation Lab             | `features/simulation`        | `/simulations`                 | transient, AC sweep       | 0.2        |
| 6   | Calculators                | `features/calculators`       | `/calculators/usage`           | `packages/calculators`    | 0.1 to 0.4 |
| 7   | Learning Center            | `features/learning`          | `/learning/*`                  | `packages/content`        | 0.4        |
| 8   | Practice                   | `features/learning/practice` | `/practice/*`                  | marking via engine        | 0.4        |
| 9   | Problem Solver             | `features/solver`            | `/analysis/solve`              | recommender               | 0.4        |
| 10  | Accounts                   | `features/auth`              | `/auth/*`, `/users/*`          |                           | 0.3        |
| 11  | Projects                   | `features/projects`          | `/projects/*`, `/folders/*`    |                           | 0.3        |
| 12  | Dashboard                  | `features/dashboard`         | `/dashboard/summary`           |                           | 0.3        |
| 13  | Engineering modules A to E | `features/modules/*`         |                                | `packages/domain-modules` | 0.5 to 1.0 |
| 14  | Reports and export         | export menu                  | `/reports/pdf`                 |                           | 0.2 / 1.0  |
| 15  | AI explanations            | "Explain" button             | `/explanations`                | number check              | 0.6        |
| 16  | Platform                   |                              | health, logging, limits, audit |                           | 0.1        |

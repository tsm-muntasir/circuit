# API Specification

Base path: `/api/v1`. JSON request and response bodies. The OpenAPI document is generated from the Zod schemas in `packages/schemas` and served at `/api/v1/openapi.json` in non-production environments.

## 1. Conventions

| Topic          | Rule                                                                                            |
| -------------- | ----------------------------------------------------------------------------------------------- |
| Auth           | `Authorization: Bearer <access token>` on every endpoint except those marked **public**         |
| IDs            | UUID strings                                                                                    |
| Timestamps     | ISO 8601 UTC                                                                                    |
| Pagination     | `?page=1&pageSize=20` (max 100). Response: `{ data: [...], page, pageSize, total }`             |
| Concurrency    | Autosave uses `If-Match: "<draftRevision>"`. Mismatch returns **409** with the current revision |
| Request id     | Every response carries `X-Request-Id`. The same id appears in logs                              |
| Errors         | `application/problem+json`, shape below                                                         |
| Unknown fields | Rejected (Zod `.strict()`) on write endpoints                                                   |
| Idempotency    | `PUT` and `DELETE` are idempotent. `POST` actions that create data are not, and say so          |

### Error shape

```json
{
  "type": "https://eeecircuitstudio.example/errors/validation",
  "title": "Validation failed",
  "status": 422,
  "code": "VALIDATION_FAILED",
  "detail": "2 fields are invalid",
  "requestId": "6f1c...",
  "errors": [{ "path": "elements[2].params.resistance", "message": "Must be greater than 0" }]
}
```

| Status | Used for                                                                                                                                                |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | Malformed JSON, bad query                                                                                                                               |
| 401    | Missing, expired, or invalid token                                                                                                                      |
| 403    | Authenticated but not permitted for the action (for example a non-admin calling an admin endpoint). Another user's resource is reported as 404, not 403 |
| 404    | Not found **or not owned by the caller** (no ownership leak)                                                                                            |
| 409    | Revision conflict, duplicate resource                                                                                                                   |
| 413    | Body too large                                                                                                                                          |
| 422    | Validation failure                                                                                                                                      |
| 429    | Rate limit, with `Retry-After`                                                                                                                          |
| 500    | Unexpected error. Generic message, details only in logs                                                                                                 |

Analysis outcomes that are **user-caused** (singular circuit, unsupported element) are not HTTP errors. They return **200** with `status: "failed"` and structured `diagnostics`, so the client can show them next to the schematic.

## 2. Rate limits

| Scope                         | Limit                                                                                                                                    |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Global per IP                 | 300 requests / 15 min                                                                                                                    |
| `POST /auth/login`            | 10 / 15 min per IP, and 5 failed attempts per account / 15 min (then a delay, not a lock-out, to avoid denial of service against a user) |
| `POST /auth/register`         | 5 / hour per IP                                                                                                                          |
| `POST /auth/password-reset/*` | 5 / hour per IP and per e-mail                                                                                                           |
| `POST /analysis/*`            | 60 / min per user                                                                                                                        |
| `POST /explanations`          | 20 / hour per user                                                                                                                       |
| `POST /reports/pdf`           | 10 / hour per user                                                                                                                       |

## 3. Endpoints

### 3.1 Auth

> **As built (Phase 7):** register, login, refresh, logout and every `/users/me` endpoint exist. Password reset is not built (it needs e-mail delivery). A taken address on registration is a 409. `DELETE /users/me` ends every session at once. See `13-phase-7-accounts.md`.

| Method | Path                           | Auth   | Description                                                                                                                                                                                                                  |
| ------ | ------------------------------ | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/auth/register`               | public | `{ email, password, displayName }`. Returns 201 with the user and an access token, and sets the refresh cookie. Same response shape whether or not the e-mail was already registered, when e-mail verification is on (later) |
| POST   | `/auth/login`                  | public | `{ email, password }`. Returns `{ accessToken, user }` and sets the refresh cookie                                                                                                                                           |
| POST   | `/auth/refresh`                | cookie | Rotates the refresh token. Requires header `X-Requested-With: eee-studio`. Returns a new access token                                                                                                                        |
| POST   | `/auth/logout`                 | cookie | Revokes the token family and clears the cookie                                                                                                                                                                               |
| POST   | `/auth/password-reset/request` | public | `{ email }`. Always 202                                                                                                                                                                                                      |
| POST   | `/auth/password-reset/confirm` | public | `{ token, newPassword }`. Single-use token, 30-minute expiry. Revokes all refresh tokens of the user                                                                                                                         |

### 3.2 Users

| Method | Path                        | Description                                                     |
| ------ | --------------------------- | --------------------------------------------------------------- |
| GET    | `/users/me`                 | Profile and preferences                                         |
| PATCH  | `/users/me`                 | `{ displayName?, institution?, theme?, symbolStandard? }`       |
| POST   | `/users/me/change-password` | `{ currentPassword, newPassword }`                              |
| DELETE | `/users/me`                 | Requires `{ password }`. Soft-deletes, with purge after 30 days |
| GET    | `/users/me/export`          | All the user's data as a JSON archive                           |

### 3.3 Projects and folders

> **As built (Phase 7):** all of these exist. A save without `If-Match` is a 428. Restoring a version keeps the replaced draft as an automatic version first. Projects also have `componentCount` in summaries.

| Method | Path                                        | Description                                                                                                                                   |
| ------ | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/projects`                                 | Query: `folderId`, `q`, `favorite`, `trashed`, `sort` (`updatedAt` \| `name`), pagination. Returns summaries (no document)                    |
| POST   | `/projects`                                 | `{ name, folderId?, document? }`. Creates a project, optionally from a document                                                               |
| GET    | `/projects/:id`                             | Project with its `draft` and `draftRevision`                                                                                                  |
| PATCH  | `/projects/:id`                             | `{ name?, description?, folderId?, isFavorite? }` (rename, move, favourite)                                                                   |
| DELETE | `/projects/:id`                             | Soft delete. `?permanent=true` purges                                                                                                         |
| POST   | `/projects/:id/restore`                     | Restore from trash                                                                                                                            |
| POST   | `/projects/:id/duplicate`                   | `{ name? }`. Copies the draft. Versions and runs are not copied                                                                               |
| PUT    | `/projects/:id/draft`                       | Autosave. Header `If-Match`. Body `{ document }`. Validated with the document schema and compile limits. Returns `{ draftRevision, savedAt }` |
| GET    | `/projects/:id/versions`                    | List versions (no documents)                                                                                                                  |
| POST   | `/projects/:id/versions`                    | `{ label? }`. Snapshots the current draft as a manual version                                                                                 |
| GET    | `/projects/:id/versions/:versionId`         | One version with its document                                                                                                                 |
| POST   | `/projects/:id/versions/:versionId/restore` | Copies the version into the draft and records a `RESTORE` version                                                                             |
| GET    | `/projects/:id/export`                      | The document as a downloadable JSON file with a `format` header                                                                               |
| POST   | `/projects/import`                          | `{ file }` JSON. Validated, migrated to the current schema version, and created as a new project                                              |
| GET    | `/folders`                                  | The user's folder tree                                                                                                                        |
| POST   | `/folders`                                  | `{ name, parentId? }`                                                                                                                         |
| PATCH  | `/folders/:id`                              | `{ name?, parentId? }` (cycle check on move)                                                                                                  |
| DELETE | `/folders/:id`                              | Projects inside move to the root. `?cascade=true` trashes them                                                                                |

### 3.4 Analysis (stateless)

> **As built (Phases 4 and 5):** analysis options go under an `options` key next to `document`, for example `{ "document": {...}, "options": { "positive": "n2", "negative": "0" } }`. `validate`, `dc`, `ac`, `ac-sweep`, `transient`, `theorems`, `methods` and `fundamentals` exist. The option names of `ac-sweep` and `transient` differ from the table below (`input`, `output`, `spacing`, `initial`); `solve` takes a template, a quantity and values (no document): see `12-phase-6-learning.md`. See also `10-phase-4-analysis.md` and `11-phase-5-ac-transient.md`.

All take `{ document }` (a SchematicDocument, compiled on the server) or `{ circuit }` (a Circuit, used by the Problem Solver and practice marking), plus options. The server **always compiles and checks the structure itself**. It does not trust a client-supplied netlist beyond schema validation and size limits.

| Method | Path                            | Request options                                                                                                                                                                                                 | Result                                                                                                        |
| ------ | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| POST   | `/analysis/validate`            | none                                                                                                                                                                                                            | `{ diagnostics }`                                                                                             |
| POST   | `/analysis/dc`                  | `referenceNode?`, `allowFloatingIslands?`                                                                                                                                                                       | Node voltages, branch currents, power per element, totals, verification, trace                                |
| POST   | `/analysis/ac`                  | `frequencyHz`                                                                                                                                                                                                   | Complex node voltages and currents (magnitude, phase), impedances, P, Q, S, power factor, verification, trace |
| POST   | `/analysis/ac-sweep`            | `startHz`, `stopHz`, `points`, `scale`, `output`                                                                                                                                                                | Magnitude and phase series                                                                                    |
| POST   | `/analysis/transient`           | `stopTime`, `timeStep`, `initialConditions` (`dc` \| `zero` \| explicit), `outputs[]`, `decimate?`                                                                                                              | Time series and energy-balance check. Limits apply (section 4)                                                |
| POST   | `/analysis/methods/:method`     | `method` ∈ `nodal`, `mesh`, `loop`, `branch`, `supernode`, `supermesh`, `equivalent-resistance` (plus `unknown?`, `port?`)                                                                                      | Equations, solution, cross-check, trace                                                                       |
| POST   | `/analysis/theorems/:theorem`   | `theorem` ∈ `thevenin`, `norton`, `superposition`, `max-power`, `source-transformation`, `millman`, `reciprocity`, `compensation`, `substitution`. Body: `port` or `loadElementId`, and theorem-specific fields | `TheoremResult` (see `03-circuit-engine.md` section 10)                                                       |
| POST   | `/analysis/fundamentals/:topic` | `topic` ∈ `ohm`, `kcl`, `kvl`, `series`, `parallel`, `series-parallel`, `voltage-divider`, `current-divider`, `power`, `energy`                                                                                 | Result and trace                                                                                              |
| POST   | `/analysis/solve`               | Problem Solver: `{ circuit \| template+values, unknown, method? }`                                                                                                                                              | Validation, knowns and unknowns, solvability, recommended method with reason, result, trace                   |

#### Example: Thevenin

Request:

```json
POST /api/v1/analysis/theorems/thevenin
{
  "document": { "...": "SchematicDocument" },
  "port": { "positive": { "kind": "terminal", "componentId": "c-rl", "terminal": "A" },
            "negative": { "kind": "terminal", "componentId": "c-rl", "terminal": "B" } },
  "removeLoadElement": "RL",
  "reconnectLoad": true
}
```

Response (abridged):

```json
{
  "status": "ok",
  "engineVersion": "0.1.0",
  "result": {
    "theorem": "thevenin",
    "applicability": { "applicable": true, "reasons": [] },
    "answer": {
      "Vth": { "value": 8, "unit": "V" },
      "Rth": { "value": 4, "unit": "Ω" },
      "IL": { "value": 0.8, "unit": "A" },
      "VL": { "value": 8, "unit": "V" }
    },
    "steps": [
      {
        "id": "s1",
        "kind": "identify",
        "titleKey": "thevenin.identifyPort",
        "params": {},
        "highlight": { "nodeIds": ["n3", "n4"] }
      }
    ],
    "equivalent": { "ground": "0", "nodes": ["0", "a"], "elements": [] },
    "verification": {
      "verified": true,
      "checks": [
        {
          "id": "equivalence.load",
          "label": "Equivalent and original agree for RL",
          "passed": true,
          "error": 2.2e-16,
          "tolerance": 1e-9
        },
        {
          "id": "identity.Vth=In*Rth",
          "label": "Vth = In · Rth",
          "passed": true,
          "error": 0,
          "tolerance": 1e-9
        }
      ]
    }
  }
}
```

The numbers above are illustrative and not from a real circuit.

#### Example: failed analysis (HTTP 200)

```json
{
  "status": "failed",
  "diagnostics": [
    {
      "code": "E_VSOURCE_LOOP",
      "severity": "error",
      "message": "V1 and V2 form a loop of voltage sources with no resistance.",
      "elementIds": ["V1", "V2"],
      "suggestion": "Add a series resistance to one of the sources."
    }
  ]
}
```

### 3.5 Simulation history

| Method | Path                        | Description                                                                                                                |
| ------ | --------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/projects/:id/simulations` | Saved runs (summary)                                                                                                       |
| POST   | `/projects/:id/simulations` | `{ kind, config, versionId? }`. Runs the analysis on the server and stores config, result, diagnostics, and engine version |
| GET    | `/simulations/:id`          | One run with its result                                                                                                    |
| DELETE | `/simulations/:id`          | Delete a run                                                                                                               |

### 3.6 Calculators and tools

Calculator math runs in the browser. The API only stores usage.

| Method           | Path                                   | Description                                                  |
| ---------------- | -------------------------------------- | ------------------------------------------------------------ |
| POST             | `/tools/:toolId/use`                   | Upserts a `RecentTool` entry                                 |
| GET              | `/tools/recent`                        | Recently used tools                                          |
| GET, PUT, DELETE | `/favorites/tools/:toolId`             | Favourite tools. `GET /favorites/tools` lists them           |
| GET, PUT, DELETE | `/favorites/components/:componentType` | Favourite components. `GET /favorites/components` lists them |

### 3.7 Learning and practice

> **As built (Phase 7):** `GET /learning/progress`, `PUT /learning/progress/:slug`, `POST /practice/attempts` (body `{ template, unknown, seed, answer }`, marked on the server) and `GET /practice/scores`. Practice sessions are not built.

| Method | Path                                  | Description                                                                                                                                                                                                                     |
| ------ | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/learning/progress`                  | All lesson progress for the user                                                                                                                                                                                                |
| PUT    | `/learning/progress/:lessonSlug`      | `{ status, lastStepIndex }`                                                                                                                                                                                                     |
| GET    | `/practice/problems/:problemId?seed=` | The problem instantiated for a seed (the answer is **not** included)                                                                                                                                                            |
| POST   | `/practice/sessions`                  | `{ topic }` starts a test session                                                                                                                                                                                               |
| POST   | `/practice/attempts`                  | `{ problemId, variantSeed, answer, sessionId? }`. Marked on the server by running the engine, with tolerance and unit handling. Returns `{ isCorrect, score, expected?, trace? }`. `expected` is revealed only after submission |
| POST   | `/practice/sessions/:id/finish`       | Computes the score                                                                                                                                                                                                              |
| GET    | `/practice/attempts`                  | History and per-topic scores                                                                                                                                                                                                    |

Lesson content itself is served as static files from the web bundle (`packages/content`), not through the API.

### 3.8 Notes

| Method | Path         | Description                                |
| ------ | ------------ | ------------------------------------------ |
| GET    | `/notes`     | Query: `projectId?`, `lessonSlug?`         |
| POST   | `/notes`     | `{ title, body, projectId?, lessonSlug? }` |
| PATCH  | `/notes/:id` | Update                                     |
| DELETE | `/notes/:id` | Delete                                     |

### 3.9 Dashboard

| Method | Path                 | Description                                                                                                                                                                                                   |
| ------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/dashboard/summary` | `{ circuitCount, recentProjects[5], savedSimulations[5], recentTools[5], favoriteTools, learning: { completedLessons, inProgress, totalLessons }, practice: { recentScores[], averageByTopic } }` in one call |

### 3.10 Reports and AI explanations

| Method | Path            | Description                                                                                                                                                                                                                                                     |
| ------ | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/reports/pdf`  | `{ simulationId \| result, options }`. Returns `application/pdf`. Rendering library chosen in a Phase 6 spike                                                                                                                                                   |
| POST   | `/explanations` | Feature-flagged. `{ trace }`, where the trace has already been produced by the solver. Returns `{ text, aiGenerated: true, numberCheck: "passed" }`. If the number check fails, returns `{ text: <templated text>, aiGenerated: false, numberCheck: "failed" }` |

### 3.11 Platform

| Method | Path       | Auth   | Description            |
| ------ | ---------- | ------ | ---------------------- |
| GET    | `/health`  | public | Process is up          |
| GET    | `/ready`   | public | Database reachable     |
| GET    | `/version` | public | App and engine version |

## 3.9 Virtual Lab sessions (as built, Phase 2 of the Virtual Lab)

Saved benches of the Virtual Lab (`docs/virtual-lab/05-software-architecture.md` section 4). All routes need a signed-in user and answer another user's session as a missing one (404). They are absent when `VIRTUAL_LAB=false`.

| Method | Path                         | Purpose                                                                                                                                                                                                                                |
| ------ | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/lab/sessions`              | List own sessions, newest save first, without their documents. Query: `status`, `experimentSlug`, `page`, `pageSize`.                                                                                                                  |
| POST   | `/lab/sessions`              | Create from `{ name?, experimentSlug?, mode?, document? }`. An empty bench when no document is given. 201 with the session and an `ETag`.                                                                                              |
| GET    | `/lab/sessions/:id`          | Open: the summary and the whole `document`.                                                                                                                                                                                            |
| PUT    | `/lab/sessions/:id/document` | Autosave `{ document }`. `If-Match: "<revision>"` is required (428 without, 400 when it is not a number). 409 `REVISION_CONFLICT` with `currentRevision` when the session was saved since. 422 when the document is not a valid bench. |
| PATCH  | `/lab/sessions/:id`          | Rename or change the mode.                                                                                                                                                                                                             |
| DELETE | `/lab/sessions/:id`          | Delete for good. 204.                                                                                                                                                                                                                  |

Limits: `MAX_LAB_SESSIONS_PER_USER` (200, 409 `LAB_SESSION_LIMIT`), a document of at most 1,000,000 characters, 300 parts, 12 instruments, 4 breadboards, 600 wires. A user's sessions are part of `GET /users/me/export` as `labSessions`.

## 4. Server-side analysis limits

| Limit                        | Default | On exceeding                                          |
| ---------------------------- | ------- | ----------------------------------------------------- |
| Request body                 | 2 MB    | 413                                                   |
| Nodes                        | 500     | 200, `E_LIMIT_EXCEEDED`                               |
| Transient steps              | 200,000 | 200, `E_LIMIT_EXCEEDED` (suggests a larger time step) |
| Wall-clock per request       | 10 s    | Worker terminated, 200, `E_TIMEOUT`                   |
| Concurrent analyses per user | 2       | 429                                                   |

Limits are configuration values, not constants.

## 5. Diagnostic codes (shared with the engine)

`E_INVALID_DOCUMENT`, `E_INVALID_VALUE`, `E_DUPLICATE_REF`, `E_UNKNOWN_CONTROLLER`, `E_SHORTED_SOURCE`, `E_NO_GROUND`, `E_UNSUPPORTED_ELEMENT`, `E_FLOATING_NETWORK`, `E_NO_DC_PATH`, `E_VSOURCE_LOOP`, `E_ISOURCE_CUTSET`, `E_ZERO_DETERMINANT`, `E_NO_CONVERGENCE`, `E_METHOD_MISMATCH`, `E_THEOREM_NOT_APPLICABLE`, `E_LIMIT_EXCEEDED`, `E_TIMEOUT`, `E_MIXED_FREQUENCY`, `W_UNCONNECTED_TERMINAL`, `W_DANGLING_NET`, `W_NEAR_MISS`, `W_SHORTED_ELEMENT`, `W_ILL_CONDITIONED`, `I_CROSSING_NOT_CONNECTED`. Definitions are in `03-circuit-engine.md` sections 5 and 6.

Each diagnostic: `{ code, severity, message, elementIds?, nodeIds?, componentIds?, suggestion? }`.

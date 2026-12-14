# Phase 2: Foundation. Decisions and Verification

> Snapshot at the end of Phase 2 (44 engine tests). The items listed below as "not run" were run afterwards by GitHub Actions and passed. See `09-phase-3-designer.md`.

## Objectives

A working skeleton that later phases build on: monorepo, tooling, a React shell, a layered Express API with health endpoints, PostgreSQL through Prisma, CI, and the first pieces of the engine.

## What was built

| Area                      | Contents                                                                                                                                                                                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Monorepo                  | pnpm workspaces, shared `tsconfig.base.json` (strict, `noUncheckedIndexedAccess`), ESLint flat config with the dependency rules, Prettier, EditorConfig                                                                                                                                          |
| `packages/circuit-engine` | Units (`parseValue`, `formatValue`), complex arithmetic, diagnostic codes and `createDiagnostic`, tolerance helpers (`approxEqual`), `ENGINE_VERSION`. 44 tests                                                                                                                                  |
| `packages/schemas`        | Zod schemas: problem+json, pagination, health/ready/version, diagnostics (type-checked against the engine's `Diagnostic`)                                                                                                                                                                        |
| `apps/api`                | `createApp()` with request ids, pino logging, Helmet, CORS allow-list, rate limit, body-size limit, Zod `validate` middleware, central problem+json error handler. Routes `GET /api/v1/health`, `/ready`, `/version`. Repository port for the database. Prisma schema from `docs/04-database.md` |
| `apps/web`                | Vite + React 19 + React Router 7 + Bootstrap 5.3. App shell (top bar, collapsible sidebar, mobile drawer), light/dark/system theme with no flash on load, placeholder pages for every sidebar section, dashboard **System status** card that calls the API                                       |
| Infrastructure            | `docker-compose.yml` (PostgreSQL 17, Mailpit, optional `api` and `web`), Dockerfiles, nginx config, GitHub Actions CI                                                                                                                                                                            |

## Changes from the Phase 1 design

| Change                                                                         | Reason                                                                                                                        |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Engine owns the domain types and `schemas` depends on the engine (ADR-011)     | Keeps the engine free of runtime dependencies                                                                                 |
| Engine tests use `node:test` (ADR-012)                                         | Runs with nothing installed                                                                                                   |
| `parseValue` returns `{ ok, value } \| { ok, error }` instead of a bare number | User typing is expected input, so it is validated, not thrown                                                                 |
| `parseValue` takes an optional expected unit                                   | `10F` must mean ten farads, not ten femto. The unit is removed before the prefix is read                                      |
| Version pins (ADR-013)                                                         | See `02-architecture.md`                                                                                                      |
| Prisma 6 classic setup (`url` in the schema's datasource)                      | Matches the schema as designed. Moving to Prisma 7+ means a `prisma.config.ts` and a driver adapter, and is a tracked upgrade |

## Verification

### Run in the planning sandbox (no network, so no `pnpm install`)

| Check                        | Result                                                                                                                        |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `node --test` on the engine  | 44 of 44 pass                                                                                                                 |
| Engine coverage              | 98% lines, 96% branches                                                                                                       |
| `tsc --strict` on the engine | No errors                                                                                                                     |
| Sensitivity of the tests     | Two deliberate bugs (swapped Smith's-algorithm ratio, product instead of exact decimal parse) were each caught, then reverted |
| Prettier on every file       | All files parse and are formatted                                                                                             |
| Cross-package imports        | With temporary workspace links, `tsc` found no missing local exports or broken relative imports in `api`, `web` and `schemas` |

### Not run. Needs `pnpm install`, which the sandbox cannot do

- Vitest suites for `schemas` (8 tests), `api` (20 tests, using Supertest) and `web` (14 tests)
- Full `tsc` type checks of `api`, `web` and `schemas` (third-party types are unavailable here)
- ESLint
- `prisma validate`, `prisma generate`, and the first migration
- `vite build`, `tsup` build, Docker image builds, `docker compose up`
- Running the app in a browser

CI runs all of these on the first push. **Expect a few small fixes on the first real run.** The most likely places are listed below.

### Where I would look first if something fails

1. `pnpm-lock.yaml` does not exist yet. Run `pnpm install` once and commit it. CI and Dockerfiles use `--frozen-lockfile`.
2. Third-party type details: `pino-http` `customProps`, `express-rate-limit` options, Zod 4 type inference in `diagnosticSchema`.
3. `pnpm` blocking a build script. `onlyBuiltDependencies` in `pnpm-workspace.yaml` lists Prisma and esbuild.
4. The `api` `postinstall` (`prisma generate`) running before `.env.example` exists in a Docker layer. The Dockerfiles copy it first.
5. `eslint-plugin-react-hooks` 5.x with ESLint 9. The rules are listed by name so a major bump changes only the version.

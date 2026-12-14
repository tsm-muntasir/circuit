# EEE Circuit Studio

Web platform for designing, analysing, simulating and learning electrical circuits.
Design documents are in [`docs/`](docs/00-README.md). Current status: **Phase 8 (hardening) done**: DC and AC solvers, theorems and methods, frequency sweeps, transient analysis, twenty calculators, a Problem Solver, practice, lessons, accounts and projects with conflict-safe autosave. Phase 8 made large solves fast enough for 1000 nodes, moved server analyses into worker threads with a time limit, and added keyboard placing and wiring, an error-tracking hook and a Content-Security-Policy. CI runs lint, type checks, tests with coverage gates, a solver benchmark, a dependency audit, and Playwright with axe against the Docker stack. Next is Phase 9 (deployment).

## Prerequisites

- Node.js 24.7 or newer (password hashing uses the Argon2id built into `node:crypto`)
- pnpm 10 (`corepack enable` picks up the version pinned in `package.json`)
- Docker, for PostgreSQL and the mail catcher

## First run

```bash
cp .env.example .env          # local settings; never commit .env
pnpm install                  # also generates the Prisma client
pnpm db:up                    # starts PostgreSQL and Mailpit in Docker
pnpm db:migrate               # applies the migrations in apps/api/prisma/migrations
pnpm dev                      # web on http://localhost:5173, API on http://localhost:4000
```

Open http://localhost:5173. The dashboard's **System status** card shows whether the API,
database and engine are connected.

## Commands

| Command                                   | What it does                                                                      |
| ----------------------------------------- | --------------------------------------------------------------------------------- |
| `pnpm dev`                                | Web (Vite) and API (tsx watch) together                                           |
| `pnpm test`                               | All tests. Engine tests need no install: `pnpm --filter @eee/circuit-engine test` |
| `pnpm typecheck`                          | `tsc` in every package                                                            |
| `pnpm lint`                               | ESLint, including the dependency rules                                            |
| `pnpm format` / `pnpm format:check`       | Prettier                                                                          |
| `pnpm build`                              | Production builds                                                                 |
| `pnpm db:validate`                        | `prisma validate`                                                                 |
| `pnpm -r test:coverage`                   | Tests with the coverage gates (90% engine, 70% elsewhere)                         |
| `pnpm --filter @eee/circuit-engine bench` | Solver timings against the NFR-3 budgets                                          |
| `docker compose --profile app up --build` | Run migrations, the API and web as containers (set `JWT_SECRET` first)            |
| `scripts/smoke.sh`                        | Smoke test of the running stack on http://localhost:8080                          |
| `pnpm --filter @eee/e2e e2e`              | Playwright and axe browser tests against the running stack                        |

## Layout

```
apps/web                 React + Vite client (shell, routing, theming)
apps/api                 Express API (routes, controllers, services, repositories, middleware)
packages/circuit-engine  Pure TypeScript engine. No dependencies. Tests run with node:test
packages/calculators     Twenty calculators, each checking its own answer
packages/content         Lessons in Markdown, and the checks that tie them to the solver
packages/schemas         Zod schemas shared by web and API
e2e                      Playwright and axe browser tests
scripts/                 Smoke test for the Docker stack
docs/                    Design documents
docker/, .github/        Dockerfiles, nginx config, CI
```

See [`docs/08-phase-2-foundation.md`](docs/08-phase-2-foundation.md), [`docs/09-phase-3-designer.md`](docs/09-phase-3-designer.md), [`docs/10-phase-4-analysis.md`](docs/10-phase-4-analysis.md) [`docs/11-phase-5-ac-transient.md`](docs/11-phase-5-ac-transient.md) and [`docs/12-phase-6-learning.md`](docs/12-phase-6-learning.md) [`docs/13-phase-7-accounts.md`](docs/13-phase-7-accounts.md) and [`docs/14-phase-8-hardening.md`](docs/14-phase-8-hardening.md) for decisions, what has been verified and what has not.

Open the designer at http://localhost:5173/designer.

# EEE Circuit Studio

Web platform for designing, analysing, simulating and learning electrical circuits.
Design documents are in [`docs/`](docs/00-README.md). Current status: **Phase 5 (AC and transient) done**: DC solver, nine network theorems, five analysis methods, fundamentals, AC phasor analysis, frequency sweeps with Bode plots, transient analysis, the analysis API and the web analysis panel. Next is Phase 6 (calculators, learning center, problem solver). CI runs lint, type checks, tests and builds. The designer has not been tried in a browser yet.

## Prerequisites

- Node.js 22.18 or newer (24 works)
- pnpm 10 (`corepack enable` picks up the version pinned in `package.json`)
- Docker, for PostgreSQL and the mail catcher

## First run

```bash
cp .env.example .env          # local settings; never commit .env
pnpm install                  # also generates the Prisma client
git add pnpm-lock.yaml        # commit the lockfile. CI and Docker use --frozen-lockfile
pnpm db:up                    # starts PostgreSQL and Mailpit in Docker
pnpm db:migrate               # creates the first migration from prisma/schema.prisma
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
| `docker compose --profile app up --build` | Run the API and web as containers (needs the lockfile committed)                  |

## Layout

```
apps/web                 React + Vite client (shell, routing, theming)
apps/api                 Express API (routes, controllers, services, repositories, middleware)
packages/circuit-engine  Pure TypeScript engine. No dependencies. Tests run with node:test
packages/schemas         Zod schemas shared by web and API
docs/                    Design documents
docker/, .github/        Dockerfiles, nginx config, CI
```

See [`docs/08-phase-2-foundation.md`](docs/08-phase-2-foundation.md), [`docs/09-phase-3-designer.md`](docs/09-phase-3-designer.md), [`docs/10-phase-4-analysis.md`](docs/10-phase-4-analysis.md) and [`docs/11-phase-5-ac-transient.md`](docs/11-phase-5-ac-transient.md) for decisions, what has been verified and what has not.

Open the designer at http://localhost:5173/designer.

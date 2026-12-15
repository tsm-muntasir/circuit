# EEE Circuit Studio: Phase 1 Planning Documents

Status: **Awaiting approval. No application code has been written.** Phase 2 will not start until you approve.

## Contents

| File                                                         | Deliverable(s) from the master prompt                                                                                                                  |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`01-PRD.md`](01-PRD.md)                                     | 1 PRD, 2 functional requirements, 3 non-functional requirements, release scope                                                                         |
| [`02-architecture.md`](02-architecture.md)                   | 4 system architecture, 5 technology justification, 9 module breakdown, repository structure, security design, deployment                               |
| [`03-circuit-engine.md`](03-circuit-engine.md)               | 6 engine architecture, 7 circuit data structure and connectivity design, element catalog, MNA stamps, theorem solver design, verification, AI boundary |
| [`04-database.md`](04-database.md)                           | 8 database schema (Prisma) and ER diagram                                                                                                              |
| [`05-api-spec.md`](05-api-spec.md)                           | 11 API endpoint specification                                                                                                                          |
| [`06-ui-ux-spec.md`](06-ui-ux-spec.md)                       | 10 UI/UX design specification                                                                                                                          |
| [`07-roadmap-risks-testing.md`](07-roadmap-risks-testing.md) | 12 roadmap and milestones, 13 risk analysis, 14 testing and validation strategy                                                                        |

## Summary of the main design choices

1. **TypeScript monorepo** (pnpm workspaces): `apps/web`, `apps/api`, and shared packages `schemas`, `circuit-engine`, `calculators`, `domain-modules`, `content`.
2. **The engine is a pure library.** The browser runs it in a Web Worker and the server runs the same code for authoritative results. Saved runs record the engine version.
3. **Two models.** The editor produces a `SchematicDocument`. A pure `compile()` function (union-find over terminals, wires, junctions, net labels) produces the `Circuit` netlist. Wires connect only through named endpoints and explicit junctions, so crossing wires never connect by accident.
4. **MNA is the single numerical core** (real for DC, complex for AC, companion models for transient). Named methods (nodal, mesh, supermesh, ...) generate their own equations for teaching and are cross-checked against MNA.
5. **Every result verifies itself** (KCL, KVL recomputed from constitutive relations, power balance, linear-system residual, theorem identities). A result that fails is shown as unverified, with the failing check named.
6. **Singular circuits get structural diagnostics** (voltage-source loop, current-source cut-set, floating network, no DC path), not only "matrix is singular".
7. **Solution traces are data.** Learning mode, reports, and the optional AI explanation all read the same trace. An LLM never produces or alters a number, and its text is rejected if any number it contains is not in the trace.
8. **Defer rather than approximate.** Diodes, BJTs, MOSFETs and relays can be placed in the editor but the engine reports "not yet supported" until the Newton-Raphson solver is built (v0.5).

## Decisions needed from you

I have chosen a default for each item so work can proceed, but each is your call.

| #   | Question                                                                                                                             | My recommendation                                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Q1  | **TypeScript or JavaScript?** The prompt allows either                                                                               | TypeScript (strict). The circuit and engine models benefit most from types                                                |
| Q2  | **React Flow or a custom SVG editor?**                                                                                               | React Flow behind an adapter, gated by a one-week spike at the start of Phase 3 with a fallback to custom SVG             |
| Q3  | **Symbol standard default**: ANSI/IEEE (zig-zag resistor) or IEC (box)?                                                              | ANSI/IEEE default, IEC selectable. Which do your students use?                                                            |
| Q4  | **Package manager**: pnpm or npm workspaces?                                                                                         | pnpm                                                                                                                      |
| Q5  | **Real-time collaboration**                                                                                                          | Out of v1. The data model leaves room for it                                                                              |
| Q6  | **Control Systems** appears in the Learning Center list but has no engineering module                                                | Lessons only for now. Do you want a module (Bode, root locus, step response)?                                             |
| Q7  | **Image-based circuit recognition**                                                                                                  | Upload slot and architecture hook only. No recognition in v1                                                              |
| Q8  | **Local-first before accounts**: the editor saves to browser storage and JSON files in Phases 3 to 6, and accounts arrive in Phase 7 | Keep as planned. It lets the designer and engine be tested earlier                                                        |
| Q9  | **AI explanations** (and free-text problem parsing): include at all?                                                                 | Optional, behind a feature flag, after v1.0 core. They never calculate                                                    |
| Q10 | **Hosting target** (for Phase 9)                                                                                                     | Not decided. Anything that runs containers and PostgreSQL works                                                           |
| Q11 | **Lesson content authorship**: who writes and reviews lessons and practice problems?                                                 | Needed early. Content volume is the largest schedule risk (R10)                                                           |
| Q12 | **Multi-frequency AC** in one circuit                                                                                                | Phasor analysis at one frequency, with sweeps. Mixed-frequency sources go to the transient simulator, and the app says so |
| Q13 | **Languages**                                                                                                                        | English in v1, with an i18n layer in place                                                                                |

## Things I could not verify

- `prisma validate` could not run in my sandbox (the npm registry was blocked), so the schema in `04-database.md` is reviewed by hand only.
- The worked values in `07-roadmap-risks-testing.md` section 3.3 (cases 1 to 7, 9, and 11) were recomputed with an independent script, and they match. Cases 8, 10, and 12 are exact by construction or are diagnostic-code checks.
- Library versions are not pinned in these documents. I will check current stable versions at the start of Phase 2.
- The effort estimates are rough ranges that depend on team size and on the React Flow spike.

## Next step

Review the documents and answer the questions above (or reply "approved with defaults"). On approval, Phase 2 sets up the monorepo, the React and Express applications, PostgreSQL with Prisma via Docker Compose, CI, and the first engine tests. I will show the exact folder structure and commands for that phase before writing code.

## Virtual Lab module

The specification for the Virtual Lab (a breadboard, instruments and experiments module) is in [`virtual-lab/`](virtual-lab/00-README.md). It is a Phase 1 proposal awaiting approval. No code has been written for it.

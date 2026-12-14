# Phase 8: Hardening. Decisions and Verification

Phase 8 checks the non-functional requirements of [01-PRD.md](01-PRD.md) section 6 against the running system, fixes what fell short, and puts a CI check behind each one so it stays met. All figures below come from the CI run on commit `5b48d27`.

## Where each requirement stands

| NFR    | Requirement                                                        | Status                                                        | How it is checked                                                                                |
| ------ | ------------------------------------------------------------------ | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| NFR-3  | 200 nodes < 100 ms, 1000 nodes < 2 s                               | Met: 1000-node DC 179 ms, AC 786 ms                           | `pnpm --filter @eee/circuit-engine bench` in CI fails over budget or if a result is unverified   |
| NFR-5  | Plots stay responsive with 100 000 samples                         | Met: at most 2000 drawn points                                | LTTB unit tests; the plot says how many samples it draws                                         |
| NFR-10 | Keyboard operation, including placing and wiring; contrast ≥ 4.5:1 | Met for the checks below; manual screen-reader audit not done | axe (WCAG 2.1 A and AA) on every page in both themes; page tests for keyboard placing and wiring |
| NFR-11 | Chrome, Edge, Firefox, Safari                                      | Partly: Chromium (desktop and a Pixel 7 profile) only         | Playwright. Firefox and WebKit are not in the matrix yet                                         |
| NFR-12 | Coverage ≥ 90% engine, ≥ 70% elsewhere                             | Met (table below)                                             | Coverage thresholds fail the CI step                                                             |
| NFR-13 | Everything runs from `docker compose up`                           | Met                                                           | CI builds the images, starts the stack, runs `scripts/smoke.sh` and the browser tests against it |
| NFR-14 | Structured logs, health and readiness, error tracking hook         | Met                                                           | API and web tests for the reporter and the endpoint                                              |
| NFR-16 | One i18n layer for all strings                                     | **Not met**                                                   | Deferred (see below)                                                                             |
| NFR-17 | Saved runs store the engine version                                | **Not met**                                                   | Deferred with saved runs (see below)                                                             |

Coverage (lines / branches / functions):

| Package        | Lines | Branches | Functions | Gate         |
| -------------- | ----- | -------- | --------- | ------------ |
| circuit-engine | 96.4% | 90.3%    | 94.2%     | 90 / 85 / 90 |
| calculators    | 99.4% | 90.1%    | 97.2%     | 70           |
| content        | 96.4% | 89.0%    | 97.8%     | 70           |
| schemas        | 100%  | 87.5%    | 100%      | 70           |
| api            | 96.3% | 85.5%    | 94.7%     | 70           |
| web            | 84.2% | 75.3%    | 80.9%     | 70           |

Test counts: engine 472, calculators 107, content 28, schemas 38, API 195, web 241, browser 30.

## Performance (NFR-3)

The solver keeps dense storage. Two changes made it fast enough at 1000 nodes:

- The LU update loop now visits only the non-zero columns of each pivot row. The arithmetic is the same operations in the same order, so results are bit-for-bit unchanged.
- Systems of 64 unknowns or more are first permuted into a greedy minimum-degree order (`linalg/ordering.ts`), so far fewer entries fill in. Partial pivoting still chooses rows inside that order. The ordering's tests compare it with a plain simulation of the definition on random patterns, because a wrong ordering would only cost speed and the solve tests could not catch it.

| Case         | Before  | After  |
| ------------ | ------- | ------ |
| 1000-node DC | 502 ms  | 179 ms |
| 1000-node AC | 3706 ms | 786 ms |

Rejected: a sparse matrix format. It would be faster still, but it means a second LU to verify, and the dense one with these two changes meets the target with room to spare.

## API analysis in worker threads

The engine is synchronous, so one large request used to hold up every other request on the server. Analyses now run in a pool of worker threads (`apps/api/src/analysis/`):

- `ANALYSIS_WORKERS` sets the pool size. The default is cores − 1, from 1 to 4; 0 runs analyses on the request thread with no time limit and logs a warning.
- A job running past `ANALYSIS_TIMEOUT_MS` (10 s) has its worker terminated, because synchronous code cannot be stopped any other way. The answer is a normal 200 response with status `failed` and an `E_TIMEOUT` diagnostic, the same shape as any other circuit that cannot be solved. The worker is replaced on the next job.
- At most `ANALYSIS_QUEUE_MAX` (32) jobs wait for a worker. Beyond that the API answers 503 `ANALYSIS_BUSY`.
- Options are still validated on the request thread, so a bad option is a 422 without any engine work.

The pool tests check that a worker returns exactly what the in-process engine returns, and use a stub worker to check the timeout, a full queue, a crashed worker and an uncaught error. The Docker smoke test exercises the bundled worker (`dist/analysis.worker.js`).

## Plots (NFR-5)

Transient plots are decimated with Largest-Triangle-Three-Buckets to at most 2000 drawn points, with the budget shared between the shown signals. Only computed samples are drawn, never averaged or interpolated ones. A non-finite sample always wins its bucket, so a diverging signal stays visible. Below the plot, a line says how many of the samples are drawn.

## Bundle

Pages load on first visit (`app/pages.tsx`), and KaTeX and the chart library have their own chunks. The first-load script went from 1792 kB to 680 kB (214 kB gzipped). A page that has loaded once renders without suspending, and the test setup preloads every page, so the existing tests needed no change.

The first-load chunk is still the largest. It holds React, Bootstrap's components, the engine (the dashboard and solver use it) and the lesson library. Splitting the lessons out is the next step if load time matters.

## Accessibility (NFR-10)

Running axe on every page in Chromium found contrast failures that the jsdom tests could not see:

- The accent blue `#1f6feb` was 4.1:1 on the active sidebar item. It is now `#1a5fcc`, at least 5.2:1 on every light surface.
- Bootstrap's `.text-secondary` grey was 4.4:1 on the page background. It now uses the secondary text token (6.6:1 or more).
- Links still used Bootstrap's `#0d6efd` (3.9:1), because Bootstrap 5.3 colours links from `--bs-link-color-rgb`, not `--bs-link-color`. Both are now mapped.
- In the dark theme, every button variant used Bootstrap's fixed colours (3.5 to 3.9:1 on dark surfaces). They now take their colours from the theme tokens.
- The zoom button's accessible name did not contain the zoom it shows (`label-content-name-mismatch`).

Keyboard placing and wiring, which [09-phase-3-designer.md](09-phase-3-designer.md) recorded as not met:

- **Placing:** Enter on a library part places it in the middle of the view, clear of any part already there. The part is selected, so the arrow keys move it and R rotates it, and a live region announces it. Space still arms the part like a click.
- **Wiring:** the Parts tab has a form that connects two chosen terminals, with the same right-angle routing and rules as the canvas, and a list of wires, each with a Remove button.

The browser's `window.prompt` dialogs (new project, new folder, rename, version name) are replaced by a modal (`components/common/TextPrompt.tsx`). It checks the answer in place, ties the message to the field, keeps focus inside, and returns focus afterwards. `window.confirm` stays for yes/no questions: the browser's own dialog is accessible.

Not done: a manual audit with a screen reader, and keyboard wiring on the canvas itself (moving focus between terminals). The form covers the same need.

## Docker, dependencies and CI (NFR-13)

- The lockfile is generated by the "Update lockfile" workflow, because the development sandbox has no npm registry. CI installs with `--frozen-lockfile`. Commits made with the workflow token do not start other workflows, so CI can also be started by hand.
- `pnpm audit --prod --audit-level high` fails the build. It found two high-severity advisories in packages that Prisma's CLI pulls in: `effect` (ReDoS, GHSA-7589-6fvf-x4pw) and `deepmerge-ts` (stack exhaustion, GHSA-ggr8-5vv4-36mx). Both are overridden to patched versions in `pnpm-workspace.yaml`; remove the overrides once Prisma depends on them directly. The full audit, including development tools, is reported without failing the build.
- `docker compose --profile app up` now has a one-shot `migrate` service. The API starts only after the migrations succeed, and the web container starts once the API's readiness check passes.
- The `docker` CI job builds both images, starts the stack and runs `scripts/smoke.sh` through nginx: readiness, the app and a client route, a solve, registering an account and reading it back, and the security headers on a page, a client route and a built asset. Then it runs the browser tests against the same stack.

## Browser tests

`e2e/` runs Playwright in Chromium against the Docker stack. Every page is checked in both themes: it renders, it logs no console errors (a script or style blocked by the Content-Security-Policy would appear here), and axe finds no WCAG 2.1 A or AA violation. The journeys:

- solving an example in the designer, in the Web Worker under the CSP;
- the Circuit Solver;
- registering, keeping the session across a reload through the refresh cookie, signing out and back in;
- a refused password;
- creating a project through the dialog and checking that its draft survives a reload;
- the navigation drawer on a phone-sized screen.

## Error tracking (NFR-14)

- **API:** unexpected errors (500) go to an `ErrorReporter`. A report has the error, the route pattern (for example `POST /api/v1/analysis/dc`, never the URL with its ids), the request id and the release. Expected failures such as 503 not-ready are not reported.
- **Browser:** uncaught errors, unhandled rejections and pages caught by the new page error boundary are sent to `POST /api/v1/client-errors`. That endpoint is validated (the page must be a path with no query or fragment), limited to 10 reports a minute per address, logged, and passed to the reporter. Reports go to our own origin, so the CSP stays `connect-src 'self'`. At most five reports leave one page load.
- With `ERROR_REPORT_URL` set, reports are POSTed as JSON to that webhook, at most 60 a minute. Without it they are only logged.

A crash in one page now shows "Something went wrong on this page" with a reload button. Navigation keeps working.

## Security review

| Area                    | State                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Transport and headers   | The API sends helmet's defaults. nginx sends a CSP, `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` and `Cross-Origin-Opener-Policy` on every response; before this phase, `/` and `/assets/` were served without them, because a `location` with its own `add_header` drops the server-level headers. `server_tokens off`. HSTS belongs to the TLS-terminating proxy (Phase 9). |
| Content-Security-Policy | `script-src 'self'`, `worker-src 'self'`, `connect-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`. `style-src` allows `'unsafe-inline'` because KaTeX writes style attributes into formula markup; scripts stay strict, so injected markup still cannot run code.                                                                                                      |
| Authentication          | Unchanged from [13-phase-7-accounts.md](13-phase-7-accounts.md): Argon2id, 15-minute access tokens in memory, rotating refresh tokens in an HttpOnly, Secure, SameSite=Strict cookie, reuse detection, a CSRF header on refresh and logout, and login slow-down. The browser tests confirm that the cookie works through nginx.                                                                                             |
| Input                   | Every body, query and parameter is validated with strict Zod schemas, with a 2 MB body limit. Analyses are bounded by node count, step count, a time limit and a queue.                                                                                                                                                                                                                                                     |
| Dependencies            | Production audit gate as above. Overrides are documented in `pnpm-workspace.yaml`.                                                                                                                                                                                                                                                                                                                                          |
| Error output            | Clients get problem+json with a request id. Stacks and causes go only to the log and the reporter.                                                                                                                                                                                                                                                                                                                          |
| Residual risks          | Rate limits are in memory, so they are per API instance; several instances need a shared store (Phase 9). There is no e-mail verification yet, so registering a taken address answers 409, which reveals that the account exists. `style-src 'unsafe-inline'` as above.                                                                                                                                                     |

## Bugs found while hardening

- The designer's Results tab was still disabled with a "Phase 4" note. After an analysis, once you switched to another tab you could not get back to the result.
- On parts drawn vertically, the reference, value and solved current were centred on the part's own wire, so the wire ran through the text. This showed up in the first screenshots from CI (`e2e/tests/screenshots.spec.ts`, kept as the `screenshots` artifact). Vertical parts now carry their text to the right, the current arrow points the way the part is drawn, and fitting the view leaves room for that text.
- `/` and `/assets/` were served without security headers (above).
- Links and buttons fell below the contrast minimum (above).

## Deferred, with reasons

- **NFR-16 (i18n layer).** The UI strings are written inline. Moving them behind one layer touches every component. It is worth doing once, together with the first second language, and is not needed for an English v1.
- **NFR-17 (saved runs with the engine version).** Analysis results carry `engineVersion` in every response, but saved runs are not built (see the Phase 7 deferrals). The requirement is met when they are.
- **NFR-11 (browser matrix).** Firefox and WebKit can be added to `e2e/playwright.config.ts`. They are left out for now to keep the CI job short. Safari needs a manual check.

## How to run the new checks locally

```bash
pnpm --filter @eee/circuit-engine bench          # NFR-3 table, exits 1 over budget
pnpm -r test:coverage                            # tests with the coverage gates
JWT_SECRET=$(openssl rand -base64 48) docker compose --profile app up -d --build
scripts/smoke.sh                                 # against http://localhost:8080
pnpm --filter @eee/e2e exec playwright install chromium
pnpm --filter @eee/e2e e2e                       # browser tests against the same stack
```

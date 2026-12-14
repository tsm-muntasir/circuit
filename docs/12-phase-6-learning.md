# Phase 6: Calculators, Problem Solver, Practice and Lessons. Decisions and Verification

Phase 6 turns the engine into something a student uses: twenty calculators, a Problem Solver, a step-by-step learning mode, practice problems that mark themselves, and a first set of lessons whose worked examples are solved by the engine. The engine, calculators and content packages were verified in the sandbox. The API, schema and web parts were verified by GitHub Actions, which was green on the last commit.

## What was built

| Where                                         | Contents                                                                                                                                                |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/calculators` (new)                  | Twenty calculators as pure functions. Each has metadata, formulas as LaTeX, inputs, steps, and a **verification report**                                |
| `packages/circuit-engine/src/templates` (new) | Eight circuit templates, `solveProblem` (the Problem Solver pipeline), and `generateProblem` and `markPractice` for practice problems                   |
| `packages/circuit-engine/src/marking` (new)   | `markAnswer`: reads a typed answer, compares it within a tolerance, and gives hints for a wrong sign or a slipped prefix                                |
| `packages/content` (new)                      | The lesson format (Markdown with front matter), its reader, ten lessons in four subjects, and the checks that tie lessons to the solver and calculators |
| `apps/api`, `packages/schemas`                | `POST /api/v1/analysis/solve` and `problemRequestSchema`                                                                                                |
| `apps/web`                                    | Pages for calculators, the Circuit Solver, the Learning Center, lessons and practice. A step-by-step learning mode. Progress kept in the browser        |

### The twenty calculators

| Group      | Calculators                                                                                                                            |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Basic      | Ohm's law and power, series and parallel resistors, voltage divider, current divider, resistor colour code                             |
| Components | RC and RL time constant, capacitor (combine, energy, parallel plates), inductor (combine, energy, solenoid), decibels (as conversions) |
| AC         | Reactance, impedance of R, L and C, resonance, RLC circuit response, complex numbers, phasors and sinusoids                            |
| Power      | Three-phase power, ideal transformer, power factor and its correction, efficiency                                                      |
| Conversion | Frequency, period and wavelength, decibels                                                                                             |

The master prompt's list of twenty is not in the repository. The PRD names eighteen (FR-K1 and FR-K2). The other two are **series and parallel resistors** and the **inductor**, which I added to make twenty. If the master prompt lists others, they are a small change.

### How every calculator checks itself

A calculator returns a verification report, and a result is shown as verified only if all its checks pass. The checks recompute the answer another way:

- **Through the circuit engine** where a circuit is involved: the engine measures the impedance of the network the user described, solves the transformer, simulates the step response of the RC circuit, solves one phase of a three-phase load, and solves a load with and without a correction capacitor.
- **By inverse or second formula** elsewhere: the colour code is read back as a decimal, a decibel value is converted back, energy is found as ½CV², ½QV and Q²/2C.
- **By time-domain sampling** for phasors: the sinusoids are added point by point at eight instants and compared with the phasor sum.

Inputs are the text the user typed, so `4.7k`, `10 uF` and `3+4j` work. A cleared field stays cleared and is reported; it is not quietly replaced by its default.

### Templates and the Problem Solver

A template is a known circuit with named values: voltage divider, series-parallel network, Wheatstone bridge, T network, pi network, two sources with three resistors, a source with a Thevenin load, and a series RLC circuit (AC). Each lists what can be found, **the method that suits each unknown and why**, and the textbook formula for it.

`solveProblem` runs the pipeline of FR-P2: check the values, list the knowns and the unknown, build the circuit and check it is solvable, choose the method, calculate, show the steps, and verify. A solution is called verified only when **three independent routes agree**: the engine's solution of the whole circuit (with all its own checks), the method that was run (a divider, a reduction, nodal analysis, Thevenin, superposition, maximum power), and the formula written without the engine. The 8 templates with 36 unknowns are tested at their defaults and with 25 random sets of values each.

### Learning mode, practice and marking

- **Learning mode** reveals a solution one step at a time. A step that has a value the student can find is first shown as a question, with its working hidden and the final answer hidden everywhere on the page, so the text cannot give the number away.
- **Practice problems** are named by a template, an unknown and a seed. The same seed gives the same values (preferred resistor values, round voltages, common frequencies), so nothing is stored. A seed whose answer would be zero is skipped.
- **Marking** solves the problem's circuit and compares. The tolerance is 1%. A wrong sign, an answer 1000 times too large or small (a slipped prefix), a slipped decimal point and an answer within 10% each get a hint, and **no hint contains the expected value**. An answer that cannot be read is reported and does not count as wrong. Only the first readable attempt counts toward the score, so retrying does not inflate it.

### Lessons

Ten lessons in four subjects: DC circuit fundamentals (3), network theorems (3), AC circuits (2) and transients (2). They are Markdown files with front matter in `packages/content/lessons`, as FR-L3 asks, and each has sections, a worked example or calculator run, a common mistake, and a way to practise.

- **A lesson never contains a computed number that someone typed.** A `::: example` block names a template, an unknown and values. The page asks the engine to solve it when it is drawn. A `::: calculator` block does the same with a calculator. CI solves every one of them and requires a verified result.
- **The Markdown reader is small and written for this.** It reads headings, paragraphs, lists, notes, bold, italic, code, `$math$`, display math, links and the `:::` blocks, into a typed tree. The web app draws the tree as React elements, so **no HTML is ever made from lesson text**. A link may point only inside the site or to `https://`. A library was not used, because it would also have to be configured to forbid everything a lesson does not need.
- **Authors find out at check time.** Every problem has a line number: an unknown template, a calculator input that does not exist, a link that goes nowhere, an example the engine cannot verify, display math that never closes. A test also renders all LaTeX in every lesson with KaTeX and fails on any error.

The other six of the ten subjects in the master prompt are not written. The format and the checks are the same, so adding one is adding files.

## Bugs that verification found in my own code

Every one of these was caught by a check, not by looking.

| Found by                         | Bug                                                                                                                                                                                                                                                            | Fix                                                                                                                                 |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| The template closed-form check   | The Wheatstone bridge with exactly balanced arms reported "Vth = In × Rth" as **failed**, because both sides were rounding noise of about 1e-16 and their relative difference was 23%. This is a bug in the Phase 4 Thevenin verification, not in the template | Differences below 1e-12 of the largest voltage count as zero. A new engine test fails without the fix                               |
| The template closed-form check   | The resistance a source sees is found by removing the source, but a Thevenin resistance needs the source **shorted**. Two unknowns used the wrong one                                                                                                          | The methods switch independent sources off themselves, so the template passes none                                                  |
| Calculator verification          | A power-factor correction to exactly 1.0 failed its own check, because the engine's reactive power of 1e-13 var was compared with 0 by relative error                                                                                                          | Compared with the apparent power instead                                                                                            |
| Calculator test                  | A parallel LC at its resonant frequency across a voltage source reported a current of 0.03925 fA and an impedance of 254800 TΩ: rounding noise shown as an answer                                                                                              | Below 1e-9 of the largest branch current the source is reported as delivering nothing, with an explanation. No impedance is made up |
| Mutation checks                  | Reading `3-j4` kept the sign by luck of the tests. A mutation that dropped it survived                                                                                                                                                                         | Tests for `3-j4` and `-j4`                                                                                                          |
| A second reading of my own tests | Several tests had left-over tautologies (`x === 0 ? 0 : x`) that could never fail. Lint caught one                                                                                                                                                             | Removed                                                                                                                             |

## Verification

| Check               | Result                                                                                                                                                                                                                                                                  |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine tests        | **463 pass** (421 before this phase)                                                                                                                                                                                                                                    |
| Calculator tests    | **107 pass.** Every calculator runs its example and must be verified. A fuzz test gives every calculator empty and garbage input (`abc`, `-1`, `0`, `1e999`, `NaN`, `1/0`) and requires either a clear error or finite numbers                                          |
| Content tests       | **28 pass.** All ten lessons read without a problem, and every example, calculator run, practice block and link is checked against the engine                                                                                                                           |
| CI (GitHub Actions) | Green. Schemas 27, API 53, **web 145**. Prettier, ESLint, `tsc` in every package, Prisma validation and the production build                                                                                                                                            |
| Textbook values     | Series and parallel networks (golden case 2), dividers, the colour code (4, 5 and 6 bands), 50 Hz conversions, three-phase 400 V and 10 A, a 230 V 10:1 transformer, power factor 0.7 to 0.95 needing 416 µF, efficiency chains, the RC step (golden case 11), decibels |
| Mutation checks     | 14 deliberate bugs in the calculators (wrong formulas, a swapped ratio, wrong star-delta current, a wrong sign in the correction), 4 in the templates. **One survived** (the sign of `3-j4`) and now has tests. All are caught                                          |
| Hints               | No hint contains the expected value (a test checks every kind)                                                                                                                                                                                                          |

## Not done, or not as planned

- **The report PDF spike** (roadmap, Phase 6) is not done. It is a measurement of two libraries and does not block anything else.
- **Marking on the server** (`/practice/attempts`) is not built. It needs accounts to record attempts, so it comes with Phase 7. Marking works in the browser now by running the same engine, and `POST /analysis/solve` exists for the solver. Practice scores and lesson progress are kept in the browser's local storage.
- **Problem Solver input is a template.** Free text, image upload and a drawing as input are not built. Opening a template in the Designer is not built either: templates are netlists with a text diagram, not drawn schematics.
- **Notes on lessons** (FR-L7) are not built. They need accounts.
- **Practice has no test sessions or timing**, only single problems with a running score on each topic.
- **Six of ten subjects** have no lessons yet, and the lesson text has had no review by an instructor. It was written for this phase and checked for correct numbers, not for teaching quality.
- **Nobody has seen these pages in a browser.** They pass their tests in jsdom, where there is no layout.
- **The first bundle grew to 1.7 MB** (511 KB compressed), because the lessons, calculators and templates are in it. Lazy loading of the learning pages is a Phase 8 task.

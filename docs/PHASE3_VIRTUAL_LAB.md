# Phase 3: the 2D Virtual Electronics Laboratory

This document records the audit of the Virtual Lab against the Phase 3 requirements, the design of what was added, the tests, and what is still missing. It is written to be checked: each claim names the file that implements it and the test that exercises it.

## 1. The audit before Phase 3

The Virtual Lab already had most of the workspace. The table lists each Phase 3 requirement, its state when Phase 3 began, and the work done.

| Requirement                          | Before                                                                        | Phase 3                                                                                      |
| ------------------------------------ | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Drag and drop from a component store | Present (`Tray.tsx`, HTML5 drag, click to arm, Enter)                         | Unchanged                                                                                    |
| Component search                     | Present (the tray search box)                                                 | Unchanged                                                                                    |
| Move, rotate, delete, duplicate      | Present                                                                       | Unchanged                                                                                    |
| Selection, marquee                   | Present                                                                       | Unchanged                                                                                    |
| Undo, redo                           | Present                                                                       | Unchanged                                                                                    |
| Zoom, pan, fit                       | Present                                                                       | Unchanged                                                                                    |
| Snap to grid                         | Always on, no way to switch off                                               | Switch (toolbar, `S`, menu); off gives placement to 0.1 mm                                   |
| Grid shown                           | Always drawn                                                                  | Switch (toolbar, `G`, menu)                                                                  |
| Align and distribute                 | Missing                                                                       | `align` edit in `document.ts`; buttons in the properties of a multiple selection; menu       |
| Breadboard geometry and connectivity | Present: strips, rails, centre gap, one net for each strip                    | Unchanged                                                                                    |
| Wires, click then click, bends       | Present                                                                       | Unchanged                                                                                    |
| Wires, press and drag                | Missing (the drag was ignored)                                                | `interaction.ts`: a press on a hole, a drag and a release over another hole makes a wire     |
| Wire colours, change endpoints       | Present                                                                       | Colour also in the context menu                                                              |
| Curved wire paths                    | Missing. Wires are straight segments with bends                               | Not built, see section 6                                                                     |
| Invalid connections refused          | Present (hole taken, too long, same hole)                                     | Unchanged                                                                                    |
| Accidental shorts across a supply    | Found afterwards by the solver (`SHORT_CIRCUIT`)                              | `wiring.ts`: refused when the wire is made, marked while it is dragged; Shift overrides      |
| Pin names on parts                   | Not shown                                                                     | Switch (`P`): the name of each lead beside it; a label on the hole or lead under the pointer |
| Data sheet style properties          | Values only                                                                   | `DataSheet.tsx`: leads and their functions, rating, and op-amp model figures                 |
| Context menus                        | Missing (the browser menu was suppressed and nothing took its place)          | `ContextMenu.tsx`: right click, Menu key, Shift+F10                                          |
| Keyboard shortcuts                   | Present, not listed anywhere                                                  | `ShortcutHelp.tsx`: `?` or the toolbar                                                       |
| Tooltips                             | Toolbar titles only                                                           | Plus the hole or lead label under the pointer                                                |
| Error indicators                     | A list in the Connections tab                                                 | Badges on the objects, and a status strip on the bench that lists each finding               |
| Net highlighting                     | Present for the selection                                                     | Unchanged                                                                                    |
| Persistence with revisions           | Present: local copy, account save with `If-Match` revision, conflict handling | Unchanged. Tested again by the acceptance workflow                                           |
| Layout at tablet and phone widths    | One breakpoint at 1100 px, never looked at                                    | See section 5                                                                                |
| Acceptance workflow with screenshots | Missing                                                                       | `e2e/tests/virtual-lab-workflow.spec.ts`                                                     |

## 2. Architecture

The bench has three layers, and Phase 3 kept them.

1. `packages/lab-core` holds the document, the edits, the net graph and the interaction machine. It has no DOM. `reduce(ui, event, doc)` returns the next UI state and a list of requests (edits, undo, fit). Every behaviour added here is a change to this machine or to the edits, so it is tested without a browser.
2. `apps/web/src/features/virtual-lab/state` holds the store. It carries out the requests, keeps the history, and solves the circuit in a worker.
3. `apps/web/src/features/virtual-lab/bench` and `panels` draw the state and turn pointer and keyboard events into machine events.

Files created: `lab-core/src/wiring.ts`, `web/.../bench/Annotations.tsx`, `bench/ContextMenu.tsx`, `panels/CircuitStatus.tsx`, `panels/DataSheet.tsx`, `panels/ShortcutHelp.tsx`, `state/findings.ts`, `e2e/tests/virtual-lab-workflow.spec.ts`, `e2e/tests/virtual-lab-screenshots.spec.ts`, `e2e/tests/support/benchGeometry.ts`.

### Wire by dragging

A wire is in the `wiring` mode from the press on its first seat. `pressClient` remembers where the pointer went down. On release, if the pointer has moved at least eight pixels, the wire has no bends yet and the pointer is over another seat, the wire is made there. Otherwise the wire stays in progress, and clicking works as before (click on a hole, click on empty bench for a bend, click on another hole). A bend clears `pressClient`, so releasing after a bend never ends a wire.

### Shorts across a supply

`wouldShortSupply(doc, a, b)` applies the wire to a copy of the document, resolves the nets of both, and reports a source whose plus and minus were on different nets before and are on one net after. Sources are the power supply (`POS`, `NEG`) and the 9 V battery (`+`, `-`). Because it compares nets, it catches a wire from `POS` to `NEG` and also two wires that meet in a breadboard strip. A resistor between them is not a connection, so a circuit through a resistor is never flagged. The check runs on release and while dragging. A blocked wire is reported as a `blocked` request, which the store turns into an alert on the bench and a line in the log. Holding Shift as the wire is finished makes it anyway, because a short is a thing a lab can ask a student to try. The typed wire entry in the Connections tab does not use the check.

### Aids

`snap`, `grid` and `pinLabels` are fields of the UI state, toggled by the `toggle` event or the keys `S`, `G` and `P`. With snap off, a position is rounded to a tenth of a millimetre, so a part dropped near a hole still seats, because seating uses a capture radius of 1.2 pitches.

### Alignment

`{ type: 'align', targets, how }` with `left`, `right`, `top`, `bottom`, `centre-x`, `centre-y`, `spread-x`, `spread-y`. It works on the centres of the objects, applies each move through the ordinary `move` edit (so parts re-seat, and boards carry their parts), and is one undo step. Spreading needs three objects, the others two.

### What is drawn over the bench

`FindingBadges` puts a badge on each object that a warning names, from the same findings the Connections tab lists (`useFindings`). `CircuitStatus` is the HTML counterpart: a count, and each finding in words with a button that selects what it is about. `SeatTip` names the hole or lead under the pointer with the same `seatLabel` the log uses. None of these takes part in hit testing.

## 3. Tests

Unit tests in `lab-core` (run with the Node test runner, no browser):

- `interaction.test.ts`: dragging a wire; a release in the starting hole; release over empty bench; a wire with a bend; the supply short, directly, through a strip, with Shift, to a different strip (allowed), and the marker while dragging; the toggles and free placement.
- `document.test.ts`: every way of aligning, with expected positions worked out by hand from the positions given; refusals.

Component tests in `web` (`virtual-lab.test.tsx`): the context menu on a part and on the bare table, keyboard use of the menu, the toggles, the shortcut list, the data sheet, the badge and the status text, the short refusal and the Shift override, the drag wire, and alignment from the properties.

Browser tests in `e2e`: `virtual-lab-workflow.spec.ts` is the acceptance workflow below, done with the mouse. `virtual-lab-screenshots.spec.ts` photographs the lab at desktop, tablet and phone widths.

## 4. The acceptance workflow

`e2e/tests/virtual-lab-workflow.spec.ts`, Chromium, 1440 by 900. It registers an account, then does the ten steps with the mouse. Positions on the breadboard are found from the page (`support/benchGeometry.ts` reads the board's outline on the screen and applies the published hole pitch), not from the application's code.

| Step  | What the test does                                                                                    | What it checks                                                                                                           | Screenshot                                |
| ----- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- |
| 1     | Opens the lab                                                                                         | The bench and the library are on screen                                                                                  | `workflow-01-open.png`                    |
| 2     | Drags a resistor from the library onto hole e3, and a second onto d7                                  | Leads in e1 and e5, then d5 and d9; sets the second to 2 kΩ                                                              | `workflow-02-resistors-in-the-breadboard` |
| 3     | Drags in the power supply, switches it on, sets 9 V                                                   | The display reads 9.00 V and 0.000 A, constant voltage                                                                   | `workflow-03-power-supply.png`            |
| 4     | Drags in the multimeter                                                                               | -                                                                                                                        | `workflow-04-multimeter.png`              |
| 5     | With the wire tool, drags four wires: supply + to a1, supply - to a9, meter VΩ to b5, meter COM to b9 | The Connections tab lists the four wires by name; the status says no problems                                            | `workflow-05-wires.png`                   |
| 6, 7  | Selects the meter                                                                                     | It shows 6.00 V                                                                                                          | `workflow-06-measurement.png`             |
| 8     | Saves to the account                                                                                  | "Saved to your account", and the address holds the session                                                               | `workflow-07-saved.png`                   |
| 9, 10 | Reloads the page                                                                                      | R1, R2, PSU1 and DMM1 are listed; the four wires are as they were; R2 is 2 kΩ in d5 and d9; the meter again shows 6.00 V | `workflow-08-reloaded.png`                |

The expected reading is worked out in the test from Ohm's law: 9 V across 1 kΩ and 2 kΩ in series puts 6 V across the 2 kΩ, and the meter's 10 MΩ lowers that by 0.3 mV, so the two-decimal display reads 6.00 V. The test does not read a value from the simulator to compare it with itself.

"Run the simulation" has no button of its own: the circuit is solved after every change, in a worker. Switching the supply's output on is the step that starts it, and the status strip and the Connections tab show that a solution exists.

A drop that is a pixel or two off puts a part a column away, because a part goes into the holes nearest its first lead. The test's drop helper reads where the part landed and, if it is a column off, deletes it and drops it again once. On the recorded run the helper did not need to do this (the log of that run shows one "Added R2.").

## 5. Layout

Four layouts, in `virtual-lab.css`:

- Wider than 1280 px: three columns (library, bench, properties), the console below.
- 1100 to 1280 px: the same, with narrower side columns, so the bench keeps its width.
- 900 to 1100 px: library beside the bench, properties and console below.
- 900 px and narrower (a tablet upright, a phone): one column, the bench first at 65% of the screen height, then the library, the properties and the console. The toolbar wraps and its buttons are at least 2.5 rem square.

`virtual-lab-screenshots.spec.ts` writes screenshots at 1440, 820 and 390 px wide, with an empty bench and with ten parts and four instruments, light and dark, scrolled to the top and to the bottom. I looked at them in the `screenshots` artifact of the CI run: the toolbar wraps, nothing overlaps, and the bench is full width. On a phone the whole table is shown at 28% when four instruments are on it, so the instruments are small until the person zooms. There is no pinch zoom: the wheel and the buttons zoom, and the pan tool pans.

The test only takes the pictures. It asserts nothing about the layout, so a regression would show only to someone looking at them.

## 6. Limits

- **Curved wires are not built.** A wire is a line with bends. The line is the same one lab-core measures for length and hit-tests, so what is drawn is what is clicked and what is counted. A curve would have to be measured and hit-tested as a curve.
- **The simulation has no Run button.** The circuit is solved in a worker after every change. The workflow step "run the simulation" is the supply's output being switched on.
- The short check applies to wires made with the pointer or Enter. A wire end moved by dragging its handle is not checked, and neither is the typed wire entry.
- Only the power supply and the 9 V battery count as sources for the short check. A function generator output is not treated as a source that can be shorted.
- The data sheet lists the function of each lead for discrete parts. For ICs it gives the pin numbers and, for an op-amp, the figures of the model the solver uses. It does not give the pin functions of an IC.
- The view (zoom and pan) is not saved with the bench. Fit to the window shows what is on the bench, with at least 360 by 240 mm.
- No pinch zoom, and the layout at a tablet and a phone width is checked by looking at screenshots, not by assertions.
- The context menu, the status strip and the lead names are tested with a mouse and the keyboard. They have not been tried with a screen reader.
- The browser workflow runs in Chromium only, because Playwright does not drive HTML5 drag and drop in Firefox and WebKit. The other engines run the existing lab tests.

## 7. Results

CI on `feature/foundation-and-designer`, run 52914083103, commit `38a9c65` (the last code change; later commits are documents): verify and docker both green.

| Suite           | Phase 2 (`017be9f`) | Phase 3               |
| --------------- | ------------------- | --------------------- |
| circuit-engine  | 594                 | 594                   |
| lab-core        | 407                 | 428                   |
| lab-experiments | 146                 | 146                   |
| calculators     | 107                 | 107                   |
| content         | 28                  | 28                    |
| schemas         | 75                  | 75                    |
| api             | 324                 | 324                   |
| web             | 545                 | 555                   |
| browser         | 249 passed          | 258 passed, 2 skipped |

The new tests: 21 in lab-core (wire drag, supply short, snap and toggles, align, fit), 10 in web (context menu, aids, shortcut list, data sheet, badge and status, short refusal, drag wire, align), the browser workflow, and the screenshot specs (eight tests). One existing web test (`benchStore.test.ts`, fit) was changed: fit now gives the zoom for the content, 2.3 in a canvas of 1000 by 600 pixels, which the test now works out from the canvas size.

What went wrong on the way, so that it is on record: the first CI run failed on a menu entry whose accessible name included its shortcut; the second on the end-to-end type check (a `NodeList` iteration); the third because a 1280 px breakpoint I had added made the page scroll inside a 1280 by 720 window and broke an existing drag test (reverted to three columns); and the first workflow run found a second resistor dropped a column away from its hole, which is why the drop helper reads back where the part landed.

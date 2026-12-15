# 01. Product Requirements, Workspace Design and Interaction

## 1. Purpose and audience

A browser-based electronics bench where a university EEE student builds a real experiment: places parts on a solderless breadboard, wires it, powers it, measures it with a multimeter and an oscilloscope, makes mistakes that have physical consequences, and writes up the result. Every number on every instrument comes from the circuit solver.

Primary users: first and second year EEE students doing laboratory courses. Secondary: instructors who assign experiments and want to see what a student did.

## 2. Goals and non-goals

**Goals**

- G1. The bench behaves like a bench: connectivity comes from breadboard strips, leads and wires, never from how close two things look.
- G2. Instruments are circuit elements. A meter loads the circuit, an ammeter in parallel across a source is a short, an ohmmeter on a live circuit is refused.
- G3. Mistakes teach. They are detected from the electrical state, explained, and (in Learning mode) hinted.
- G4. Results are reproducible: the same bench state and engine version give the same readings.
- G5. A complete experiment can be finished, recorded and written up without leaving the page.

**Non-goals (first release)**

- Photorealistic 3D. The bench is an accurate-to-scale 2D illustration with correct geometry and depth cues.
- PCB design, soldering, or SPICE-compatible import and export.
- Real-time multi-user sessions.
- Random failures, noise injection, or tolerance randomisation that is not repeatable. (Tolerance is applied deterministically, see `02` section 6.)

## 3. Functional requirements

Numbering is stable and used by the test plan in `06`.

### 3.1 Workspace (FR-W)

| ID    | Requirement                                                                                                                                                                            |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-W1 | A bench with a table surface, one or more breadboards, instruments, a component tray and a wire tray.                                                                                  |
| FR-W2 | Drag and drop from the tray to the bench or onto the breadboard. Move, rotate (90 degree steps), duplicate, delete.                                                                    |
| FR-W3 | Zoom (wheel, buttons, fit) and pan (space-drag, middle mouse, two-finger).                                                                                                             |
| FR-W4 | Undo and redo for every change to the bench, including instrument knob changes that alter the circuit.                                                                                 |
| FR-W5 | Reset the bench to empty, or to an experiment's starting state.                                                                                                                        |
| FR-W6 | Save and restore a complete session (see `05` section 5). Autosave when signed in, local storage when not.                                                                             |
| FR-W7 | Five visible part states: placed on the bench, electrically connected, disconnected, incorrectly connected, damaged. State is shown by outline, badge and text, never by colour alone. |
| FR-W8 | Four views of the same state: Physical, Schematic, Measurement, Analysis (section 6).                                                                                                  |

### 3.2 Breadboard and wiring (FR-B)

| ID    | Requirement                                                                                                                                      |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| FR-B1 | Breadboard with 5-hole strips per column on each side of the centre gap, two or four power rails, column numbers and row letters, rail markings. |
| FR-B2 | Connectivity from a data table per model. Split rails supported.                                                                                 |
| FR-B3 | Leads (resistor, LED, capacitor, transistor, IC pins) insert into holes. Occupied holes refuse a second lead.                                    |
| FR-B4 | Jumper wires of six colours and several lengths, with bendable routes, recolour, move ends, delete.                                              |
| FR-B5 | A wire creates a connection only where each end is seated in a terminal. Overlap is cosmetic.                                                    |
| FR-B6 | ICs straddle the centre gap. The pin 1 mark and orientation are modelled.                                                                        |
| FR-B7 | Two leads of one part in the same strip are detected (the part is shorted).                                                                      |

### 3.3 Instruments (FR-I)

| ID    | Requirement                                                                                                                                                                                                 |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-I1 | DC bench power supply with voltage and current-limit knobs, output enable, constant-voltage and constant-current behaviour.                                                                                 |
| FR-I2 | Digital multimeter with seven modes, three input jacks, fuses, probes.                                                                                                                                      |
| FR-I3 | Function generator with five waveforms, frequency, amplitude, offset, duty cycle, output enable, output impedance.                                                                                          |
| FR-I4 | Two-channel oscilloscope with time base, volts per division, trigger, run, stop and single, probe attenuation, cursors and automatic measurements.                                                          |
| FR-I5 | An analog multimeter is listed in the master prompt. It is specified as a second meter front end (needle, range switch, ohms zero) on the same electrical model, built after the digital meter is accepted. |

### 3.4 Components (FR-C)

Every component has: name, reference designator, electrical model, terminal definitions, package and pin map, default values, editable properties with limits, operating ratings, physical appearance and behaviour. The inventory with models is in `02` section 5.

### 3.5 Simulation (FR-S)

| ID    | Requirement                                                                                                                                                       |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-S1 | Readings and waveforms derive from the solver. No stored answers.                                                                                                 |
| FR-S2 | DC operating point, AC steady state and transient, chosen by what the bench contains and which instruments are connected.                                         |
| FR-S3 | Invalid topologies (floating nodes, no reference, voltage-source loops, singular matrices) produce a plain-language explanation tied to the connections involved. |
| FR-S4 | Every result keeps the engine's verification report. A reading from an unverified solve is marked.                                                                |
| FR-S5 | Solving runs off the main thread.                                                                                                                                 |

### 3.6 Learning (FR-L)

| ID    | Requirement                                                                                                                                     |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-L1 | Experiments as data: objective, parts, instruments, theory, procedure steps, measurement tasks, observation table, expected results, questions. |
| FR-L2 | Learning mode: step guidance, hints, immediate explanations. Assessment mode: same detection, nothing revealed until submission.                |
| FR-L3 | Mistake detection list in section 5. Each finding names the connection, says why it is wrong and what correct looks like.                       |
| FR-L4 | Observation tables fill from instrument readings the student chooses to record.                                                                 |
| FR-L5 | A report with tables, graphs, calculations, error percentages, a circuit diagram and conclusion, exported to PDF.                               |

### 3.7 Accounts and records (FR-A)

Sessions, measurements, reports and progress are stored per user. Signed-out use works for the bench; saving to the account asks to sign in.

## 4. Non-functional requirements

| ID      | Requirement                                                                                                                                                                                                               | How it is checked                               |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| VNFR-1  | Accuracy. DC results of linear circuits agree with independent closed-form values to a relative error of 1e-9. Instrument readings agree with a hand-computed loaded-circuit value to the meter's stated resolution.      | Golden tests, `06`                              |
| VNFR-2  | Responsiveness. Dragging a part or wire and panning stay at 60 fps on a bench of a full breadboard, 40 parts and 40 wires on a mid-range laptop. A DC re-solve of a 200-node bench completes within 100 ms in the worker. | Playwright performance test as for the Designer |
| VNFR-3  | The main thread never runs a solve.                                                                                                                                                                                       | Code review, test                               |
| VNFR-4  | Determinism. Same state and engine version, same numbers, same findings, same damage.                                                                                                                                     | Property tests                                  |
| VNFR-5  | Accessibility. Keyboard path for every task; text alternatives for instrument displays; no information by colour alone; axe passes in both themes.                                                                        | e2e                                             |
| VNFR-6  | Security. Server validates every session document with Zod, caps sizes, counts and solve limits.                                                                                                                          | API tests                                       |
| VNFR-7  | Internationalisation. All text in the catalogue, units and numbers through the translator.                                                                                                                                | Ratchet test                                    |
| VNFR-8  | Browsers. Same matrix as the app (Chrome, Edge, Firefox, Safari). The bench targets 1280 px wide and larger. Narrow screens show the experiment, report and results pages, and a message on the bench.                    | Playwright                                      |
| VNFR-9  | Session documents carry `schemaVersion`. Migrations are pure functions with tests.                                                                                                                                        | Tests                                           |
| VNFR-10 | Test honesty. A test is reported as passing only after it ran.                                                                                                                                                            | CI                                              |

## 5. Mistakes the lab must detect (FR-L3)

Each rule is a function of the connectivity graph, the instrument settings and the solved result, so it cannot disagree with the physics. The rule catalogue and the data each rule reads are in `04` section 9.

| Mistake                                           | Detected from                                                                            |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Wire seated at one end only, or at the wrong hole | Connectivity graph: wire end without a seated terminal; experiment-defined expected nets |
| LED reversed                                      | Orientation of anode and cathode against the net with the higher potential               |
| Transistor pins wrong                             | Pin map against the experiment's reference netlist, or against biasing result            |
| Missing ground or reference                       | Netlist compiler: island without reference                                               |
| Open circuit                                      | Solve: zero current where the experiment expects flow, or floating-node check            |
| Short circuit                                     | Zero-resistance path across a source, solve current at limit                             |
| Power supply polarity reversed                    | PSU output terminals against polarised parts                                             |
| Meter in the wrong mode or jack                   | Mode and jack against the connections                                                    |
| Ammeter in parallel                               | Meter shunt across a node pair with a source in the loop                                 |
| Voltmeter in series                               | Meter input resistance carrying the whole branch current                                 |
| Resistance measured while powered                 | Any energised independent source in the island                                           |
| Rating exceeded                                   | Computed current, voltage, power against the part's ratings                              |
| IC reversed                                       | Pin 1 orientation against power pins                                                     |
| Two leads in one strip                            | Strip membership of a part's own terminals                                               |
| Probe ground clips at different nodes             | Instrument chassis ties                                                                  |

## 6. The four views

All four read one state: the **bench document** (positions, insertions, wires, settings) and the **solved result** compiled from it.

| View        | Shows                                                                                                                                                                              |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Physical    | The bench as drawn: breadboard, parts, wires, instruments. Current arrows and polarity marks optional.                                                                             |
| Schematic   | A schematic generated from the compiled netlist, using the Designer's symbols. Read-only in v1. The student cannot edit it, because editing would create a second source of truth. |
| Measurement | The instruments large, with the readings and probe positions.                                                                                                                      |
| Analysis    | Node voltages, branch currents, powers, warnings, the verification report.                                                                                                         |

## 7. Interaction model

### 7.1 Pointer

- **Pick up**: pointer down on a tray item starts a drag with a ghost showing the footprint and the holes it would land on. The ghost is green when every lead has a free hole, amber when it lands partly off, red when blocked.
- **Place on a breadboard**: the nearest hole to each lead is computed from the geometry (arithmetic on the grid, not hit testing against 800 elements). The part snaps so all leads are in holes. A part with leads at fixed spacing (a DIP, a three-leg transistor) snaps by its first lead and rejects if the rest do not fit.
- **Place on the table**: loose parts rest on the table; they are electrically floating.
- **Wires**: click a hole or a terminal to start, click another to finish. Click on empty space to add a bend. Esc cancels. Drag an end to move it. Wire length is limited to its selected length class, and the route is drawn with a sag so a short wire cannot cross the whole board.
- **Probes**: a probe is held by its tip. Dropping it on a hole, a lead, a terminal or a wire end makes contact. A probe tip not touching anything is open.
- **Knobs and switches**: drag vertically or use the wheel, or click the numeric display to type a value.
- **Selection**: click, shift-click, marquee. Delete, Ctrl+D duplicate, R rotate.

### 7.2 Keyboard (VNFR-5)

A bench cursor (a visible focus ring) moves hole by hole with the arrow keys. `Enter` on a tray item picks it up and `Enter` on a hole inserts it. `W` starts a wire at the cursor and `Enter` ends it. `Tab` moves between instruments, then parts, then wires. A form-style panel ("Connections", as in the Designer) lists parts and wires and lets a student connect two terminals by name, so a person who cannot use a pointer can build every experiment. Announcements go to a live region.

### 7.3 Touch

Tablets are supported for viewing and placing. Fine hole targeting needs zoom. This is not a phone experience.

## 8. Layout and wireframes

Desktop, 1440 by 900.

```
+-----------------------------------------------------------------------------------------------+
| EEE Circuit Studio | Ohm's Law v          | Save  Undo Redo | 100% - + Fit | Run  Pause  Reset | Theme |
+----------------+-----------------------------------------------------------+------------------+
| LIBRARY        |                                                           | PROPERTIES       |
| [Search....]   |   +------------------+        +-----------------+         |  R1  Resistor    |
| Instruments    |   |  DC POWER SUPPLY |        |  OSCILLOSCOPE   |         |  Resistance 1 kΩ |
| Passive        |   |  5.00 V  0.00 A  |        |  ~~~~~~~~~~~~   |         |  Tolerance  5 %  |
| Semiconductors |   |  (V) (I)  [ON]   |        |  CH1  CH2       |         |  Power 0.25 W    |
| ICs            |   +------------------+        +-----------------+         |  Connections     |
| Sources        |                                                           |   A -> row 12 F  |
| Wires          |   +---------------------------------------------------+   |   B -> row 18 F  |
| Experiment     |   |  + . . . . . . . . . . . . . . . . . . . . . .   |   |  State: connected|
|  1 Identify    |   |  - . . . . . . . . . . . . . . . . . . . . . .   |   | WARNINGS         |
|  2 Place R     |   |  a b c d e |  f g h i j  (columns 1..63)          |   |  none            |
|  3 Wire        |   |  . . . . . | . . . . .                            |   +------------------+
|  4 Meter       |   +---------------------------------------------------+   | SETTINGS         |
|  ...           |   [ DMM ]  loose parts on the table  [tray: wires]        |  (selected inst.)|
+----------------+-----------------------------------------------------------+------------------+
| Measurements | Oscilloscope | Console | Analysis | Observation table                            |
|  R1 voltage  4.98 V   current 4.98 mA   [Record]                                              |
+-----------------------------------------------------------------------------------------------+
```

- Left sidebar collapses to icons. Experiment steps and the component library are tabs of the same sidebar, so the student does not lose the bench area.
- Bottom panel tabs match the Designer's bottom panel pattern. The oscilloscope is both a bench instrument (physical) and a bottom-panel big view (Measurement view).
- The right panel shows the selected object, or the instrument's settings when an instrument is selected.

Mobile and tablet below 1000 px: the experiment page, instructions, observation table and report remain; the bench shows a message and a link to the instructions.

## 9. Visual design system

Dark graphite workbench for contrast with the instruments, in both themes, with a light-theme bench option. Instruments use fixed physical colours (grey chassis, black bezels, amber or green displays) with display text at 4.5:1 minimum. Warnings use an icon, a text label and a border style besides colour. Icons are SVG; there are no emoji. Sizes use real units so a 0.1 inch pitch is one scale everywhere (see `02` section 1).

Assets are original SVG drawings made for the project (breadboard, resistor colour bands, LED, TO-92, DIP, jumper wires, instrument front panels). They are components in code (React components that draw from parameters), not static images, so colour bands follow the resistor value and a tilted LED stays crisp at every zoom.

## 10. Experiment library structure

Experiments are listed by the master prompt's five groups. An experiment page shows title, objective, required parts and instruments, theory (KaTeX), circuit diagram (generated from the reference netlist), wiring instructions, procedure, measurement tasks, observation table, expected results, questions. The structure is data (see `05` section 6).

## 11. Out of scope for Phase 1

No code, no assets, no database migration. This document set is the deliverable.

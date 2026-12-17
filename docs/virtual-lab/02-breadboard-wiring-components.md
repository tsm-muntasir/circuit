# 02. Breadboard, Wiring and Physical Components

Rule that governs everything here: **physical position and electrical connectivity are separate data.** Position decides which hole a lead is _seated in_. Connectivity is derived only from seated terminals and the breadboard's own strip table. Nothing is connected because it is near.

## 1. Geometry

All lengths are millimetres in document space. The standard pitch is **2.54 mm (0.1 inch)**. The drawing scales this by the zoom. Constants live in one module so renderer, hit test and tests agree.

| Quantity                                             | Value                                                                                                                                                                         |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hole pitch `P`                                       | 2.54 mm                                                                                                                                                                       |
| Distance from row E to row F (across the centre gap) | 3 P = 7.62 mm (0.3 inch). This is why a DIP package, whose rows are 0.3 inch apart, straddles the gap with one row of pins each side.                                         |
| Terminal rows                                        | 5 per side: `a b c d e` and `f g h i j`                                                                                                                                       |
| Rail rows                                            | 2 above and 2 below the terminal area (on the models that have them)                                                                                                          |
| Rail hole grouping                                   | Groups of 5 holes with a gap of one pitch between groups, as printed on common boards. The gap is cosmetic: it does not interrupt the rail unless the model says it is split. |

A hole has a stable id that does not depend on drawing: `<boardId>/<zone>/<column>/<row>`, for example `b1/t/12/e` (terminal area, column 12, row e) or `b1/rp-top/23` (positive rail, top, hole 23). Holes are **not** drawn as 830 independent DOM objects with handlers. A hole's position is a function of its id, and the nearest hole to a point is computed by rounding to the grid and looking the result up. Rendering draws the holes as one pattern plus the highlighted ones.

## 2. Breadboard models (data, not code)

A model is a plain object validated by Zod and unit-tested. Adding a board means adding data.

```ts
interface BreadboardModel {
  id: string; // 'bb-830', 'bb-400', 'bb-170'
  label: string;
  columns: number; // numbered columns in the terminal area
  rowsLeft: readonly string[]; // ['a','b','c','d','e']
  rowsRight: readonly string[]; // ['f','g','h','i','j']
  rails: readonly RailModel[];
}
interface RailModel {
  id: string; // 'rp-top', 'rn-top', 'rp-bot', 'rn-bot'
  polarity: 'positive' | 'negative'; // printed marking only
  holes: number; // 50 on the 830, 25 on the 400
  /** Inclusive hole ranges. One range = a continuous rail. Two ranges = a split rail with a break. */
  segments: readonly (readonly [number, number])[];
}
```

| Model              | Terminal points | Layout                         | Rails                                                                                     |
| ------------------ | --------------- | ------------------------------ | ----------------------------------------------------------------------------------------- |
| `bb-830` full size | 830             | 63 columns × 10 + 4 rails × 50 | Continuous (as most 830-point boards). A split variant is a second model, `bb-830-split`. |
| `bb-400` half size | 400             | 30 columns × 10 + 4 rails × 25 | Continuous                                                                                |
| `bb-170` mini      | 170             | 17 columns × 10                | None                                                                                      |

The split-rail case is a real source of mistakes (a student powers only half the rail), so it is supported by data and tested, and an experiment can choose a split model deliberately.

**The two printed `+` and `-` marks on a rail do not make it a power rail.** The board does not supply any voltage. They are labels. A rail has potential only when something connects a source to it.

## 3. Internal connectivity

A hole belongs to exactly one **strip**, and all holes of a strip are one conductor.

| Hole                                   | Strip                              |
| -------------------------------------- | ---------------------------------- |
| terminal area, column `c`, rows a to e | `L<c>`                             |
| terminal area, column `c`, rows f to j | `R<c>`                             |
| rail `r`, hole index `h`               | `<r>#<segment index containing h>` |

So `a12`, `b12`, `c12`, `d12`, `e12` are one conductor, `f12` to `j12` are another, and the centre gap keeps them separate unless a part or wire bridges them.

The strip table is computed once from the model into `holeToStrip: Map<HoleId, StripId>`. Conductors in the electrical graph are strips, not holes. This keeps the graph small (a full board has about 126 terminal strips plus up to 8 rail segments) while remaining exact.

## 4. Wires, leads and contacts

### 4.1 What can be joined

The connectivity graph (in `04`) has these vertex kinds:

| Vertex     | Meaning                                               |
| ---------- | ----------------------------------------------------- |
| `strip`    | A breadboard conductor                                |
| `terminal` | A part terminal such as `R1.A` or `Q1.B`              |
| `jack`     | An instrument terminal such as `PSU.POS` or `DMM.COM` |
| `wireEnd`  | One end of a jumper wire                              |
| `probeTip` | The tip of a probe, scope clip or meter lead          |

An edge exists only for an explicit **seating**:

| Seating                                                            | Creates edge between                            |
| ------------------------------------------------------------------ | ----------------------------------------------- |
| Part lead inserted in a hole                                       | `terminal` and the hole's `strip`               |
| Wire end inserted in a hole                                        | `wireEnd` and `strip`                           |
| Wire end attached to a jack or binding post                        | `wireEnd` and `jack`                            |
| Wire end clipped to a lead or another terminal                     | `wireEnd` and `terminal`                        |
| Probe tip touching a hole, lead, jack or wire end                  | `probeTip` and that vertex                      |
| The two ends of one wire                                           | `wireEnd` and `wireEnd` (a wire is a conductor) |
| Instrument internal tie (for example scope grounds to the chassis) | `jack` and `jack`, from the instrument spec     |

### 4.2 Wire types

| Type                | Ends                     | Meaning                                                             |
| ------------------- | ------------------------ | ------------------------------------------------------------------- |
| Male to male        | pin, pin                 | Breadboard to breadboard, or breadboard to a pin header             |
| Male to female      | pin, socket              | Breadboard to a socket-style terminal                               |
| Female to female    | socket, socket           | Between two pin headers                                             |
| Banana lead         | banana plug, banana plug | Instrument jack to instrument jack, or to a breadboard binding post |
| Alligator clip lead | clip, clip               | Clips onto a lead, a pin or a terminal                              |

Each end type accepts only compatible seats. A pin end fits a hole or a socket, a clip fits a lead or any exposed terminal, a banana plug fits a banana jack. An incompatible drop is refused with the reason ("this plug does not fit a breadboard hole").

Lengths: 5, 10, 15, 20, 30 cm and so on from a tray. The route length cannot exceed the wire's length, and the sag is drawn, so a 5 cm wire cannot span a full board.

Colours: red, black, yellow, green, blue, white. Colour is cosmetic and changeable, and carries no electrical meaning. A hint system may _suggest_ red for positive and black for negative, but wiring a black wire to a supply's positive terminal is not an error.

### 4.3 Overlap is never a connection

A wire that is drawn across another wire, across a hole it is not seated in, or across a part, connects to nothing there. This is checked by a dedicated test that crosses wires over every strip and asserts no new net appears. The renderer never reads the connectivity graph to decide where to draw, and the compiler never reads coordinates.

### 4.4 Contact quality

Default: ideal contacts (zero resistance). A bench setting, off by default, adds a small contact resistance per seating (default 20 milliohm) for experiments about measurement error. When on, the resistance is an explicit resistor element in the netlist, so it appears in the results and the verification.

## 5. Component inventory and electrical models

**Phase** is the phase in which the model is delivered. A part is not offered in the library before its phase, so nothing exists without a real model.

### 5.1 Passive

| Part                         | Terminals                                   | Model                                                                                                                                                            | Rating data                                                                                         | Phase |
| ---------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ----- |
| Resistor                     | A, B                                        | `V = I R`. Value from the E-series or typed. Tolerance (section 6). Colour bands drawn from value and tolerance.                                                 | Power (0.125, 0.25, 0.5, 1, 2 W), working voltage                                                   | 3     |
| Potentiometer, trimmer       | A, W, B                                     | Two resistors `α R` (A to W) and `(1-α) R` (W to B). Linear or log taper. `α` clamped to `[1e-4, 1-1e-4]` so no branch is exactly zero.                          | Power, wiper current                                                                                | 3     |
| Variable resistor (rheostat) | A, W                                        | Two-terminal wiring of the pot                                                                                                                                   | as pot                                                                                              | 3     |
| Capacitor, ceramic           | A, B                                        | `i = C dv/dt` with companion model in transient. Open at DC. Optional ESR.                                                                                       | Voltage                                                                                             | 7     |
| Capacitor, electrolytic      | `+`, `-`                                    | As above, with ESR. **Polarised.**                                                                                                                               | Voltage, reverse voltage limit (deterministic damage if reversed beyond about 1 V, stated per part) | 7     |
| Inductor                     | A, B                                        | `v = L di/dt`, with series DC resistance. Short at DC.                                                                                                           | Current (saturation current is a rating, not a model)                                               | 7     |
| Transformer                  | P1, P2, S1, S2 (and centre tap on variants) | Coupled inductors with magnetising inductance, coupling `k` and winding resistances (the engine has `coupled_inductors`). Ideal-ratio variant for early courses. | Winding currents, volts                                                                             | 7     |

### 5.2 Sources

| Part                          | Terminals | Model                                                                                              | Phase |
| ----------------------------- | --------- | -------------------------------------------------------------------------------------------------- | ----- |
| Battery (1.5 V, 9 V cell)     | `+`, `-`  | Ideal voltage in series with internal resistance (stated per cell type). No discharge curve in v1. | 4     |
| DC voltage source (abstract)  | `+`, `-`  | Ideal source. Used inside experiment reference netlists and on the "ideal source" bench.           | 5     |
| DC current source             | A, B      | Ideal                                                                                              | 5     |
| AC voltage source             | `+`, `-`  | Sine with amplitude, frequency, phase, offset                                                      | 7     |
| Bench PSU, function generator | See `03`  | Instrument models                                                                                  | 4, 7  |

### 5.3 Semiconductors (Phase 8, needs the nonlinear solver)

| Part         | Terminals             | Model                                                                                                                                                                                                                                                                      |
| ------------ | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PN diode     | A, K                  | Shockley `I = Is (exp(V_d/(n V_t)) - 1)`, series `Rs`, `V_t = kT/q` at 300 K (25.9 mV). Parameters per type (1N4148, 1N4007, ...). Reverse breakdown beyond the rating is a damage rule, not a model.                                                                      |
| Zener        | A, K                  | Diode plus reverse breakdown branch `I = -Is_z (exp(-(V_d + V_z)/(n_z V_t)) - 1)`                                                                                                                                                                                          |
| LED          | A, K                  | Diode with `Is` and `n` set per colour so that forward voltage at the typical current matches the datasheet (red about 1.8 V at 20 mA, green about 2.1, blue about 3.0 V, white about 3.1 V). Brightness is drawn from current relative to the rating, in a clamped range. |
| BJT NPN, PNP | B, C, E               | Ebers-Moll transport model with Early voltage and forward and reverse beta. Junction capacitances are not in v1 and the amplifier experiments say so (no high-frequency roll-off from the device).                                                                         |
| MOSFET N, P  | G, D, S               | Level-1 (Shichman-Hodges): cutoff, triode, saturation, with channel-length modulation.                                                                                                                                                                                     |
| SCR, TRIAC   | A, K, G / MT1, MT2, G | Latching switch with holding current, trigger threshold: state held across steps. Delivered with the event layer, after the rest of Phase 8.                                                                                                                               |

**As built (Phase 8).** The diode (1N4148, 1N4007), Zener, LED (five colours), NPN (2N3904, BC547), PNP (2N3906, BC557) and N-channel MOSFET (2N7000, BS170) are on the bench and in the calculation, in a DC solve and in a time solve. The figures are those of a teaching bench: saturation current and emission coefficient chosen to give the forward voltage at the typical current (an LED's at 20 mA: red 1.85 V, green 2.1, yellow 2.0, blue 3.0, white 3.1), a series resistance of its own for each diode and LED, an Early voltage of 100 V for the bipolars, and the level-1 MOSFET equations with a threshold of 2.1 V. The Zener's breakdown is the voltage at 5 mA, with a knee of 1.5 times the thermal voltage; its forward behaviour is a small-signal diode. Not built: reverse breakdown damage and an LED burning out (a damage rule), junction capacitances, SCR and TRIAC (event layer), temperature.

### 5.4 Integrated circuits (Phase 8 and later)

| Part                   | Model and honest limits                                                                                                                                                                                                                                                                   |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LM741, LM358           | Macro-model: differential input resistance, finite open-loop gain, a dominant pole (gain-bandwidth), output resistance, rail clamps from supply minus saturation margin. No offset, slew rate or bias current in v1, and the datasheet figures actually modelled are shown on the part.   |
| 555 timer              | Behavioural: two comparators at 1/3 and 2/3 of Vcc, an SR latch, output stage with source and sink resistance, discharge transistor. State is updated once per time step, so the step is limited to a fraction of the shortest expected interval and the simulator refuses a larger step. |
| 7805, 7812             | Three-terminal regulator: reference, pass element with dropout voltage, current limit. Line and load regulation as parameters. No thermal model.                                                                                                                                          |
| Logic gates, 74-series | Digital kernel (Phase 9 of the plan, see `04` section 10)                                                                                                                                                                                                                                 |

### 5.5 Electromechanical

| Part                        | Model                                                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Toggle switch, slide switch | Engine `switch`, state in the document                                                                                               |
| Push button                 | Momentary, closed while the pointer or key is held                                                                                   |
| Relay                       | Coil `R` and `L` with pick-up and drop-out currents and contact transfer, state held (event layer)                                   |
| DC motor                    | Armature `R` and `L` in v1; back-EMF with a mechanical state in a later release. The v1 label states "electrical model only".        |
| Buzzer                      | Resistive load with a drawn sound indicator                                                                                          |
| Lamp                        | Cold resistance with a rated current. Temperature-dependent resistance is a later model.                                             |
| Fuse                        | Rated current, open when exceeded for the model's I²t equivalent, see section 7. Used inside the multimeter and available as a part. |

## 6. Values and tolerance

Tolerance is part of the part's data, applied deterministically:

- A bench or experiment setting `toleranceMode` is `nominal` (all values exactly as set, the default for first experiments so results meet theory) or `sampled`.
- In `sampled` mode each part has a stored `toleranceFactor` in `[-1, 1]` generated once from the session seed and the part id with a fixed-algorithm integer hash, and saved in the document. The actual value is `nominal × (1 + tolerance × factor)`.
- Therefore a session restores to the same readings, and an instructor can reproduce a student's run.

## 7. Ratings, stress and damage

Each part has ratings as data. After a solve, each part's stress ratios are computed from the solved currents, voltages and power:

```
stress = max( |I| / I_max, |V| / V_max, P / P_max, reverseV / V_rev_max, ... )
```

| Stress                              | State      | Effect                                                             |
| ----------------------------------- | ---------- | ------------------------------------------------------------------ |
| below 1.0                           | `ok`       | none                                                               |
| 1.0 up to the part's failure factor | `stressed` | Warning, with the figures. No change to the circuit.               |
| at or above the failure factor      | `damaged`  | Part changes to its failure mode and stays that way until replaced |

Failure factor and failure mode are part data. Teaching-grade defaults: a 0.25 W resistor fails open at 2 × rating, an LED fails open at 1.5 × its absolute-maximum current, a fuse opens at 1 × its rating (an I²t refinement is later), an electrolytic capacitor fails short when reverse-biased beyond its limit, a BJT fails with its collector-emitter shorted. Every default is shown on the part's data sheet panel so the student can read what the simulator assumes.

**Damage is a loop of solves**, not a side effect: solve, compute stress, if any part is at or above its failure factor damage the _most_ stressed one (ties broken by id), solve again, repeat until no part newly fails. Damage only increases, so the loop ends in at most one pass per part, and the same inputs always give the same sequence. Choosing the most stressed part models "the weakest link goes first". The damage and the order are shown in the console, so a student sees what failed, why, and what it did to the rest.

Undo restores damage state, because it is part of the bench document. "Replace part" is an explicit action.

This is a threshold model, not a thermal simulation. The documentation page for each part states it.

## 8. Physical part architecture (code)

```ts
interface PartDefinition {
  // catalogue entry, static data
  type: string; // 'resistor'
  label: string;
  category: 'passive' | 'source' | 'semiconductor' | 'ic' | 'electromechanical';
  refPrefix: string; // 'R'
  terminals: readonly TerminalDef[]; // names, roles, pin numbers, 'polarity'
  footprint: Footprint; // lead offsets in pitches, body shape, orientation marks
  params: readonly ParamDef[]; // editable properties, limits, units
  ratings: Ratings; // see section 7
  model: ModelRef; // how the compiler emits elements (04 section 4)
  phase: number; // first phase in which it is offered
}
interface PlacedPart {
  // in the bench document
  id: string;
  type: string;
  ref: string;
  params: Record<string, number | string | boolean>;
  place:
    | { kind: 'table'; x: number; y: number; rotation: 0 | 90 | 180 | 270 }
    | {
        kind: 'board';
        boardId: string;
        anchor: HoleId;
        rotation: 0 | 90 | 180 | 270;
        span?: number;
      };
  toleranceFactor: number;
  state: 'ok' | 'stressed' | 'damaged';
  failureMode?: 'open' | 'short';
}
```

`footprint` gives each lead's offset from the anchor in whole pitches, so "which holes does this part occupy" is arithmetic on the anchor. An axial part's `span` is the whole number of pitches between its leads, between its body length and its maximum, chosen by dragging one lead. A DIP is 2 rows of N/2 pins, 3 pitches apart across the gap, pin 1 at a marked corner. A part is **invalid** when any lead lacks a free hole of a legal strip type for the part (for example a DIP whose two rows are not on opposite sides of the gap).

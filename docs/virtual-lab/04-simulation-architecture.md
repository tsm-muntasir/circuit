# 04. Simulation Architecture

## 1. Pipeline

```
 bench document            connectivity graph        netlist per island         solved results           readings, findings
 (positions, seatings, --> (vertices, seatings) --> (engine `Circuit`)     --> (voltages, currents, --> (instrument displays,
  settings)                 union-find to nets       with instrument           verification)            console, warnings)
                                                     elements added
   pure data                   pure function            pure function            circuit-engine           pure functions
   (Zustand store)             lab-core                 lab-core                  (worker)                  lab-core
```

Each arrow is a pure function. The visual layer reads the bench document and the results. It never feeds coordinates into the connectivity step. The connectivity step never reads coordinates. This is the structural guarantee of "position and connectivity are separate".

## 2. Data model

### 2.1 Bench document (what is saved)

```ts
interface BenchDocument {
  schemaVersion: 1;
  id: string;
  meta: { name: string; createdAt: string; modifiedAt: string; experiment?: string };
  seed: number; // for tolerance factors, see 02 section 6
  settings: {
    mode: 'learning' | 'assessment';
    toleranceMode: 'nominal' | 'sampled';
    contactResistance: number; // ohm per seating, 0 = ideal
    damage: boolean; // apply the damage loop
    instrumentAccuracy: boolean; // add stated display error
  };
  boards: PlacedBoard[]; // { id, model, x, y, rotation }
  parts: PlacedPart[]; // 02 section 8
  wires: Wire[];
  instruments: InstrumentState[]; // front-panel state and seatings, below
  probes: Probe[];
  experiment?: { slug: string; step: number; records: Observation[] };
}

type Seat =
  | { kind: 'hole'; boardId: string; hole: HoleId }
  | { kind: 'jack'; instrumentId: string; jack: string }
  | { kind: 'terminal'; partId: string; terminal: string }
  | { kind: 'free'; x: number; y: number }; // loose end, connects to nothing

interface Wire {
  id: string;
  kind: 'mm' | 'mf' | 'ff' | 'banana' | 'alligator';
  colour: 'red' | 'black' | 'yellow' | 'green' | 'blue' | 'white';
  length: number; // mm
  a: Seat;
  b: Seat;
  route: Point[]; // bends. Cosmetic.
}
interface Probe {
  id: string;
  instrumentId: string;
  lead: 'red' | 'black' | 'ch1' | 'ch2' | 'gnd1' | 'gnd2';
  tip: Seat;
}
```

`route`, `x`, `y`, `rotation`, colours are cosmetic or positional. They are excluded from the **connectivity hash** (below), so moving a part along its row or re-routing a wire does not trigger a new solve.

### 2.2 Connectivity graph (derived, never saved)

```ts
type VertexKey = string; // 'strip:b1/L12', 'term:R1.A', 'jack:PSU1.POS', 'wend:w3.a', 'tip:DMMp.red'
interface Graph {
  vertices: Set<VertexKey>;
  edges: [VertexKey, VertexKey, EdgeKind][];
}
```

Edge kinds are those in `02` section 4.1. Part-to-hole seatings resolve to the hole's strip through the model's `holeToStrip`. A `free` seat and an unseated plug produce no edge.

### 2.3 Netlist and results

The netlist is the engine's own `Circuit` type, unchanged. `sourceMap` ties each element id back to the bench object (`R1` to the part, `DMM1.Rin` to the meter), so results and findings can be drawn on the bench and the schematic.

## 3. Resolving connectivity

```
resolveNets(doc):
  graph = seatings(doc)                       # one edge per explicit seating, plus instrument ties
  sets  = unionFind(graph.vertices, graph.edges)
  nets  = group vertices by set root
  name each net by the smallest vertex key in it (stable across unrelated edits)
  return { nets, netOf(vertex) }
```

Cost is near-linear in the number of seatings. A full board with 40 parts and 40 wires has a few hundred edges. It is re-run on every edit that changes the connectivity hash, and the result is cached by that hash.

**Connectivity hash**: a canonical string (sorted seatings with instrument modes and part values that change the netlist). Equal hashes mean the netlist is the same, so no new solve is needed. A moved wire that is re-seated in the same holes keeps the same hash.

### 3.1 Checks done while resolving (structural findings)

| Finding                   | Detected as                                                                                                                                             |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PART_SHORTED_BY_STRIP`   | Two terminals of one part resolve to the same net, for a part that is not meant to bridge (everything except a jumper link, a closed switch or a short) |
| `LEAD_UNSEATED`           | A part terminal with no seating (shown, not an error, since parts on the table are floating by design)                                                  |
| `HOLE_OCCUPIED`           | Two seatings on one hole, refused at placement time and re-checked on load                                                                              |
| `WIRE_END_FREE`           | A wire with a free end                                                                                                                                  |
| `NET_WITHOUT_SOURCE_PATH` | Left for the solver's floating-node check (section 8)                                                                                                   |

## 4. Compiling to a netlist

The compiler walks parts, then instruments, and emits `Element`s.

| Bench object         | Elements emitted                                                                              |
| -------------------- | --------------------------------------------------------------------------------------------- |
| Resistor             | `resistor` with value × tolerance factor                                                      |
| Potentiometer        | two `resistor` with `α` split                                                                 |
| Capacitor            | `capacitor`, plus an `ESR` `resistor` in series if set                                        |
| Inductor             | `inductor` plus series DC resistance                                                          |
| Switch (closed)      | `switch` with `closed: true`                                                                  |
| Battery              | `dc_voltage` plus internal `resistor`                                                         |
| Damaged part         | per its failure mode: nothing (open) or `short` between the terminals                         |
| PSU (CV)             | `dc_voltage` plus `R_out`. (CC) `dc_current` plus a shunt `resistor`                          |
| DMM                  | by mode and by the **jack occupied**: `R_in`, or shunt with fuse, or a test source            |
| Function generator   | `waveform_voltage` (Phase 7) plus 50 ohm                                                      |
| Scope channel        | `resistor` and `capacitor` from the tip net to the ground-clip net                            |
| Contact resistance   | one `resistor` per seating, if `contactResistance > 0`                                        |
| Experiment reference | not compiled into the bench. It is compiled separately for the expected values (section 8.3). |

Element ids are reference designators, so engine diagnostics already name parts the way the student sees them.

A fuse or any element in a "blown" state is not emitted. An instrument in a state that makes no electrical sense (a meter with the selector on `OFF`) emits nothing, so the meter does not load the circuit.

## 5. Reference node, earth and islands

1. **Islands.** After compiling, the element graph is split into connected components (nodes joined by any element terminal). Each island is solved on its own. This isolates a floating PSU circuit from an unrelated one, and makes solves cheaper.
2. **Reference.** For an island, in this order: the net holding an `earth` vertex (chassis, scope and generator shells, the PSU earth post); else the net of the lowest-numbered PSU negative post; else the first net by key. The choice is deterministic and shown.
3. **Voltage differences do not depend on the reference.** Node voltages are shown relative to the reference, labelled with its name when it is not earth. A meter reading is always a difference, and is therefore unaffected.
4. **Earth is a single net.** All `earth` vertices on all instruments are one net by definition (a real mains-earthed bench). This is how `SCOPE_GROUND_LOOP` arises with no special case: two clips on different nodes means those two nodes are tied through earth.
5. Insertion of a meter or a scope channel can merge two islands. Islands are computed after instruments are compiled in, so this is automatic.

## 6. Choosing the analysis

### 6.1 Which solve

| Bench contains                                                                                            | Analysis                                              |
| --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Only DC sources and DMM in DC modes                                                                       | DC operating point (capacitors open, inductors short) |
| AC sources of one frequency, DMM in AC mode, no scope                                                     | AC steady state (phasors)                             |
| Scope channel connected, or sources of several frequencies, or non-sinusoidal waveforms, or switch events | Transient                                             |
| Resistance, continuity, diode test                                                                        | DC operating point with test source, sources inactive |

A DMM on a DC mode reads the **steady state**. A scope on the same node shows the **transient** from switch-on. Both come from the same bench state. The result panel says which analysis produced a reading.

### 6.2 Time grid for transient (scope)

Inputs: time per division `T_div`, number of divisions 10, trigger, source frequencies, the engine's `suggestTransientSettings` time constants (`tau_min`).

```
T_window = 10 * T_div + pre_margin            # margin: 2 divisions, plus up to 2 source periods if a trigger is needed
h = min( T_div / 100,  T_signal_min / 200,  tau_min / 20 )
for square and pulse sources: choose h = T / N with N a multiple of the duty denominator (duty rounded to 1 %),
                              so that every edge lands on a grid point
steps = ceil(T_window / h)
if steps > MAX_STEPS  ->  refuse, state which setting caused it ("this frequency needs more than N steps at this time base")
```

`MAX_STEPS` is a policy constant checked against the engine's own limit. The UI limits the combination of time base and generator frequency before running.

The existing transient solver is fixed-step trapezoidal. That rule rings at a discontinuity (a square edge into a capacitor), and the standard remedy is a backward-Euler restart at each discontinuity. This is an engine change in Phase 7 (section 7.1), done once and covered by closed-form RC tests, so the scope shows the exponential, not a ringing artefact.

### 6.3 What the restart is (as built)

The solver arrives at a jump with the value of the source just before it, and then restarts from the state at that instant exactly as it starts at t = 0: capacitor voltages and inductor currents are carried over, and everything else (capacitor currents, inductor voltages, the node voltages) is solved again with the value just after the jump. The first step after a restart is sixteen backward-Euler steps of a sixteenth of its length, then the trapezoidal rule goes on. A run that has sources starts the same way, because the sources switch on at t = 0. A jump between two output samples is reached by a shorter step, and the next sample by another, so the output stays on its regular grid and the edge is exact whether or not it lands on a grid point. The scope's grid also puts every edge on a point (section 6.2), so the output sample at a jump is the value just after it, and a drawn trace is given a second sample at the same time holding the value just before, so an edge is vertical.

The records are right to the same bounds as the rest of the solver: a 1 kHz square wave into a 1 µs time constant, solved at a step ten times longer than the time constant, overshoots by 0.06 % of the step, where the trapezoidal rule alone swings by two thirds of it.

### 6.4 Where a record starts

A record starts at switch-on: every source is off before t = 0 and on from it, and every capacitor and inductor starts empty. A scope on a DC supply and an RC shows the step. The cost is that a circuit with a time constant much longer than the screen shows its start-up, and an AC-coupled channel shows the offset draining from its 10 nF with its 10 ms time constant. The trigger picks the first crossing with a whole screen of record around it, and when there is none it takes the first crossing, so the left of the screen is before switch-on and has no trace.

### 6.5 The nonlinear solve (as built)

Newton-Raphson is a loop around the linear solvers, not a new assembler. Each iteration replaces every device by the linear elements that behave like it at the present voltages (controlled current sources carrying the derivatives of the device's equations, and current sources carrying what is left), and solves that circuit with the engine's DC solver, or, in a time solve, with the same companion models of capacitors and inductors as before. The junction voltages are limited as SPICE does (`pnjlim`, `fetlim`, `limvds`). If plain Newton does not settle in 100 iterations, the solve is repeated with a conductance to ground at every node that is taken away in decades from 1 mS to 1 pS (gmin stepping), and then with the sources brought up from 2 % (source stepping). When none settles the result is a failure that names the node that was still moving. A source straight across a forward junction is refused, because the current would be a number the equation cannot give.

What `verified` means for a nonlinear result (section 7.4): the final linear circuit's voltages are used to evaluate each device's own equation, those currents go into Kirchhoff's current law and the balance of power, and the check holds them to a part in a million. The conductance of 1 pS to ground at every node, and across every junction, that SPICE also keeps, is part of what is solved and part of what is checked.

In a time solve the iteration tolerance is a part in ten billion of a volt, tighter than the operating point's, because the checks of a time solve hold Kirchhoff's current law to a part in a billion and a junction's current moves by its conductance times the error in its voltage. The rounding of a few volts on a fraction of an ohm (a diode's series resistance) is allowed for as in the DC solve, and the scale of the noise is the largest current of the whole run, not of one instant, since half a cycle of a rectifier carries almost nothing.

## 7. Solver changes in `circuit-engine`

All additive. None changes an existing result. Each ships with tests before the phase that needs it.

| Change                                 | Phase                | Content                                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 7.1 Waveform sources                   | 7 (done)             | **Built as two optional parameters of the existing AC sources, not as new elements**: `shape` (sine, square, triangle, sawtooth, pulse) and `duty`. A source without them is a sine, as before. Closed-form definitions in `model/waveform.ts`. At each jump the transient solver restarts (section 6.3). Rise and fall times are not built: the edges are ideal. A phasor analysis refuses a source that is not a sine. |
| 7.2 Newton-Raphson                     | 8 (done)             | Damped Newton for DC and each transient step. Junction voltage limiting, `gmin` stepping and source stepping as fallbacks. Convergence: `abs(dV) <= reltol*abs(V) + vntol` and KCL residual `<= abstol + reltol*sum                                                                                                                                                                                                      | I   | `, defaults `reltol 1e-6`, `vntol 1 uV`, `abstol 1 pA`, maximum 100 iterations. Reports the worst node when it fails, as a diagnostic, never a made-up result. |
| 7.3 Nonlinear devices                  | 8 (done)             | Diode, Zener, LED, BJT, MOSFET stamps from the equations in `02` section 5.3, with analytic Jacobians checked against finite differences in tests                                                                                                                                                                                                                                                                        |
| 7.4 Verification for nonlinear results | 8 (done)             | KCL and power balance are recomputed from the _exact_ device equations at the final voltages, not from the last linearisation, so "verified" means the nonlinear equations hold                                                                                                                                                                                                                                          |
| 7.5 State and events                   | 4 (simple), 8 (full) | **Not in the engine.** `lab-core` calls the stateless engine repeatedly and swaps elements for state changes (blown fuse, PSU CV/CC, relay contacts). The engine stays pure.                                                                                                                                                                                                                                             |
| 7.6 Adaptive step                      | later                | Not planned for v1                                                                                                                                                                                                                                                                                                                                                                                                       |

## 8. Accuracy, verification and numerical reliability

### 8.1 Verification

Every solve keeps the engine's verification report. The bench never shows a reading as ordinary when the report failed: the reading is shown with the "unverified" marker and the failing check, as the Designer does.

### 8.2 Reading derivation

Every number on an instrument is a pure function of the solved result plus the instrument spec:

```
DMM volts      = V(net_red) - V(net_black)           (loaded circuit, R_in included)
DMM current    = current through the shunt element
DMM ohms       = V(test) / I_test                    (sources inactive)
Scope sample   = V(tip) - V(clip) at the grid time
PSU display    = V(pos) - V(neg), current through the output element
```

Display rounding to the instrument's resolution happens last. The unrounded value is stored with the measurement record.

### 8.3 Expected values

Each experiment has a **reference netlist** (the ideal circuit) solved by the same engine with ideal instruments. "Expected" columns in an observation table come from that solve, so "measured versus expected" differences are real effects (loading, tolerance, contact resistance), not artefacts of two different methods. The independent check on the engine is in the test suite (closed forms and the existing 480-test corpus), not at run time.

### 8.4 Failure handling

| Condition                                                  | Source                 | Shown as                                                                        |
| ---------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------- |
| No reference or floating island                            | Engine structure check | "These parts have no path to the rest of the circuit": the nets are highlighted |
| Voltage-source loop or an unconstrained current-source cut | Engine structure check | Explanation naming the sources                                                  |
| Singular matrix                                            | LU                     | The same diagnostic the Designer uses, translated to bench terms                |
| Newton non-convergence                                     | Newton                 | Worst node and device, and the suggestion to check bias or supply               |
| Limits exceeded (nodes, steps)                             | Policy                 | Refusal with the limit                                                          |
| Unsupported element for this analysis                      | Engine                 | "Available in a later release"                                                  |

Each diagnostic carries ids that `sourceMap` resolves to bench objects.

## 9. Mistake-detection rule catalogue

A rule is a function `(doc, graph, nets, netlist, results) -> Finding[]`. Rules never mutate state. The same rules run in both modes. In **learning** mode findings appear immediately with the explanation and an optional visual hint. In **assessment** mode they are recorded and counted, and nothing is revealed until the student submits.

| Code                                                                                                    | Reads                | Rule                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `WIRE_END_FREE`                                                                                         | wires                | an end is `free`                                                                                                                              |
| `LEAD_UNSEATED`                                                                                         | parts                | a terminal has no seating, for a part the experiment says must be connected                                                                   |
| `PART_SHORTED_BY_STRIP`                                                                                 | nets                 | two terminals of one part on one net                                                                                                          |
| `LED_REVERSED`                                                                                          | results              | an LED with `V(K) > V(A)` beyond a threshold while the supply is on, or anode and cathode swapped relative to the experiment's reference      |
| `TRANSISTOR_PINS_WRONG`                                                                                 | nets, reference      | transistor terminals are not on the reference netlist's nets, or bias is outside the active region by a margin when the experiment expects it |
| `NO_GROUND`                                                                                             | netlist              | island with no `earth` and no PSU negative where the experiment needs one                                                                     |
| `OPEN_CIRCUIT`                                                                                          | results              | zero branch current in a loop that the reference says carries current, or a floating island                                                   |
| `SHORT_CIRCUIT`                                                                                         | results              | a loop with less than a threshold resistance across a source (output in CC mode, or current above a multiple of the experiment's expected)    |
| `PSU_POLARITY_REVERSED`                                                                                 | nets, parts          | PSU `+` on the net the reference ties to ground, with polarised parts present                                                                 |
| `AMMETER_IN_PARALLEL`, `VOLTMETER_IN_SERIES`, `METER_JACK_MISMATCH`, `ENERGISED_RESISTANCE_MEASUREMENT` | instruments, results | `03` section 7                                                                                                                                |
| `RATING_EXCEEDED`, `EXCESSIVE_POWER`                                                                    | results, ratings     | stress at or above 1.0 (stressed), and above the failure factor (damaged)                                                                     |
| `IC_REVERSED`                                                                                           | placement, results   | pin 1 end opposite the reference orientation, or the supply pins swapped                                                                      |
| `SCOPE_GROUND_LOOP`                                                                                     | nets                 | two earthed clips on different nets                                                                                                           |
| `UNEXPECTED_CONNECTION`                                                                                 | nets, reference      | a connection that is not in the reference and joins nets the reference keeps apart                                                            |
| `MISSING_CONNECTION`                                                                                    | nets, reference      | two terminals the reference joins are on different nets                                                                                       |

**As built, the four rules that were left after Phase 9.** They are made as follows, and differ from the table in what they read.

- `PSU_POLARITY_REVERSED` (`lab-experiments` `compare.ts`): every terminal on the net of the supply's plus is, in the reference, on the net of its minus, and the other way round. It takes the place of the connections it breaks, so one mistake is one finding. It does not look at whether polarised parts are present.
- `NO_GROUND` (`compare.ts`): the supply's plus is connected and its minus is connected to nothing. It takes the place of the missing connection to the minus. A circuit with an earth clip and no supply minus is not looked at: no experiment of this release uses one.
- `TRANSISTOR_PINS_WRONG` (`compare.ts`): at least two of the three leads of a transistor are on the nets that the reference gives to other leads of it. It does not look at bias.
- `IC_REVERSED` (`lab-core` `simulate.ts`): an op-amp or a logic IC whose supply pins are on the posts of a supply the wrong way round, or are at a voltage of the wrong sign. It is not read from the reference, so it does not know where pin 1 should be: a reversed IC is found only because its supply is.

The last two are **reference comparison** rules. They compare the student's nets to the experiment's reference **by terminal identity** (for example `R1.B` with `R2.A`), not by hole position, so any valid layout on the board passes. A student who builds the right circuit in a different layout is correct.

A finding is: `{ code, severity, objects[], explanation, evidence (numbers), fix, hint?, phase }`. Explanation and fix text come from the i18n catalogue with the evidence as parameters, so wording is reviewable and translatable, and never generated.

## 10. Digital electronics (designed; built as Phase 8D, see the end of this section)

Combinational and sequential logic need a different simulator. The design:

- A **digital kernel** in `lab-core`: event-driven, four-valued logic (`0`, `1`, `X`, `Z`), gate delays, flip-flops and counters as small state machines, evaluated in delta cycles.
- **Coupling at pins.** An input pin is a comparator on its analog net with thresholds (for example TTL-like 0.8 V and 2.0 V, or CMOS fractions of the supply) and hysteresis. An output pin is a Thevenin source `V_oh` or `V_ol` with an output resistance, an element in the analog netlist. The supply pins must be powered and within range, or the part is inactive and its outputs float.
- **Time.** Digital events are processed on the transient grid: at each step the kernel reads the analog input nets, updates its state, and writes the output sources for the next step. This introduces up to one step of latency, so the step is bounded by the fastest gate delay modelled, and the simulator refuses a coarser step. For purely static experiments (truth tables) a DC loop to a fixed point is used.
- **Verification.** The digital part has its own invariants: no output is driven by two active outputs without a contention finding, and every part is checked against its truth table in tests.

This is why the digital experiments are scheduled after Phase 8 and are not part of the first accepted release.

**As built (Phase 8D).** The design above is followed in what it says about pins, supply and levels. It differs in how time and memory are done, because the bench is solved as a DC circuit and not stepped.

- _Kernel._ `packages/lab-core/src/logic.ts` is the logic apart from the circuit: three-valued levels (`0`, `1`, `X`), the truth tables of the gates, the flip-flop and the counter, and the supply modes. It knows nothing of nets.
- _Coupling._ In the netlist (`netlist.ts`) an IC contributes a resistance across its supply pins for its supply current, a 12.5 kΩ resistor from each input to the supply (an input left alone reads high, as a 74LS input does, and an input pulled down through more than about 2.4 kΩ is not a low), and for each output a voltage source and a resistance: 1.6 V below the supply through 100 Ω when high, 0.25 V through 12 Ω when low, 1.5 V through 500 Ω when undefined, and nothing with no supply. An input reads low below 0.8 V and high above 2.0 V, against the ground pin of the IC; between the two it is `X`.
- _Settling._ The logic is the first step of the settle loop (`settleLogic` in `simulate.ts`). Each pass reads the levels from the last solution, gives each output what its part says, and solves again. A chain of gates settles one gate deeper on each pass, so a chain can be about 55 gates deep before the 60 passes of the loop are used. Outputs that should change change together. When a state comes round again (two cross-coupled gates set at the same moment, a ring of inverters) outputs are changed one at a time, in the order of the references, which settles a latch to one of its two states, the same each time, and leaves a ring with no rest, which the bench reports as not settled.
- _Memory and edges._ A flip-flop or a counter remembers in two numbers in the settings of the part (`state`, `clock`), so it is saved with the bench and the next solution starts from it. When every output is at rest the clock inputs are read, all against the same solution, and compared with the level each had last time: the 7474 takes its data on a rising edge, the 7493 counts on a falling one. The numbers are written into the bench as each solution arrives (`withLogic`, like a blown fuse), and the next solution then finds nothing more to write. A part that has not been looked at since it was powered takes the clock levels as they are, so that the supply coming on is not an edge.
- _Findings._ `IC_NOT_POWERED` (under 2.5 V across the supply pins), `IC_SUPPLY_OUT_OF_RANGE` (outside 4.5 V to 5.5 V; the part's outputs are then undefined), `LOGIC_LEVEL_UNDEFINED` (an input between 0.8 V and 2.0 V) and `OUTPUT_CONTENTION` (two outputs joined that drive different levels).
- _Not built._ Propagation delay, set-up and hold times, and so a clock from the function generator in a time solve: in a scope or an AC solve a logic output is held at the level the bench settled to. The state a real part powers up in (here, zero). Damage to a logic part from too high a supply. Combinational 74-series parts beyond the eight above, shift registers, decoders, a seven-segment display, the 555 and a logic probe.

## 11. Execution

- Compile and solve run in a dedicated Web Worker (the Designer's pattern), with a generation counter so a stale result is dropped.
- Edits are debounced (30 ms) and only a changed connectivity hash triggers work.
- Results are cached by (connectivity hash, engine version).
- The server solves only for saving a verified measurement record (section 5 of `05`), using the same package and the existing worker pool with timeouts, so a record can be trusted without trusting the browser.

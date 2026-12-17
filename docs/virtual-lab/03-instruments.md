# 03. Instruments

Every instrument is two things: a **front panel** (state and drawing) and an **electrical model** (elements that the compiler adds to the netlist). Readings are computed from the solved result. A reading that cannot be computed shows the instrument's own error display (OL, ---, a message), never a made-up number.

All figures below are **default specifications** for a teaching-grade bench. They are data (`InstrumentSpec`), overridable per experiment, and shown on the instrument's data panel.

## 1. DC bench power supply

### 1.1 Front panel

Voltage display, current display, voltage knob (coarse and fine), current-limit knob, power switch, output-enable button, CV and CC indicators, `+` and `-` binding posts, a chassis/earth post. Optional second channel as a second copy of the same model.

### 1.2 Default specification

| Item                        | Default                                                                                                                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Range                       | 0 to 30 V, 0 to 3 A (one channel)                                                                                                                                         |
| Setting resolution          | 10 mV, 1 mA                                                                                                                                                               |
| Output resistance in CV     | 10 milliohm                                                                                                                                                               |
| Constant-current regulation | output behaves as a current source with a high shunt conductance (1 microsiemens)                                                                                         |
| Floating output             | The `+` and `-` posts are isolated from the chassis. The earth post ties to the earth node only when wired.                                                               |
| Output enable               | Off at power-up. With the output off the posts are open (a very large resistance, 1 teraohm, is not used; the elements are omitted so the matrix has no fictitious path). |

### 1.3 Electrical model

When on and enabled, CV mode: an ideal voltage source `V_set` in series with `R_out`.
CC mode: an ideal current source `I_lim` in parallel with `G_shunt`.

### 1.4 Mode decision (deterministic)

```
solve the island with the CV model
if |I_out| <= I_lim            -> CV mode, accept
else solve with the CC model
     if V_out <= V_set + tol   -> CC mode, accept
     else                      -> report "output at the boundary", use CV result, flag
```

For passive loads the answer is unique and the second branch never reports the boundary. For nonlinear loads the boundary report is the honest outcome when a load has two operating points, and the finding is shown instead of a guess.

### 1.5 Behaviour to show

- Displayed voltage is the **measured output voltage** (`V_post+ - V_post-`), not the set voltage. In CC mode it is lower than set. The set value is on the knob.
- Displayed current is the measured current through the output.
- Short circuit: output voltage collapses to `I_lim × R_load`, the CC indicator lights, and the console explains "constant-current mode is limiting".
- Overcurrent protection: optional trip. When enabled, an output current at the limit for more than the trip delay (a setting, default 0.5 s in transient, immediate at DC) disables the output, shows `PROT`, and needs the enable button to be pressed again.
- Reverse polarity applied from another source: warning only unless the experiment's parts have reverse ratings that are then exceeded.
- Power: displayed output power `V × I`.

## 2. Digital multimeter

### 2.1 Front panel

LCD with units, hold-free live reading, rotary selector, three jacks, two probe leads with seated plugs.

| Jack  | Role                                             |
| ----- | ------------------------------------------------ |
| `COM` | Common input for all modes                       |
| `VΩ`  | Voltage, resistance, continuity, diode test      |
| `mA`  | Current up to 400 mA, protected by a fuse        |
| `10A` | Current up to 10 A, protected by a separate fuse |

Selector positions: `V=` (DC volts), `V~` (AC volts), `mA=`, `mA~`, `A=` and `A~` (as the two current jacks), `Ω`, continuity, diode test, and `OFF`.

### 2.2 Default specification

| Mode                          | Model elements between jacks                                                                                                                                                                                                                                                  | Ranges                                  |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| DC and AC volts               | `R_in` = 10 megohm between `VΩ` and `COM` (1 gigohm on the 400 mV range)                                                                                                                                                                                                      | 400 mV, 4 V, 40 V, 400 V, 600 V         |
| DC and AC current, `mA` jack  | Shunt `R_shunt` = 1 ohm between `mA` and `COM`, with the 0.4 A fuse in series                                                                                                                                                                                                 | 4 mA, 40 mA, 400 mA                     |
| DC and AC current, `10A` jack | Shunt = 10 milliohm between `10A` and `COM`, with the 10 A fuse in series                                                                                                                                                                                                     | 10 A                                    |
| Resistance                    | Test source: a current source into `VΩ`, return `COM`. Full-scale voltage is 0.4 V on every range, so the test current is 0.4 V divided by the range: 1 mA (400 Ω), 100 µA (4 kΩ), 10 µA (40 kΩ), 1 µA (400 kΩ), 100 nA (4 MΩ), 10 nA (40 MΩ). Open-circuit compliance 2.5 V. | 400 Ω, 4 kΩ, 40 kΩ, 400 kΩ, 4 MΩ, 40 MΩ |
| Continuity                    | Test current 1 mA, beep when the measured resistance is 50 ohm or less                                                                                                                                                                                                        | one                                     |
| Diode test                    | Test current 1 mA, open-circuit 2.8 V, displays the forward voltage                                                                                                                                                                                                           | one                                     |

Resolution is the range divided by 4000 counts (3 and a half digits). Accuracy is `±(0.5 % of reading + 2 counts)` as a _display_ limit: the reading is the solver's value rounded to the display resolution, the accuracy figure is shown on the data panel and is **not** injected as noise, so the reading is repeatable. An instructor can enable "apply stated accuracy" which adds the worst-case offset deterministically for experiments about measurement uncertainty.

Auto-range is a setting. In fixed range, a value above full scale shows `OL`.

### 2.3 Voltage measurement

`R_in` between the two probe vertices. The loading effect is the point: measuring across 10 megohm resistors in a divider changes the reading, and the solver shows it. Reversed probes give a negative DC reading. AC volts report the true RMS of the solved waveform over an integer number of periods in a transient solve (`03` section 5 describes how AC uses the solver); in AC steady-state solves the phasor magnitude over square root of 2.

### 2.4 Current measurement (the series rule)

The element is `R_shunt` (and its fuse) from the `mA` or `10A` jack to `COM`, so the meter is a small resistor in the branch. If the probes are placed so that no other path joins the two probe points but the meter, the meter reads the branch current.

Rules that follow from the circuit, not from special cases:

| Situation                                              | What the solver does                                                                                                                                                                      | Finding                                                                                                                                                          |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Meter in series with the branch                        | Branch current flows through `R_shunt`. Reading is that current. The burden voltage is shown (`I × R_shunt`).                                                                             | none                                                                                                                                                             |
| Meter across a source or across a parallel branch      | The shunt is a near short, a large current flows                                                                                                                                          | `AMMETER_IN_PARALLEL`: names the two nodes, the source in the loop, the current computed, why it is wrong, how to fix it (break the branch and insert the meter) |
| Current exceeds the range or fuse                      | If above the range, `OL`. If above the fuse rating: the fuse state changes to `blown` (damage loop), the jack is open from then on until "replace fuse"                                   | `FUSE_BLOWN`                                                                                                                                                     |
| Selector on a current mode, red probe in the `VΩ` jack | The model uses the jack, not the selector alone. Elements follow the **jack that is occupied** and the selector must match: a mismatch is flagged and the reading shows `----` and a hint | `METER_JACK_MISMATCH`                                                                                                                                            |

The meter never reads a value it should not: a meter set to current in a wrong place shows an error state _and_ its effect on the circuit is simulated (the shunt really is across the supply and the supply really goes into current limit).

### 2.5 Resistance measurement

Rules:

1. All **independent sources in the same island must be inactive**: the PSU is off or its output disabled, the function generator output is off, batteries are not connected. If one is active, the meter shows `----`, an `ENERGISED_RESISTANCE_MEASUREMENT` finding is raised, and in a damage-enabled bench the model reports the test as unsafe. The solver does not compute a "pretend de-energised" answer. (Real meters give misleading readings and can be damaged.)
2. Capacitors carrying charge: a warning "capacitor may be charged" when any capacitor in the island has a stored voltage above a threshold from the last transient state.
3. Solve: with the test current source injected, `R = V_meas / I_test`. If the reading is above the range's full scale the meter shows `OL` (and with an open circuit the voltage rises to the 2.5 V compliance).
4. Probes on an open point show `OL`.

### 2.6 Continuity and diode test

Both use the same method as resistance with the stated test current, under the same de-energised rule.

- Continuity beeps and shows resistance when `R <= 50 ohm`. The beep is a visual indicator and a short generated tone (the browser's audio, off by default, with a mute control), not a recorded sample.
- Diode test shows the forward voltage drop with the 1 mA test current, or `OL` when reverse biased or open. Built in Phase 8: the test is a 2.8 V source behind 2.2 kΩ, which is 1 mA at the drop of a silicon diode (the display shows the current it made), and the display is `OL` at 2.7 V and above. It is refused, like resistance, in a circuit with a source switched on.

### 2.7 Probe model

A probe is a lead with a tip and a plug. The plug seats in a jack; the tip contacts a vertex. Both must be seated for the meter to be part of the circuit. Probe lead resistance is zero by default.

## 3. Function generator

| Item             | Default                                                                           |
| ---------------- | --------------------------------------------------------------------------------- |
| Waveforms        | sine, square, triangle, sawtooth (rising), pulse                                  |
| Frequency        | 1 Hz to 5 MHz in practice; the solver's step limits the useful maximum, see below |
| Amplitude        | peak-to-peak or peak (shown), 0 to 10 V peak-to-peak into high impedance          |
| DC offset        | -5 V to +5 V                                                                      |
| Duty cycle       | 5 % to 95 % for pulse and square (where applicable)                               |
| Output impedance | 50 ohm                                                                            |
| Output enable    | Off at power-up, with the output open when off                                    |
| Ground           | The BNC shell is tied to the earth node (see `04` section 5)                      |

Electrical model: an ideal voltage source `v_g(t)` in series with 50 ohm, the BNC shell earthed.

The amplitude is **open-circuit amplitude**, as on a real generator, so a 50 ohm source into a 50 ohm load shows half. A "High-Z / 50 ohm load" setting changes the _displayed_ calibration only, as real instruments do.

Built in Phase 7 on the engine's waveform sources (`04` section 7.1). The generator's source is the engine's AC source with a `shape`, so a sine starts at zero going up (the engine's sine is a cosine, and the generator starts it a quarter cycle in), a square and a pulse start with their high level, and a sawtooth starts at zero going up. The return of the output is always the chassis of the bench: the BNC shell is tied to the earth jack (`GND`) inside the instrument whether or not a lead is on it. The SYNC output is not built. Waveforms are defined by formulas of time, evaluated at solver time points, with no sampling error from tabulation: square and pulse edges are placed on solver time points by the step selection rule in `04` section 6.2, otherwise edges would be smeared across a step.

Frequency range is bounded by the transient step cap (`MAX_STEPS`). The UI limits the combination (time/div and frequency) and explains why when it refuses.

## 4. Oscilloscope

### 4.1 Front panel

Screen with 10 horizontal and 8 vertical divisions, two channels with BNC inputs, per-channel volts per division, vertical position and coupling (DC, AC, GND), time per division, horizontal position, trigger (source, slope, level, mode), run and stop, single, autoset, cursors, measurement menu. Probe 1× or 10× selector.

### 4.2 Default specification

| Item            | Default                                                                                                                                                                 |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Input impedance | 1 megohm in parallel with 15 pF (1×). With a 10× probe: 10 megohm in parallel with about 12 pF and the signal divided by 10, the scale labels follow the probe selector |
| Bandwidth       | 100 MHz nominal, but limited in the simulation by the solver's time step (displayed "limited by sampling")                                                              |
| Coupling        | DC; AC inserts a 10 nF equivalent series capacitor (corner about 16 Hz into 1 megohm)                                                                                   |
| Sample rate     | selected by time base: samples per division is fixed at 100 so the record is 1000 samples across the screen                                                             |
| Trigger         | edge, rising or falling, level in volts, with auto and normal                                                                                                           |
| Ground          | channel grounds and the probe clips connect to the chassis node                                                                                                         |

### 4.3 How it measures (no decoration)

Each channel contributes `R || C` elements from its probe tip to its ground clip and nothing else. A transient solve runs over the visible window plus pre-trigger margin, on a time grid derived from the time base (`04` section 6.2). The record is the **solved node voltage** at the probe tip minus the clip node, sampled on the grid. There is no waveform generator in the scope.

Trigger: the scope searches the solved record for the first level crossing with the chosen slope, using linear interpolation between samples, and aligns the screen to it. If none occurs, `auto` draws a free-running record, `normal` keeps the previous screen, `single` waits.

Run and stop: stop freezes the displayed record, it does not freeze the circuit. Single captures one record on the next trigger. The _circuit_ is always the live bench state; only the display is held.

### 4.4 Automatic measurements

All computed from the displayed record by documented formulas:

| Measurement                 | Method                                                                                                                     |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Peak, minimum, peak-to-peak | max, min, difference                                                                                                       |
| Mean, RMS                   | over an integer number of periods found from trigger crossings; if fewer than one period is visible, "needs a full period" |
| Frequency, period           | mean spacing of same-slope crossings of the 50 % level                                                                     |
| Phase difference            | spacing between corresponding crossings of the two channels divided by the period, signed, in degrees                      |
| Rise and fall time          | 10 % to 90 % crossing times with interpolation, with the levels taken from low and high plateaus                           |
| Duty cycle                  | time above the 50 % level divided by the period                                                                            |

Cursors read values from the record at the cursor positions.

**As built.** The measurements are computed from the 1001 points of the screen, so they are of what is displayed. The levels for the rise and fall times are the minimum and maximum of the screen: they need the signal to settle on the screen, as a scope's own "min/max" mode does. The phase of channel 2 against channel 1 is positive when channel 2 leads. The external trigger input is not built.

### 4.5 Ground rule

(As built: each channel has its input jack, `CH1`, and its clip, `CH1G`, which is an earthed jack like the supply's. The clip jacks, the generator's `GND` and the supply's `EARTH` are one conductor. The finding names the two points the earthed jacks are on without that tie.)

Channel grounds are tied to the chassis, and the function generator's shell is tied to the chassis. Placing the two clips on different nodes, or one clip on a node that is not the generator's return, is an electrical event the model reproduces (the clips short those two nodes through the chassis). The finding `SCOPE_GROUND_LOOP` names both nodes. The PSU is floating by default, so measuring a PSU-powered circuit with a grounded clip is safe unless another earthed instrument is also connected, in which case the loop is reproduced.

## 5. AC measurement with the multimeter

For `V~` and `A~` (built as the selector positions `V~`, `mA~` and `A~`, on the same sockets as the DC ones): when the bench's AC sources all share one frequency, the readings come from the AC steady-state solver (phasors) and are RMS of the solved phasor magnitude. When sources of different frequencies or non-sinusoidal waveforms are present, they come from a transient solve over an integer number of the longest period and the RMS of the sampled record. The meter states which method it used on its data panel. Real meters have a frequency range (about 40 Hz to 1 kHz specified); outside it the reading shows a warning rather than an unstated error.

## 6. Analog multimeter

Specified as a second front end on the same model (needle, mirrored scale, range switch, ohms zero adjustment). Its input is `20 kilohm per volt` on voltage ranges, which loads circuits much more than the digital meter. It is built after the digital meter has passed its acceptance tests, and is Phase 4b.

## 7. Instrument fault catalogue

| Code                               | Condition                                                                                                 | Where explained                                       |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `AMMETER_IN_PARALLEL`              | Current shunt across two points with a source or a low-impedance path between them                        | 2.4                                                   |
| `VOLTMETER_IN_SERIES`              | The meter's `R_in` carries the full branch current: meter is the only DC path between two parts of a loop | The reading is near zero and the finding explains why |
| `METER_JACK_MISMATCH`              | Selector and occupied jack disagree                                                                       | 2.4                                                   |
| `ENERGISED_RESISTANCE_MEASUREMENT` | Resistance, continuity or diode mode with an active source in the island                                  | 2.5                                                   |
| `FUSE_BLOWN`                       | Meter fuse opened                                                                                         | 2.4                                                   |
| `PSU_CURRENT_LIMIT`                | Constant-current mode in effect                                                                           | 1.5                                                   |
| `PSU_PROTECTION_TRIPPED`           | Optional overcurrent trip                                                                                 | 1.5                                                   |
| `SCOPE_GROUND_LOOP`                | Two earthed clips on different nodes                                                                      | 4.5                                                   |
| `PROBE_OPEN`                       | A probe tip not touching anything                                                                         | 2.7                                                   |
| `RANGE_EXCEEDED`                   | Reading above the selected range                                                                          | 2.2                                                   |

Every finding carries: code, severity, the vertices and parts involved (so the UI can highlight them), a plain explanation, the computed numbers that show the problem, and the correct action.

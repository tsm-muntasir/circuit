# Virtual instruments

Phase 5 of the engineering plan. Every instrument on the Virtual Lab bench measures through the simulation: it puts its own electrical model into the netlist, the engine solves the circuit, and the display shows a number read from that solution. Nothing on a display is typed in, scaled to look right, or taken from the circuit's description. This file lists, for each instrument, what it does, its accuracy, its resolution, its input impedance, its limits and the mistakes it warns about, and how each was checked against a calculation made without the bench.

The figures are those of a teaching-grade instrument of each kind, chosen by the author. They were not taken from a manufacturer's manual and they were not re-read from one for this release.

## 1. How an instrument gets its reading

1. `compile()` in `netlist.ts` builds the circuit from the parts, the wires and the instruments. Each instrument adds its own elements: a supply a source and a series resistance, a multimeter its input resistance and shunts, an analog voltmeter a resistor of range times sensitivity, an analog ammeter a shunt, a logic analyzer 1 megohm from each connected input to the chassis, an oscilloscope its probe's resistance and capacitance.
2. The islands of the circuit are solved by the engine's own solvers: the operating point for DC, the phasor solution (`solveAC`) for a sine of one frequency, and the transient solution on a time grid for anything that varies.
3. The display is read from the solution and rounded last, to what the last digit or the width of a pencil on the scale can say.

Because the meter is in the netlist, it loads the circuit as the real one does, and what it did to the circuit is part of its display: the burden voltage of an ammeter, the loading error of a voltmeter.

New in Phase 5, in `packages/lab-core/src/meters/`: `model.ts` (the figures), `compile.ts` (the elements), `analog.ts`, `lcr.ts`, `analyzer.ts` (the displays and their findings), `draw.ts` (the path of a timing diagram), `format.ts` (numbers with four digits and a prefix).

## 2. Instrument sheets

### 2.1 DC power supply (built before Phase 5, checked again)

| Item              | Figure                                                                                                                                  |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Voltage           | 0 to 30 V, set in steps of 10 mV                                                                                                        |
| Current limit     | 0 to 3 A, set in steps of 1 mA                                                                                                          |
| Modes             | CV (constant voltage) and CC (constant current), switched by the solution: the supply limits when the load asks for more than the limit |
| Output resistance | 10 mohm in CV; a 1 microsiemens shunt across a current source in CC                                                                     |
| Display           | Volts to 10 mV, amperes to 1 mA, with the mode; the settings (dimmed) when the output is off                                            |
| Output enable     | The output button; the posts are open when it is off                                                                                    |
| Overcurrent trip  | When enabled, the output is switched off at the limit and the display says PROT. Pressing the output again tries once more              |
| Terminals         | POS and NEG, floating: neither is the chassis                                                                                           |
| Warnings          | `PSU_CURRENT_LIMIT`, `PSU_PROTECTION_TRIPPED`, `SHORT_CIRCUIT`, `PSU_OUTPUT_BOUNDARY`                                                   |

### 2.2 Digital multimeter (built before Phase 5, checked again)

| Item            | Figure                                                                                                                                                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Functions       | DC V, AC V, DC mA, AC mA, DC A, AC A, resistance, continuity, diode test, off                                                                                                                                                        |
| Display         | 4000 counts. The last digit is 0.1 mV on 400 mV, 1 mV on 4 V, 10 mV on 40 V, 100 mV on 400 V, 1 V on 600 V; 1 uA, 10 uA and 100 uA on the mA ranges; 1 mA on 10 A; 0.1 ohm to 10 kohm on the ohms ranges                             |
| Ranges          | Auto (the smallest that holds the value) or fixed; OL above a fixed range                                                                                                                                                            |
| Input impedance | 10 megohm on every voltage range except 400 mV, where it is 1 gigaohm                                                                                                                                                                |
| Current shunts  | 1 ohm on the mA jack, 10 mohm on the 10 A jack. The burden voltage is I times the shunt, and is shown                                                                                                                                |
| Fuses           | 0.4 A on the mA jack, 10 A on the 10 A jack. A current over the rating opens the fuse, the circuit is solved again without the shunt, and the fuse stays open until it is replaced on the panel. Setting "damage" off keeps the fuse |
| Resistance      | A test current of 0.4 V over the range (1 mA on 400 ohm, 0.1 mA on 4 kohm...). Refused, and says so, if a source is switched on in the circuit                                                                                       |
| Continuity      | 1 mA; beeps at 50 ohm or less                                                                                                                                                                                                        |
| Diode test      | 2.8 V open circuit behind 2.2 kohm: about 1 mA through a silicon diode. Shows the forward drop, OL when reverse biased                                                                                                               |
| AC              | True RMS of the AC part. From the phasor solution when every AC source is a sine of one frequency, otherwise from a time solution over ten periods. Accuracy stated for 40 Hz to 1 kHz; outside it the meter says so                 |
| Accuracy        | DC: 0.5 % of the reading plus 2 counts. AC: 1 % plus 3 counts. Shown as the worst case when the bench setting "apply the stated accuracy" is on                                                                                      |
| Warnings        | `AMMETER_IN_PARALLEL`, `VOLTMETER_IN_SERIES`, `METER_JACK_MISMATCH`, `ENERGISED_RESISTANCE_MEASUREMENT`, `FUSE_BLOWN`, `RANGE_EXCEEDED`, `METER_FREQUENCY_RANGE`                                                                     |

The multimeter's rotary selector is the Function list in the properties; its COM, V/ohm, mA and 10 A jacks are the four sockets on its front.

### 2.3 Oscilloscope (built before Phase 5; persistence and the peak added)

| Item            | Figure                                                                                                                                                                                                                                                                             |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Channels        | Two, each with its own tip and ground clip. The clips are on the chassis                                                                                                                                                                                                           |
| Screen          | 10 by 8 divisions; 1000 samples across the screen (100 a division)                                                                                                                                                                                                                 |
| Time base       | 100 ns to 1 s a division in 1-2-5 steps. A time base or a frequency that needs more than 50 000 steps is refused, and the cause is shown                                                                                                                                           |
| Vertical        | 1 mV to 100 V a division in 1-2-5 steps; position of plus or minus 4 divisions                                                                                                                                                                                                     |
| Input           | 1 megohm and 15 pF with a 1x probe; 10 megohm and 12 pF with a 10x probe (the display is scaled by 10)                                                                                                                                                                             |
| Coupling        | DC, AC (a 10 nF capacitor in series: a corner of about 16 Hz into 1 megohm) or ground                                                                                                                                                                                              |
| Trigger         | Source, slope, level, and auto, normal or single mode; the trigger point is at the centre of the screen                                                                                                                                                                            |
| Measurements    | Maximum, minimum, **peak** (the larger of the two excursions from zero), peak to peak, mean, RMS, period, frequency, duty, rise and fall time; the phase of channel 2 against channel 1                                                                                            |
| Cursors         | Two vertical cursors on a chosen channel, with the time, the volts and the frequency of their spacing                                                                                                                                                                              |
| **Persistence** | Off, short (the 4 screens before this one stay drawn) or long (12). The bench is solved again only when something electrical changes, so the ghosts are the circuit as it was before each change: turning a knob leaves a trail. The trail starts again when the time base changes |
| Resolution      | The measurements are made on the 1001 points of the screen, so a frequency is good to the sample spacing over the number of periods on the screen (0.1 % or better for 5 periods or more)                                                                                          |
| Warnings        | `SCOPE_NO_GROUND`, `SCOPE_GROUND_LOOP`, `SCOPE_REFUSED`, `SCOPE_LIMITED_BY_SAMPLING`                                                                                                                                                                                               |

### 2.4 Function generator (built before Phase 5; selectable output impedance added)

| Item                 | Figure                                                                                                                                                                                                                                                   |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Waveforms            | Sine, square, triangle, sawtooth, pulse                                                                                                                                                                                                                  |
| Frequency            | 1 Hz to 5 MHz                                                                                                                                                                                                                                            |
| Amplitude, offset    | 0 to 5 V peak, minus 5 to plus 5 V offset                                                                                                                                                                                                                |
| Duty cycle           | 5 to 95 % for square and pulse                                                                                                                                                                                                                           |
| Output enable        | The output button; the output is open when it is off                                                                                                                                                                                                     |
| **Output impedance** | **50, 75 or 600 ohm** in series with the source. It forms a divider with whatever the output is connected to                                                                                                                                             |
| Load setting         | The amplitude is for a high impedance (the open circuit is the amplitude), or for 50 ohm (the open circuit is the amplitude times (Rout + 50) / 50). What the generator cannot make (an open circuit over 20 V peak) is limited, and the display says so |

### 2.5 Analog voltmeter (new)

A moving-coil meter with a pointer.

| Item                 | Figure                                                                                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Ranges               | 0.3, 1, 3, 10, 30, 100, 300 V full scale                                                                                                                     |
| Sensitivity          | 1 kohm per volt or 20 kohm per volt                                                                                                                          |
| **Input resistance** | Range times sensitivity: 200 kohm on 10 V at 20 kohm/V, 10 kohm on 10 V at 1 kohm/V. The meter is that resistor across its terminals, so the circuit sees it |
| Scale                | 50 divisions. A person reads the pointer to a fifth of a division: 0.04 V on a 10 V range                                                                    |
| Accuracy             | Class 2.5: the error can be 2.5 % of full scale anywhere on the scale (0.25 V on 10 V). Shown as the worst case when "apply the stated accuracy" is on       |
| Pointer stops        | At minus 4 % of the scale (against the pin) and at 120 %                                                                                                     |
| Displays             | The reading as text, the pointer position, the range, the input resistance, **what the circuit had without the meter and how far the meter moved it**        |
| Warnings             | `VOLTMETER_IN_SERIES`, `ANALOG_REVERSED`, `RANGE_EXCEEDED`                                                                                                   |

### 2.6 Analog ammeter (new)

| Item               | Figure                                                                                                      |
| ------------------ | ----------------------------------------------------------------------------------------------------------- |
| Ranges             | 100 uA, 1 mA, 10 mA, 100 mA, 1 A full scale                                                                 |
| **Resistance**     | 50 mV over the range: 500 ohm on 100 uA, 50 ohm on 1 mA, 5 ohm on 10 mA, 0.5 ohm on 100 mA, 0.05 ohm on 1 A |
| Burden voltage     | The current times that resistance, up to 50 mV at full scale. Shown                                         |
| Scale and accuracy | As for the voltmeter: 50 divisions, a fifth of a division, class 2.5                                        |
| Warnings           | `AMMETER_IN_PARALLEL`, `ANALOG_REVERSED`, `RANGE_EXCEEDED`                                                  |
| Not modelled       | A fuse, and damage to the movement from an overload. The pointer stops and the bench warns                  |

### 2.7 LCR meter (new)

| Item            | Figure                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Test signal     | 1 V RMS sine at 100 Hz, 1 kHz, 10 kHz or 100 kHz                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Measures        | Inductance, capacitance, resistance; automatic (a phase of 5 degrees or less from zero is R, ahead is L, behind is C) or chosen; the series or the parallel equivalent circuit                                                                                                                                                                                                                                                                                                         |
| Also shown      | The impedance and its phase, the dissipation factor D and the quality factor Q, and the range resistor                                                                                                                                                                                                                                                                                                                                                                                 |
| Resolution      | Four significant digits                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Accuracy        | 0.5 % of the reading for an impedance from 1 ohm to 1 megohm; 2 % outside. It shows nothing below 1 mohm (short) or above 100 megohm (OL)                                                                                                                                                                                                                                                                                                                                              |
| How it measures | The meter puts its 1 V behind a resistor (10 ohm to 100 kohm, chosen from a first solve so that the range suits the impedance) on the part, and reads the voltage across the part and the current through the resistor from the **phasor solution of the circuit**. Z is their ratio; L, C and R follow from Z by the formulas of the series or the parallel equivalent circuit. It is in the netlist only in the solve that measures with it, so it does not change any other reading |
| Warnings        | `LCR_ENERGISED` (the circuit has a source in it: nothing is measured), `LCR_OUT_OF_RANGE`                                                                                                                                                                                                                                                                                                                                                                                              |
| Not modelled    | A DC bias, the lead and fixture error and its nulling, and the part's own self-resonance beyond what its model has. A part with a junction is measured at zero bias, in its small-signal model                                                                                                                                                                                                                                                                                         |

Whatever else is connected between HI and LO is measured with the part: it measures the impedance of the network between its terminals, as a real meter does.

### 2.8 Logic probe and logic analyzer

The logic probe (built in Phase 4) is a part: an indicator with the thresholds of a logic family. The analyzer is new.

| Item        | Figure                                                                                                                                                                                                                                                                                                                  |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inputs      | 8, each 1 megohm to the chassis once the ground clip is on. Without the clip nothing is read, and the analyzer says so                                                                                                                                                                                                  |
| Thresholds  | Low 0.8 V and high 2.0 V, both settable. At or above high is H, at or below low is L, between is the level the input had (hysteresis) or X                                                                                                                                                                              |
| Timing mode | The islands the inputs are on are solved in time from switch-on. 1001 points across 10 divisions, a time base of 100 ns to 1 s. A trigger input and slope place the first chosen edge at the centre. Each input shows its edges, its frequency, its period and its duty from the exact times the thresholds are crossed |
| State mode  | The levels the circuit settled to. Each new state is added to a list of at most the last 64, without repeating the last. The list is kept by the page, not saved with the bench; Clear empties it                                                                                                                       |
| Word        | The inputs as one word, input 7 first, and as a number when every connected input is at a level                                                                                                                                                                                                                         |
| Warnings    | `LA_NO_GROUND`                                                                                                                                                                                                                                                                                                          |
| Limits      | A logic part on the bench has outputs that are levels and do not change in time, so a counter or a flip-flop does not count in the timing diagram: use the state mode to follow one from one solve to the next. No protocol decoding. The record is the solver's, not a sampling clock with a memory depth              |

## 3. Measurement correctness and the warnings

A warning is raised from the solution, never from the shape of the picture. Each is in the Connections panel with what to do, and in assessment mode the first ones are noted as mistakes of the student's once a supply or a generator is on.

| Mistake                                                         | How it is found                                                                                                                       | Code                                   |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| A voltmeter in series                                           | Its leads are on two nodes that each have only one other part on them, and they are different parts                                   | `VOLTMETER_IN_SERIES`                  |
| An ammeter in parallel                                          | The circuit is solved without the meter's shunt: the resistance between its leads is next to nothing, so the shunt is across a source | `AMMETER_IN_PARALLEL`                  |
| An ohmmeter on an energised circuit                             | A voltage or current source is in the island: the multimeter shows `----` and says why. Same for continuity and the diode test        | `ENERGISED_RESISTANCE_MEASUREMENT`     |
| An LCR meter on an energised circuit                            | A source other than the meter's own is in the island                                                                                  | `LCR_ENERGISED`                        |
| A multimeter lead in the wrong jack                             | The selector and the jacks in use do not go together                                                                                  | `METER_JACK_MISMATCH`                  |
| A fuse blown by too much current                                | The current in the shunt is over the rating: it opens, the circuit is solved again                                                    | `FUSE_BLOWN`                           |
| A reading over the range                                        | The solved value is past full scale of a fixed range (OL on the multimeter, the pointer on its stop on an analog meter)               | `RANGE_EXCEEDED`                       |
| An analog meter with its leads reversed                         | The solved value is negative: the pointer is against the pin                                                                          | `ANALOG_REVERSED`                      |
| An LCR meter outside its accurate band                          |                                                                                                                                       | Z                                      | outside 1 ohm to 1 megohm | `LCR_OUT_OF_RANGE` (information) |
| A logic analyzer with no ground clip                            | An input is connected and the ground jack is not                                                                                      | `LA_NO_GROUND`                         |
| A scope with no ground, or two grounds that make a loop         | The chassis is not on the circuit, or two earthed jacks reach it at different places                                                  | `SCOPE_NO_GROUND`, `SCOPE_GROUND_LOOP` |
| A meter used above or below the band its accuracy is stated for | An AC source in the island is outside 40 Hz to 1 kHz                                                                                  | `METER_FREQUENCY_RANGE`                |

## 4. What each instrument was checked against

The expected values are worked out by hand from the circuit (a divider, a series loop, the impedance of an inductor), not read from the bench. The tests are `packages/lab-core/src/simulate.test.ts` (AT-I), `scope.test.ts` (AT-S), `instruments.phase5.test.ts` and `meters/*.test.ts`.

| Instrument and circuit                                                | Calculation                                                                                      | Expected                           | Test                         |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------- | ---------------------------- |
| Supply, 5 V, limit 50 mA, 50 ohm                                      | I = 5 / 50 = 100 mA, over the limit, so CC: 50 mA, 50 mA times 50 ohm                            | 2.5 V, 50 mA                       | AT-I5                        |
| Multimeter, 10 V across 1 M and 1 M, meter across one                 | 1 M parallel 10 M = 0.9091 M; 10 times 0.9091 / (1 + 0.9091)                                     | 4.762 V                            | AT-I1                        |
| Multimeter, 5 V through 100 ohm                                       | 5 / (100 + 1 shunt + 0.01 output)                                                                | 49.50 mA                           | AT-I2                        |
| Multimeter, 1 kohm on the 4 kohm range                                | 0.1 mA, 0.1 V across it                                                                          | 1000 ohm                           | AT-I3                        |
| Multimeter, ohms with a supply on                                     | refused                                                                                          | `----`                             | AT-I4                        |
| Scope, 1 kHz sine of 2 V peak from the generator                      | Vpp = 4 V, RMS = 2 / sqrt 2                                                                      | 4 V, 1.414 V                       | AT-S2                        |
| Generator at 600 ohm into 1 kohm with the scope's 1 megohm            | load 999.001 ohm; Vpp = 2 times 999.001 / (999.001 + 600)                                        | 1.2495 V                           | `instruments.phase5.test.ts` |
| Generator at 75 ohm, same load                                        | 2 times 999.001 / (999.001 + 75)                                                                 | 1.8603 V                           | same                         |
| Generator 1 V peak with 0.5 V offset                                  | max 1.5 V, min -0.5 V, peak 1.5 V, Vpp 2 V                                                       | as written                         | same                         |
| Analog voltmeter, 20 kohm/V on 10 V, across 10 kohm of a 10 V divider | 10 kohm parallel 200 kohm = 9.524 kohm; 10 times 9.524 / (10 + 9.524)                            | 4.878 V (shown 4.88)               | `meters/analog.test.ts`      |
| The same with 1 kohm/V                                                | 10 kohm parallel 10 kohm = 5 kohm; 10 times 5 / 15                                               | 3.333 V (shown 3.32)               | same                         |
| Analog ammeter, 10 mA range (5 ohm), 10 V through 1 kohm              | 10 / (1000 + 5 + 0.01)                                                                           | 9.950 mA (shown 9.96)              | same                         |
| Analog ammeter, 1 mA range, same circuit                              | 10 / (1000 + 50 + 0.01) = 9.52 mA, over the range                                                | pointer on its stop                | same                         |
| LCR, 1 kohm                                                           | R                                                                                                | 1.000 kohm                         | `meters/lcr.test.ts`         |
| LCR, 10 mH at 1 kHz                                                   | Z = j 2 pi 1000 times 0.01 = j 62.83 ohm; L = X / omega                                          | 10.00 mH, 90 degrees               | same                         |
| LCR, 100 nF at 1 kHz and at 10 kHz                                    | Z = -j / (omega C) = -j 1591.5 ohm (159.15 at 10 kHz)                                            | 100.0 nF                           | same                         |
| LCR, 100 ohm in series with 10 mH                                     | Z = 100 + j 62.83; phase = atan(0.6283) = 32.14 degrees; Q = 0.6283; Lp = Ls (1 + 1 / Q squared) | 10 mH, 32.142 degrees, Lp 35.33 mH | same                         |
| Logic analyzer, 0 to 5 V square wave at 1 kHz, 50 %                   | f = 1000 Hz, T = 1 ms, duty = 50 %                                                               | as written                         | `meters/analyzer.test.ts`    |
| Logic analyzer, 25 % duty                                             | duty                                                                                             | 25 %                               | same                         |
| Logic analyzer input, 1 M over 1 M divider from 5 V                   | 5 times (1 M parallel 1 M) / (1 M + 500 k): the analyzer's own 1 megohm loads it                 | 1.667 V                            | same                         |

## 5. Tests

| Suite                                 | New in Phase 5 | What it covers                                                                                                                           |
| ------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `meters/analog.test.ts`               | 17             | input resistance, loading, pointer and its stops, reversed and over-range, series and parallel misuse, accuracy applied, idle            |
| `meters/lcr.test.ts`                  | 14             | R, L, C against closed forms at two frequencies, series and parallel equivalents, forced function, energised, open, short, bands, format |
| `meters/analyzer.test.ts`             | 17             | frequency, period and duty of a square wave, trigger at the centre, time base, refusal, no ground, state mode, history, thresholds, path |
| `instruments.phase5.test.ts`          | 13             | output impedance as a divider, the 20 V limit, peak, persistence                                                                         |
| web `virtual-lab.test.tsx`            | 11             | the controls and the readouts as text, the fronts drawn from the solution, the library entries, persistence and the analyzer history     |
| e2e `virtual-lab-instruments.spec.ts` | see section 7  | each instrument in a real circuit in a browser, with screenshots                                                                         |

## 6. Known limitations

1. **The figures are the author's.** The ranges, accuracies and impedances were chosen for a teaching bench and were not checked against a manufacturer's manual.
2. **No time in the logic parts.** A counter or flip-flop does not count in the timing diagram. The state mode follows one from solve to solve, which is a change of the circuit, not a clock.
3. **The state list is the page's.** It is not saved with the bench and is lost when the page is reloaded.
4. **The pointer has no inertia.** It is at the reading at once. There is no parallax and no friction.
5. **No damage to analog meters.** An overload makes the pointer stop and the bench warn; no movement is burnt and there is no fuse.
6. **No AC ranges on the analog meters.** Use the multimeter or the scope.
7. **The LCR meter has no DC bias** and measures a nonlinear part at zero bias. It measures everything between HI and LO, not only the part on a particular pin.
8. **Persistence is the bench's, not a phosphor's.** It keeps the screens of earlier solutions, so it shows the trail of what was changed and not the jitter of a noisy signal, which the bench does not have.
9. **A generator asked for more than it can make is limited** to 20 V peak open circuit.
10. **Edge times are good to one step of the time grid** (a hundredth of a division, or a two-hundredth of the period of the fastest source). A source with a fast edge into a pin with the scope's 15 pF is smeared over that step, and the two thresholds of the analyzer then see a duty cycle up to about 0.5 percentage points from the source's (50.2 % for a 50 % square wave in the browser demonstration).
11. **The browser spec runs on Chromium only**, as the workflow and library specs do (the Playwright config sends `virtual-lab.spec.ts`, `virtual-lab-experiments.spec.ts`, `flows`, `journeys` and `accessibility` to Firefox and WebKit). No browser was run during development: the pictures and controls were tested with jsdom, and in CI with Chromium; section 7 has the result.

## 7. Results

CI on `feature/foundation-and-designer`, run 52939933087, commit `b67ffd1` (the last code change; later commits are documents): `verify` and `docker` both green.

| Suite           | Phase 4 (`028f212`)            | Phase 5                           |
| --------------- | ------------------------------ | --------------------------------- |
| circuit-engine  | 594                            | 594                               |
| lab-core        | 803                            | 871                               |
| lab-experiments | 146                            | 146                               |
| calculators     | 107                            | 107                               |
| content         | 28                             | 28                                |
| schemas         | 75                             | 75                                |
| api             | 324                            | 324                               |
| web             | 569                            | 582                               |
| browser         | 260 passed, 2 skipped, 1 flaky | 270 passed, 2 skipped, none flaky |

The 68 new lab-core tests are 17 (analog meters), 14 (LCR), 17 (analyzer, with the path of a timing diagram), 13 (generator impedance, peak, persistence) and 7 (the benches of the browser spec). The 13 new web tests are the 11 of the instruments of Phase 5 and the two checks that the new panel files (`MeterControls.tsx`, `AnalyzerScreen.tsx`) have no text written in them. The nine new browser tests are in `virtual-lab-instruments.spec.ts` (two tests at both the desktop and the tablet size, five at the desktop size). The browser count rises by ten because the WebKit test that was flaky in Phase 4 passed at its first try this time; it was not changed.

What went wrong on the way:

1. **Number format.** The first web and browser expectations were written with `1.000 kHz`; the shared `formatValue` drops trailing zeros (`1 kHz`, `1 ms`, `200 kΩ`), which broke one web test and one browser test. The expectations now follow the formatter.
2. **An ambiguous label.** In the browser spec `getByLabel(/^Amplitude/)` matched the generator's "Amplitude is for" list as well as its amplitude field. The spec now asks for the text box.
3. **A ground loop in a demonstration.** The first analyzer bench put the analyzer's ground clip and the scope's on different columns, and the bench said so (`SCOPE_GROUND_LOOP`). The benches now use one column, and the test of the benches fails if a bench has a finding it should not have.
4. **A grid that followed a probe capacitance.** The analyzer planned its time grid from every time constant in the circuit, including the 15 pF of a scope on the same wire, and refused the screen. It now ignores instrument capacitances as the scope does for its own. The duty cycle it reads then has the 0.2 percentage points of error described in limitation 10.
5. **A web test at its time limit.** `says what is wrong with a wire request` has taken longer with every phase (3.4 s, 14.8 s, 18.4 s, 19.1 s at the end of Phase 4) because each query searches the whole page, and the library now has 76 entries. It timed out at 20 s twice. The limit for that test file is now 60 s. The cause (queries that are not scoped to the panel they are about) is not fixed.

The reading each browser test expects is written in the spec's header and in section 4, worked out from the circuit.

## 8. Commands

```
pnpm --filter @eee/lab-core test            # the lab-core suite, including meters/
pnpm --filter @eee/web test                 # the web suite
pnpm --filter @eee/e2e test virtual-lab-instruments   # the browser spec
```

## Phase 6 additions

- **Mains supply** (`mains`, jacks L and N): 230 V or 120 V RMS at 50 or 60 Hz, a sine behind 0.5 ohm, closing at the peak. It is isolated: neither jack is the chassis. In a DC solve it is a 0 V source. Use it through a transformer.
- **Scope, `Circuit at the start`**: `steady` (the default) starts a circuit with a source that varies and a part with memory from its steady state; `switch-on` draws its switch-on. A multimeter on DC volts or DC current in a circuit with a rectifier reads the mean of the output from a time solve, and on AC volts the RMS of the AC part.
- **Transformer with a centre tap** (`transformer-ct`: P1, P2, S1, CT, S2) in the component library, next to the transformer, with the figures of `components/defs.ts` (ratio 19.2, 20 H, coupling 0.995, 60 ohm, 3 ohm in each half). It cannot be put in a breadboard: it is joined with leads.

## Phase 7 additions

- The scope starts from the settled state with the capacitors at their bias voltages (see `SIMULATION_ENGINE.md`), so an amplifier with coupling capacitors reads its gain at once. A signal of a few millivolts on a DC level needs the volts per division set to match and the channel AC coupled, as on a real scope.
- The frequency-response tab (`lab-core/src/response.ts`) sweeps the generator through the AC solve and gives gain, phase, -3 dB frequencies, bandwidth and gain-bandwidth product. See [`ANALOG_LAB.md`](ANALOG_LAB.md) section 8.
- The multimeter's loading (10 megohm, 1 gigaohm on the 400 mV range) and the scope's (1 megohm, 15 pF) are part of what the analog experiments measure.

## Phase 8 additions

- **Logic analyzer in time.** An input on a net that a logic pin is on is read from the event-driven simulation of the logic: a counter counts, and the outputs follow the clock by the delays of the parts. The instants of the edges are kept (`riseTimes`, `fallTimes`) and a task can read the delay between two of them. An input on any other net is solved in time as before. The state mode is the settled levels, as before.
- **Clock generator.** The clock source part is the clock: its manual level is what the bench settles with, and its frequency and duty are what the timing runs. A function generator on a square or pulse wave of 0 to 5 V is a clock too.
- **Timing diagram.** A tab of the bench: the signals in time, two cursors, the violations of set-up, hold and pulse width. See `DIGITAL_LAB.md` section 7.

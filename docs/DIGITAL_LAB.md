# Digital electronics and logic simulation laboratory

Phase 8 of the engineering plan. The Virtual Lab has an event-driven simulator for digital logic with the delays, set-up and hold times of its parts, a library of cells that defines each logic IC once for the bench and for the simulator, a logic analyzer and a timing diagram that read the logic in time, and eight new experiments that read truth tables and timing from the analyzer against tables and arithmetic written in the experiment, not against the simulator.

## 1. What was built

| Part                   | Where                                            | What                                                                                                                                                                                                              |
| ---------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Event-driven kernel    | `lab-core/src/digital/kernel.ts`                 | Nets, drivers, processes and a queue of events in picoseconds; delta cycles; inertial delays; resolution of drivers; clock and pattern sources; a guard on loops that never rest. Section 2.                      |
| Cells                  | `digital/cells.ts`, `instance.ts`, `legacy.ts`   | Twelve ICs new in this phase, and the older gates, flip-flop, counter, shift register and decoders as cells of the same kind, each with the delays and the set-up and hold times of its data sheet. Section 3.    |
| The bench in time      | `digital/bench.ts`                               | `digitalStudy(doc)`: the logic parts of the bench, its clocks and the levels its switches give, run in the kernel from the state the parts hold. Section 4.                                                       |
| Circuits of gates      | `digital/circuits.ts`                            | Half and full adder, half and full subtractor, SR latch of NOR and of NAND gates, D latch, master-slave flip-flop, multiplexer, decoder, and NOT, AND and OR of NAND gates only and of NOR gates only. Section 5. |
| Logic analyzer in time | `meters/analyzer.ts`                             | An input on a net of the logic reads the simulation, with the clock and the delays, instead of the analog solve that holds a logic output at its settled level.                                                   |
| Long gate chains       | `simulate.ts` (`propagateLogic`)                 | A chain of logic parts settles without a solve of the circuit for each gate: 400 inverters settle, where 60 were the limit. Section 8.                                                                            |
| Experiment readings    | `lab-experiments` `digitalFns.ts`, `progress.ts` | Two kinds of reading of the analyzer, `word` and `timing`, and the truth tables and arithmetic that the expected values are written in. Section 6.                                                                |
| Timing diagram         | web `TimingPanel.tsx`, `timingGeometry.ts`       | A tab of the bottom panel: the signals as lanes, two cursors, a group read as a number, the violations, what the parts remember. Section 7.                                                                       |
| Library                | `library/data.ts`                                | An entry with the pinout and the model of each new IC.                                                                                                                                                            |

## 2. The event-driven kernel

Time is a whole number of picoseconds, so that a delay of 12 ns added to one of 12 ns is exactly 24 ns. A level is 0, 1, X (unknown, or two drivers in conflict) or Z (nothing drives it). Every change of a driver is an event at a time. All the events at one instant are applied together; the nets that changed wake the processes that read them; each process looks at its nets and schedules its outputs, at the same instant (the next delta cycle) or later. The instant is finished when no event is left at it. Nothing in this depends on the length of a chain: a chain of 20 000 inverters settles in 20 000 delta cycles in one run (`kernel.test.ts`), and a chain of 5 000 gates of 2 ns carries an edge through in 10 010 ns.

- **Inertial delay.** A process that changes its mind about an output before the first change has reached it cancels the first: a pulse shorter than the delay does not get through a gate (10 ns into a 14 ns buffer gives nothing, 20 ns gives a pulse).
- **Loops.** A combinational network without a loop settles in at most as many delta cycles as it has processes, so an instant that takes more than twice that (and a hundred) is an oscillation. It is reported with the nets that were still changing, which are made unknown, and the run goes on. A ring with delay in it oscillates, with a period of twice the sum of its delays (`kernel.test.ts`, three gates of 10 ns: 60 ns). A latch whose two gates are released at the same instant and have the same delay oscillates for ever, as the equal gates of the race do; with unequal delays it settles.
- **Unknown stays unknown.** A ring of gates that starts unknown stays unknown: three-valued logic does not invent a level.
- **Flip-flops sample before the instant.** A process reads the level a net had before any change at the instant (`sample`), so a data input that changes at the instant of the clock edge is read as it was, as in hardware with equal delays, and a counter whose outputs feed the next stage's data at the same edge counts correctly.
- **Limits.** The run stops at 5 000 000 events and says it was truncated.

## 3. The cells

A cell is what one package of logic is: its pins, what it remembers, its outputs for what it remembers and what it reads, what a clock edge does, and how long each takes. It is a pure description, and has one definition: the bench runs it without delays to find the state a circuit settles to (`logic.ts`, kind `cell`), and the kernel runs it with them. What a part remembers is a list of small whole numbers packed into one, which is the `state` kept with the part and saved with the bench; a stored bit is 0, 1 or 2 (unknown). The older parts keep the encoding they had, so benches saved before the phase load as they were.

| Device                             | Package | Kind                                                                                    | Clock to output (ns)                   | Set-up / hold (ns) | In the library |
| ---------------------------------- | ------- | --------------------------------------------------------------------------------------- | -------------------------------------- | ------------------ | -------------- |
| 7400, 7402, 7404, 7408, 7432, 7486 | 14      | gates                                                                                   | 8 to 14                                | -                  | before         |
| 74266                              | 14      | quad XNOR                                                                               | 12 / 10                                | -                  | new            |
| 7474                               | 14      | 2 × D flip-flop, rising                                                                 | 13 / 25                                | 20 / 5             | before         |
| 7476                               | 16      | 2 × JK flip-flop, falling, preset and clear                                             | 16 / 24                                | 20 / 0             | new            |
| 7493                               | 14      | ripple counter                                                                          | QA 12/14, QB 14/18, QC 28/32, QD 40/45 | -                  | before         |
| 7490                               | 14      | decade counter                                                                          | as the 7493                            | -                  | new            |
| 74161, 74163                       | 16      | synchronous 4-bit counter, load, clear async or sync                                    | 14 / 18                                | 20 / 0             | new            |
| 74193                              | 16      | up and down counter, load and clear async                                               | 26 / 24                                | -                  | new            |
| 74175                              | 16      | 4 × D register, clear                                                                   | 20 / 25                                | 20 / 5             | new            |
| 74164                              | 14      | 8-bit serial in, parallel out shift register                                            | 21 / 27                                | 20 / 5             | before         |
| 74194                              | 16      | 4-bit universal shift register: hold, left, right, load; also ring and Johnson counters | 14 / 19                                | 20 / 0             | new            |
| 7483                               | 16      | 4-bit full adder                                                                        | 24                                     | -                  | new            |
| 7485                               | 16      | 4-bit magnitude comparator with cascade inputs                                          | 23                                     | -                  | new            |
| 7447                               | 16      | BCD to seven-segment decoder, active-low outputs                                        | 25                                     | -                  | new            |
| BIN2BCD                            | 16      | 6-bit binary to BCD (teaching part, shift and add 3)                                    | 30                                     | -                  | new            |
| 74138, 74139, 74148, 74151, 74153  | 16      | decoders, encoder, multiplexers                                                         | 18                                     | -                  | before         |

The delays are the typical figures of the data sheets of the Texas Instruments SN74LS series as the author knows them: they were entered from memory and not re-read from the sheets. A ripple counter is not a counter that changes all its bits at once: in time its outputs change one after the other, with the delays above, so a count that changes many bits passes through other counts (0111 to 1000 goes through 0110, 0100 and 0000, at 14, 32 and 46 ns after the clock fall; `timing.test.ts`).

**Set-up, hold and pulse width.** At an active clock edge each data pin of a part is looked at: if it changed less than the set-up time before the edge, or changes less than the hold time after it, the part is told to have a violation, what it remembers becomes unknown and the violation is listed with its time. A clock pulse narrower than the least a part takes is listed. A violation that is followed by an edge with steady data is forgotten: the next edge makes the output known.

## 4. The bench in time

`digitalStudy(doc)` settles the bench as it always is, which gives the supply of each logic part (a part with none drives nothing; one outside 4.5 to 5.5 V drives unknown levels), the levels that switches and tied pins put on the inputs, and what each part remembers. It then puts the logic parts in the kernel, each with the number it remembers, and runs for eight periods of the slowest clock (or what the caller asks). A net that no logic output drives is a source: a clock source part, or a function generator on a square or pulse wave of 0 to 5 V, is a clock; any other is held at the level the settled bench gave it. The result is the level of every net a logic pin is on, from time zero, as a list of changes, with the violations, the oscillation if there was one and what each part remembers at the end.

The **logic analyzer** reads it. An input on a net of the logic is read from the simulation (with the delays, the clock, and the exact instants of the edges, kept in `riseTimes` and `fallTimes`); an input on any other net is solved in time as before. A 1 MHz clock on a 74161 gives QA at 500 kHz, QB at 250 kHz and QC at 125 kHz, and QA rises 14 to 18 ns after the clock (`analyzer.test.ts`). The state mode, which shows the levels the bench settled to, is unchanged.

The manual clock. A clock source has a manual level, which the bench uses, and a frequency, which the timing uses: stepping the level by hand gives edges to the settled bench, and a clock of a frequency runs in the timing. They are two views of one part, and agree on the state the run starts from, not on how long it has run.

## 5. Circuits of gates

`circuits.ts` builds in the kernel the circuits that the experiments build in the breadboard, and the tests run them against truth tables and arithmetic: the half adder against the low and high bit of A + B; the full adder over all eight rows and four in a row over every pair of four-bit numbers; the half and full subtractors against A - B - Bin; the multiplexer and the decoder; NOT, AND and OR of NAND gates only and of NOR gates only. The latches are run in time: the NOR latch is set, held, cleared and held; both inputs high drives both outputs low; releasing both at once with equal gates is a race that never settles; the NAND latch has active-low inputs and both low is the forbidden state; the D latch follows D while it is open and holds what D was when it closed; two D latches make an edge-triggered flip-flop that takes D at the rise and ignores it when the clock is high or low (`circuits.test.ts`, 14).

## 6. The experiments

Ten are in the group "Digital", with eight new. They read a logic analyzer: either the levels of up to eight inputs as one whole number (input n is the bit of weight 2^n, high is 1), or the frequency, period or duty of an input, or the delay from an edge of one input to an edge of another. A reading is accepted only when each input of the analyzer is on the point the task names and the ground clip on the ground. The expected value is written in `digitalFns.ts` in sums, products and shifts: a gate by its arithmetic, a full adder as the sum of its three inputs, a multiplexer as a bit of a pattern, a decoder as 255 less a power of two, the segments of a digit from the table of any seven-segment display, a JK flip-flop by its equation, a shift register as the data in order, a counter modulo a power of two. The delays are from a table of the data sheets in the same file. Nothing of the cells or the kernel is called.

| #   | Experiment                                            | Measured                                                                                                                               | Parts                         |
| --- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| 1   | Logic gates: truth tables and propagation delay (new) | The outputs of AND, OR, XOR, XNOR and NOT on four input pairs; the frequency of a gate with a clock; the rise and fall delay of a gate | 7408, 7432, 7486, 74266, 7404 |
| 2   | NAND and NOR as universal gates (new)                 | NOT and AND from NAND gates, NOT and OR from NOR gates, on four input pairs                                                            | 7400, 7402                    |
| 3   | A half adder from two gates (before)                  | Sum and carry by multimeter on four rows                                                                                               | 7486, 7408                    |
| 4   | A full adder from five gates (new)                    | The word of the carry and the sum for all eight rows: it is A + B + Cin                                                                | 7486, 7408, 7432              |
| 5   | A four-line multiplexer (new)                         | The output at the four addresses                                                                                                       | 74153                         |
| 6   | A three-to-eight line decoder and demultiplexer (new) | The eight outputs at the eight addresses; the enable as the data of a demultiplexer                                                    | 74138                         |
| 7   | A seven-segment display and its decoder (new)         | The seven segment outputs for each digit 0 to 9, on a common-anode display                                                             | 7447, display                 |
| 8   | The JK flip-flop: operation and timing (new)          | Preset, clear, set, hold, reset, toggle from 0 and from 1 across clock pulses; the divide by two; the clock to output delay            | 7476                          |
| 9   | An eight-bit shift register (new)                     | The register after 1, 2 and 4 pulses of the data 1, 0, 1, 1, after 4 more, and cleared                                                 | 74164                         |
| 10  | A four-bit binary counter (before)                    | The four outputs by multimeter after 5 and 10 pulses                                                                                   | 7493                          |

### Validation of the new experiments

The reading is the simulated bench's, the closed form is evaluated in the test from the setting of the bench, and the tolerance is what the experiment accepts. Every word is exact: the tolerance is nothing.

#### Logic gates: truth tables and propagation delay

| Reading                                                                   | Simulated | Closed form | Error  | Tolerance |
| ------------------------------------------------------------------------- | --------- | ----------- | ------ | --------- |
| The outputs of the five gates with A = 0 and B = 0, as one number         | 24        | 24          | 0.00 % | 0         |
| The outputs of the five gates with A = 0 and B = 1, as one number         | 22        | 22          | 0.00 % | 0         |
| The outputs of the five gates with A = 1 and B = 0, as one number         | 6         | 6           | 0.00 % | 0         |
| The outputs of the five gates with A = 1 and B = 1, as one number         | 11        | 11          | 0.00 % | 0         |
| Frequency at the output of the AND gate with B = 1 and A a clock of 1 MHz | 1 MHz     | 1 MHz       | 0.00 % | 1 %       |
| Time from a rise of A to the rise of the AND output (propagation delay)   | 8 ns      | 8 ns        | 0.00 % | 2e-9      |
| Time from a fall of A to the fall of the AND output                       | 10 ns     | 10 ns       | 0.00 % | 2e-9      |

#### NAND and NOR as universal gates

| Reading                                                                                     | Simulated | Closed form | Error  | Tolerance |
| ------------------------------------------------------------------------------------------- | --------- | ----------- | ------ | --------- |
| NOT and AND from NAND gates, NOT and OR from NOR gates, with A = 0 and B = 0, as one number | 5         | 5           | 0.00 % | 0         |
| NOT and AND from NAND gates, NOT and OR from NOR gates, with A = 0 and B = 1, as one number | 13        | 13          | 0.00 % | 0         |
| NOT and AND from NAND gates, NOT and OR from NOR gates, with A = 1 and B = 0, as one number | 8         | 8           | 0.00 % | 0         |
| NOT and AND from NAND gates, NOT and OR from NOR gates, with A = 1 and B = 1, as one number | 10        | 10          | 0.00 % | 0         |

#### A full adder from five gates

| Reading                                                                 | Simulated | Closed form | Error  | Tolerance |
| ----------------------------------------------------------------------- | --------- | ----------- | ------ | --------- |
| Carry out and sum (as the number Cout, S) with A = 0, B = 0 and Cin = 0 | 0         | 0           | 0.00 % | 0         |
| Carry out and sum (as the number Cout, S) with A = 1, B = 0 and Cin = 0 | 1         | 1           | 0.00 % | 0         |
| Carry out and sum (as the number Cout, S) with A = 0, B = 1 and Cin = 0 | 1         | 1           | 0.00 % | 0         |
| Carry out and sum (as the number Cout, S) with A = 1, B = 1 and Cin = 0 | 2         | 2           | 0.00 % | 0         |
| Carry out and sum (as the number Cout, S) with A = 0, B = 0 and Cin = 1 | 1         | 1           | 0.00 % | 0         |
| Carry out and sum (as the number Cout, S) with A = 1, B = 0 and Cin = 1 | 2         | 2           | 0.00 % | 0         |
| Carry out and sum (as the number Cout, S) with A = 0, B = 1 and Cin = 1 | 2         | 2           | 0.00 % | 0         |
| Carry out and sum (as the number Cout, S) with A = 1, B = 1 and Cin = 1 | 3         | 3           | 0.00 % | 0         |

#### A four-line multiplexer

| Reading                                               | Simulated | Closed form | Error  | Tolerance |
| ----------------------------------------------------- | --------- | ----------- | ------ | --------- |
| Output of the multiplexer at address 0 (B = 0, A = 0) | 1         | 1           | 0.00 % | 0         |
| Output of the multiplexer at address 1 (B = 0, A = 1) | 0         | 0           | 0.00 % | 0         |
| Output of the multiplexer at address 2 (B = 1, A = 0) | 1         | 1           | 0.00 % | 0         |
| Output of the multiplexer at address 3 (B = 1, A = 1) | 1         | 1           | 0.00 % | 0         |

#### A three-to-eight line decoder and demultiplexer

| Reading                                                                      | Simulated | Closed form | Error  | Tolerance |
| ---------------------------------------------------------------------------- | --------- | ----------- | ------ | --------- |
| The eight outputs, as one number, with the address 0 and the decoder enabled | 254       | 254         | 0.00 % | 0         |
| The eight outputs, as one number, with the address 1 and the decoder enabled | 253       | 253         | 0.00 % | 0         |
| The eight outputs, as one number, with the address 2 and the decoder enabled | 251       | 251         | 0.00 % | 0         |
| The eight outputs, as one number, with the address 3 and the decoder enabled | 247       | 247         | 0.00 % | 0         |
| The eight outputs, as one number, with the address 4 and the decoder enabled | 239       | 239         | 0.00 % | 0         |
| The eight outputs, as one number, with the address 5 and the decoder enabled | 223       | 223         | 0.00 % | 0         |
| The eight outputs, as one number, with the address 6 and the decoder enabled | 191       | 191         | 0.00 % | 0         |
| The eight outputs, as one number, with the address 7 and the decoder enabled | 127       | 127         | 0.00 % | 0         |
| The eight outputs with the address 5 and the data 1 on G2A (a demultiplexer) | 255       | 255         | 0.00 % | 0         |
| The eight outputs with the address 5 and the data 0 on G2A                   | 223       | 223         | 0.00 % | 0         |

#### A seven-segment display and its decoder

| Reading                                                                 | Simulated | Closed form | Error  | Tolerance |
| ----------------------------------------------------------------------- | --------- | ----------- | ------ | --------- |
| The seven outputs a to g, as one number, with the digit 0 on the inputs | 64        | 64          | 0.00 % | 0         |
| The seven outputs a to g, as one number, with the digit 1 on the inputs | 121       | 121         | 0.00 % | 0         |
| The seven outputs a to g, as one number, with the digit 2 on the inputs | 36        | 36          | 0.00 % | 0         |
| The seven outputs a to g, as one number, with the digit 3 on the inputs | 48        | 48          | 0.00 % | 0         |
| The seven outputs a to g, as one number, with the digit 4 on the inputs | 25        | 25          | 0.00 % | 0         |
| The seven outputs a to g, as one number, with the digit 5 on the inputs | 18        | 18          | 0.00 % | 0         |
| The seven outputs a to g, as one number, with the digit 6 on the inputs | 2         | 2           | 0.00 % | 0         |
| The seven outputs a to g, as one number, with the digit 7 on the inputs | 120       | 120         | 0.00 % | 0         |
| The seven outputs a to g, as one number, with the digit 8 on the inputs | 0         | 0           | 0.00 % | 0         |
| The seven outputs a to g, as one number, with the digit 9 on the inputs | 16        | 16          | 0.00 % | 0         |

#### The JK flip-flop: operation and timing

| Reading                                                                               | Simulated | Closed form | Error  | Tolerance |
| ------------------------------------------------------------------------------------- | --------- | ----------- | ------ | --------- |
| Q and Q-bar as one number with PRE held low, with no clock                            | 1         | 1           | 0.00 % | 0         |
| Q and Q-bar as one number with CLR held low, with no clock                            | 2         | 2           | 0.00 % | 0         |
| Q and Q-bar after a clock pulse with J = 1 and K = 0, Q having been 0 (set)           | 1         | 1           | 0.00 % | 0         |
| Q and Q-bar after a clock pulse with J = 0 and K = 0, Q having been 1 (hold)          | 1         | 1           | 0.00 % | 0         |
| Q and Q-bar after a clock pulse with J = 0 and K = 1, Q having been 1 (reset)         | 2         | 2           | 0.00 % | 0         |
| Q and Q-bar after a clock pulse with J = 1 and K = 1, Q having been 0 (toggle from 0) | 1         | 1           | 0.00 % | 0         |
| Q and Q-bar after a clock pulse with J = 1 and K = 1, Q having been 1 (toggle from 1) | 2         | 2           | 0.00 % | 0         |
| Frequency of Q with J = K = 1 and a clock of 1 kHz                                    | 500 Hz    | 500 Hz      | 0.00 % | 1 %       |
| Time from a fall of the clock to the rise of Q (clock to output delay)                | 16 ns     | 16 ns       | 0.00 % | 2e-9      |

#### An eight-bit shift register

| Reading                                                                                  | Simulated | Closed form | Error  | Tolerance |
| ---------------------------------------------------------------------------------------- | --------- | ----------- | ------ | --------- |
| The eight outputs, as one number, after 1 clock pulse of the data 1, 0, 1, 1             | 1         | 1           | 0.00 % | 0         |
| The eight outputs, as one number, after 2 clock pulses of the data 1, 0, 1, 1            | 2         | 2           | 0.00 % | 0         |
| The eight outputs, as one number, after 4 clock pulses of the data 1, 0, 1, 1            | 11        | 11          | 0.00 % | 0         |
| The eight outputs after four more pulses with the data 0: the word has moved four places | 176       | 176         | 0.00 % | 0         |
| The eight outputs with the clear held low                                                | 0         | 0           | 0.00 % | 0         |

## 7. The timing diagram

A tab of the bottom panel, **Timing diagram**: each signal is a lane of the level in time, drawn from the changes the simulation made, with unknown shown as a band. Two cursors (click a trace, or type the times, which a keyboard can) give the time between them and the frequency of a signal with that period, and the outputs at cursor A are read as a number. The time shown can be set or left to the clocks; "ideal parts" runs the same circuit with no delays and no set-up or hold times. The violations of the run are listed with their times, and what each part remembers at the end is given as the number that is saved with it. The page tests are in `TimingPanel.test.tsx` and `timingGeometry.test.ts`.

## 8. Chains of gates on the bench

The settle of the bench solves the circuit, lets every logic part move one step, and solves again, up to 60 times. A chain of gates then settled one gate a pass, and one of more than 60 gates did not settle. The nodes that only logic touches (an output into inputs and nothing else) have the level their driver drives, so what the parts do over them can be carried to rest without a solve: `propagateLogic` does that, a step for every part at once as a pass would, and if a state comes round again (a latch let go by both inputs at once, a ring of inverters) it gives it up and the passes deal with it as before. 18 inverters settle in 2 passes, 85 in 3 and 400 in 2 (`digital.test.ts`); a ring of three still does not settle.

## 9. Tests

| File                                                        | What                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `digital/kernel.test.ts` (10)                               | Delay, inertia, chains of 20 000 and 5 000, a ring with and without delay, the NOR latch, clocks, resolution.                                                                                                                                                                                                                                                                         |
| `digital/cells.test.ts` (47)                                | Every gate against its truth table; the 7474, 7476, 74175, 74194 (shifts, ring, Johnson), 74161, 74163, 74193, 7490, 7493 against their function tables and counts; the 7483 against addition for all 512 inputs, the 7485 against comparison for all 256 pairs, the converter against division by ten for all 64 numbers, the 7447 against the segment table; the packing of memory. |
| `digital/timing.test.ts` (13)                               | The delays of the data sheet added up by hand: 13 and 25 ns, 16 ns on the falling edge; set-up and hold violations and where they are not; the ripple of a 7493; the synchronous 74161; state kept and restored.                                                                                                                                                                      |
| `digital/legacy.test.ts` (15)                               | The cells of the older parts against `logic.ts` itself, for 3 000 random steps each, clock edges included.                                                                                                                                                                                                                                                                            |
| `digital/bench.test.ts` (7), `digital/analyzer.test.ts` (3) | The bench in time: a 7474 as a divider, the saved state, a violation from the bench, a 74161 stepped by hand and in time; the analyzer on a counter.                                                                                                                                                                                                                                  |
| `digital/circuits.test.ts` (14)                             | Section 5.                                                                                                                                                                                                                                                                                                                                                                            |
| `digital/state.test.ts` (3)                                 | A counter keeps its count across clock transitions, saves it as JSON, and counts on from it; the run in time starts from it; a shift register keeps its bits.                                                                                                                                                                                                                         |
| `digital.test.ts`                                           | Chains of 18, 85 and 400 gates; a ring still does not settle.                                                                                                                                                                                                                                                                                                                         |
| `lab-experiments` `contract.test.ts`                        | Each of the 42 experiments finished by its scripted solution; the names of the leads, tasks and functions.                                                                                                                                                                                                                                                                            |
| web `TimingPanel.test.tsx`, `timingGeometry.test.ts`        | The tab and its geometry.                                                                                                                                                                                                                                                                                                                                                             |
| `e2e/tests/virtual-lab-experiments.spec.ts`                 | Every experiment, the eight new ones included, built through the page.                                                                                                                                                                                                                                                                                                                |

## 10. Limits

- The timing sees the nets that logic pins are on. A logic input that comes from an analog circuit that changes (a filter, an oscillator of a capacitor and a resistor) is held at the level the bench settled to; the analog solve does not know the logic moves.
- The kernel's run does not change the bench: the state at the end is shown, and the saved state is the one the bench's own settle keeps from the edges that a switch or a manual clock gives it.
- A clock source has two views (section 4): the manual level in the bench and the frequency in the timing.
- The delays, the set-up and hold times and the narrowest pulses are typical figures entered from memory of the data sheets; the pinouts and function tables of the new ICs are as the author knows them, and the 7485 cascade table and the 7447 shapes above nine are the least certain.
- The 74266 has the pinout of a 7486, and push-pull outputs where the real part has open collectors. BIN2BCD is not a part of the 74 series. The 7447's ripple-blanking output is not modelled, and the digits 10 to 15 are blank where the real part shows six shapes. The 74164 takes data that is not a level as a zero.
- No tri-state or open-collector output, no bus with several drivers on a part, no wired-AND, no metastability beyond an unknown output, no input capacitance or fan-out.
- An oscillation with no delay in it is reported and its nets made unknown; an unknown ring stays unknown.
- The latches and the SR flip-flop of the specification are built of gates (an SR flip-flop is a JK flip-flop with J as set and K as reset); there is no 7475.
- The experiments of the half adder and the binary counter are those of Phase 2 (multimeter readings): they do not read the analyzer.
- The run is limited to 5 000 000 events: a clock of 100 MHz on a window of 100 ms is refused.

## 11. Commands

```bash
pnpm --filter @eee/lab-core test
pnpm --filter @eee/lab-experiments test
pnpm --filter @eee/web test
pnpm --filter @eee/e2e test -- virtual-lab-experiments
```

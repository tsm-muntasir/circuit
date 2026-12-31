# 08. Writing an experiment

An experiment is a file in `packages/lab-experiments/src/experiments/` and a line in `registry.ts`. No application code changes. The contract test (`contract.test.ts`) runs every listed experiment through its own scripted solution, so an experiment that cannot be finished fails CI.

## What a file holds

| Part        | What it is                                                                                                                                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `diagram`   | The circuit, drawn with the `Sketch` helper (the commands of the schematic editor). **It is the reference.** The ideal circuit that expected values are solved from is this drawing, compiled by the engine. |
| `bench`     | Which reference parts are instruments on the bench: `{ V1: 'PSU1' }` says the source `V1` of the drawing is the supply `PSU1`.                                                                               |
| `start`     | The instruments and parts that are on the table when the experiment begins, as steps.                                                                                                                        |
| `steps`     | The guided procedure. Each has `text`, `why`, an optional `hint`, and a `done` check on the bench.                                                                                                           |
| `tasks`     | The readings. Each says which meter, where its probes go, an `expected` expression, and a tolerance.                                                                                                         |
| `tables`    | The observation tables: cells that are a reading, an expected value, an error, a formula or text.                                                                                                            |
| `questions` | Questions for the report, each with what a good answer says.                                                                                                                                                 |
| `solution`  | A scripted solution. The same steps that a person takes, in the vocabulary of the bench.                                                                                                                     |

## Names

Everything is named as it is printed on the bench: `R1.A` is a lead of a part, `PSU1.POS` and `DMM1.VΩ` are sockets of instruments, `e12` is a hole. Parts are drawn in the order of their reference (the `Sketch` refuses `r3` drawn before `r2`).

## Checks (`done`, `requires`)

`partPlaced`, `partValue`, `instrumentPlaced`, `joined`, `notJoined`, `meterMode`, `meterJack`, `setting`, `outputEnabled`, `recorded`, and `all` to combine them. They ask the bench and nothing else. Nets are read from what is seated, as the Connections tab reads them, so any layout that joins the right terminals is right.

A check is true of the bench **as it is now**. A step that a later step undoes (a supply switched off for the last reading) is no longer done at the end. Do not put it in a check that has to hold at the end.

## Tasks

```ts
{
  id: 'v3',
  label: 'Voltage across R1 with the supply at 3 V',
  instrument: 'DMM1',
  measure: { kind: 'voltage', plus: 'R1.A', minus: 'R1.B' }, // or current { from, to }, resistance { a, b }
  expected: "v('R1.A','R1.B')",   // over the reference
  with: { V1: 3 },                // set elements of the reference for this reading
  unit: 'V',
  tolerance: { relative: 0.01 },  // and/or absolute
  setup: 'Set the supply to 3 V.',
  requires: [{ kind: 'setting', instrument: 'PSU1', key: 'voltage', within: [2.99, 3.01] }],
}
```

A reading can be recorded only when the meter is on the right function, its probes are on the task's points (either way round: the sign is not compared), the `requires` hold, and the display shows a number. The reading that is stored is the one on the display, rounded as it is.

The tolerance is a statement about the experiment. Loading of the circuit by the meter is a real effect, so a task that is meant to show it (the 1 MΩ divider) has a tolerance wide enough to hold it.

## The expression language

Numbers, `+ - * / ^`, brackets, a minus sign, and calls. It has a hand-written parser and no `eval`.

| In `expected`                                   | In a table formula                                        |
| ----------------------------------------------- | --------------------------------------------------------- |
| `v('R1.A','R1.B')`: voltage, first above second | the other cells of the row, by column id                  |
| `i('R1')`: current into the first terminal      | `t('v1')`: a recorded reading                             |
| `r('R1')`: the resistance of a resistor         | `e('v1')`: the expected value of a task                   |
| `abs`, `sqrt`, `min`, `max`                     | `part('R1','resistance')`: a value of a part on the bench |

A formula cell stays empty until what it needs has been recorded. Table formulas also have `ln` and `hypot`.

An experiment with `reference: 'topology'` (the AC experiments) has no DC solution: its diagram only gives the connections the bench is compared with, and every `expected` is an expression in the functions of `acFns.ts` (`rclow`, `rchigh`, `rlhigh`, `rllow`, `rlcc`, `rlcr`, `rlc`, `rect`, `cap`, `rcf`, `sawrc`, `xfmr`, `wave`, `xc`, `xl`, `par`, `hypot`, `atand`, `sin`, `cos`, `exp`, `ln`), which call `lab-core/ac` and nothing of the engine. Terminals are given other names on the bench by the `names` of the experiment (`K1.A1` is `T1.P1`). The tasks of such an experiment read a waveform on the scope (`waveform`: `max`, `min`, `mean`, `rms`, `vpp`, `frequency`, `period`, `duty`), the gain or phase between the channels (`transfer`), or AC volts (`acVoltage`). An experiment may also give `expectedObservations`, `equations` and `analysis`, which the experiment page and the report show.

## The scripted solution

`part`, `seat`, `instrument` (power supply, multimeter, generator, scope, mains), `set`, `lead`, `unlead`, `record`, `setting`. A lead may name the terminal of a part that is not in the breadboard (`T1.S1`). The contract test applies it to the start and requires: every step done, every task recorded and inside its tolerance, no finding against the circuit, the result verified by the engine, no warning in the Connections tab, and the tables full. The browser test plays the same steps through the controls of the page.

## What the page says about a circuit

By terminal identity, against the reference: `MISSING_CONNECTION` (two terminals the reference joins are not joined, once something is), `UNEXPECTED_CONNECTION` (two it keeps apart are), and `OPEN_CIRCUIT` (everything is joined, the supply is on and nothing flows). A meter on a current range counts as a wire between its socket and COM. `compare: false` turns this off for an experiment that is not a circuit to be joined up.

## Phase 7 additions: analog experiments

- An experiment with `reference: 'topology'` may call the functions of `analogFns.ts` in an expected value: `dloop`, `fwd`, `zloop`, `zreg` (diodes), `bias`, `bjtic`, `bjtvbe`, `bjtfixed`, `ce`, `cc`, `cb` (transistors), `oainv`, `oanon`, `oaint`, `oadif`, `oalpf`, `oaoff`, `oaslew`, `oaclip`, `oarise`, `oasq` (op-amps), `reg`, `radj` (regulators). They call `lab-core/analog` and nothing of the engine. A function may return a word as well as a number (`Fn` returns `number | string`).
- `part('R1', 'resistance')` reads a setting of the bench as it is now: the part's own setting, then the instrument panel, then the experiment's start, then the catalogue default. A student who changes a value sees the expected value follow.
- The expected value is stored in the observation (`Observation.expected`, also in `packages/schemas`), so a reading is compared with what was asked of the bench when it was taken, and a later change does not move it. Tables and the report use the stored value.
- The check `partIs` (`{ kind: 'partIs', ref, key, value }`) is true when a setting that is a word (a model, a colour) or an exact number is as given.
- Table formulas may call the same closed forms and `part()`.
- The scope quantity `riseTime` can be a task.
- Details, closed forms and validation tables: [`../ANALOG_LAB.md`](../ANALOG_LAB.md).

## Phase 8 additions: digital experiments

- Two kinds of task read a logic analyzer. `{ kind: 'word', channels: [{ channel, at }], ground }` reads the levels of the inputs as one whole number, input n the bit of weight 2^n and high a 1; `{ kind: 'timing', channel, at, ground, quantity, from? }` reads the `frequency`, `period` or `duty` of an input in timing mode, or the delay from an edge of the input `from` to an edge of this one (`riseDelay`, `fallDelay`, `fallRiseDelay`, `riseFallDelay`). A reading is made only when each input is on the point the task names and the ground clip is on the ground.
- The expected value is written in `digitalFns.ts`: `gate`, `gates`, `fa`, `mux`, `dec`, `decDemux`, `seg`, `segLow`, `jk`, `jkWord`, `shift`, `count`, `half`, `tpd`. They are truth tables and arithmetic, and call nothing of the logic parts of the bench.
- An experiment is written as its seats and its nets (`digKit.ts`): the leads of the solution and the `joined` checks of each step come from the same list.
- `applyStep` settles a bench that has a 16-pin IC as well as a 14-pin one, so that a flip-flop has counted the edge of a step by the next.

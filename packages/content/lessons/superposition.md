---
title: Superposition
subject: network-theorems
order: 1
summary: Solve a circuit with several sources by letting each source act alone.
minutes: 15
level: intermediate
---

## The idea

In a **linear** circuit, the response to several sources acting together is the sum of the responses to each source acting alone. This is the **superposition theorem**.

To find one voltage or current:

1. Keep one independent source and switch the others off.
2. Solve the simpler circuit for the quantity you want.
3. Repeat for each source.
4. Add the results, keeping their signs.

## Switching a source off

An ideal **voltage source** switched off becomes a **short circuit**, because it has zero volts across it. An ideal **current source** switched off becomes an **open circuit**, because it carries zero current. Dependent sources are never switched off.

## A worked example

Two batteries, each with a series resistor, feed a shared resistor. The solver finds the voltage across the shared resistor by letting each battery act alone, and then adds the two contributions.

::: example
template: two-source
unknown: v3
v1: 10
r1: 100
v2: 5
r2: 200
r3: 300
:::

## What superposition cannot do

::: mistake
**Adding powers.** Superposition applies to voltages and currents, because they are linear in the sources. Power is not linear: it goes with the _square_ of voltage or current. Find the total voltage or current first, and then the power.
:::

::: mistake
**Using it with nonlinear parts.** A diode or transistor breaks linearity, and with it the theorem. The solver refuses to apply the theorem to a circuit that has one.
:::

## Try it

::: practice
template: two-source
unknown: i3
:::

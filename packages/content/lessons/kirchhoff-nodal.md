---
title: Kirchhoff's laws and nodal analysis
subject: dc-fundamentals
order: 3
summary: The two laws that hold for every circuit, and the method that turns them into equations.
minutes: 25
level: intermediate
---

## Kirchhoff's current law

At any node, the currents flowing in add up to the currents flowing out. Charge does not pile up at a junction, so the sum of all currents _leaving_ a node is zero:

$$\sum I_{leaving} = 0$$

## Kirchhoff's voltage law

Around any closed loop, the voltage rises equal the voltage drops. Equivalently, the voltages around a loop add to zero:

$$\sum V_{loop} = 0$$

These two laws, plus the behaviour of each part (Ohm's law for a resistor), are all that is needed to solve any linear circuit.

## Nodal analysis

Choose one node as ground, at 0 V. Give each other node a voltage name. Write KCL at each node, expressing every current through a resistor as the voltage difference divided by its resistance:

$$I_{R} = \frac{V_a - V_b}{R}$$

That gives one equation for each unknown node, and they can be solved together.

Nodes that are held by a voltage source to ground are already known, so they need no equation. This is why nodal analysis is quick when the sources are tied to ground.

## A worked example

A Wheatstone bridge has two dividers with a galvanometer between their midpoints. Only the two midpoints are unknown, so there are two equations. The solver shows each one.

::: example
template: wheatstone-bridge
unknown: vbc
vs: 10
r1: 1k
r2: 2k
r3: 1.5k
r4: 1k
rg: 500
:::

## Mesh analysis

Mesh analysis uses KVL instead. Give each window of the circuit a loop current, and write KVL around each window. It is the better choice when there are fewer windows than nodes.

::: example
template: t-network
unknown: il
vs: 12
ra: 100
rb: 150
rc: 220
rl: 330
:::

::: mistake
**Sign errors in KCL.** Decide once whether you count currents _leaving_ or _entering_ a node, and never mix the two within one equation. Writing every current as $(V_{this} - V_{other})/R$ makes all of them "leaving" automatically.
:::

## Try it

Choose a method in the [analysis panel of the designer](/designer) and compare its working with the example above, then try a problem.

::: practice
template: t-network
unknown: vl
:::

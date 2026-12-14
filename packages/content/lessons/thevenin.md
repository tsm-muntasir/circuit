---
title: Thevenin's theorem
subject: network-theorems
order: 2
summary: Replace any linear network, seen from two terminals, by one source and one resistor.
minutes: 20
level: intermediate
---

## The theorem

Seen from two terminals, any linear network of sources and resistors behaves exactly like a single voltage source $V_{th}$ in series with a single resistance $R_{th}$.

- $V_{th}$ is the **open-circuit voltage** between the terminals, with the load removed.
- $R_{th}$ is the resistance seen **looking into** the terminals with all independent sources switched off (voltage sources shorted, current sources opened).

The **Norton** equivalent is the same thing as a current source $I_N = V_{th}/R_{th}$ in parallel with $R_{th}$.

## Why it helps

If one part of a circuit changes (a load that you vary, a sensor), you do not need to solve the whole circuit again. Replace everything else by its Thevenin equivalent once, then the load current is a single loop:

$$I_L = \frac{V_{th}}{R_{th} + R_L}$$

## Steps

1. Remove the load and mark the two terminals.
2. Find $V_{th}$: the voltage across the open terminals.
3. Switch the sources off and find $R_{th}$ looking into the terminals.
4. Reconnect the load to the equivalent and solve.

## A worked example

A source and a series resistor feed a shunt resistor, and a load is connected across the shunt resistor. First the Thevenin voltage:

::: example
template: thevenin-load
unknown: vth
vs: 12
r1: 100
r2: 200
rl: 150
:::

Then the Thevenin resistance, which is the two resistors in parallel once the source is shorted:

::: example
template: thevenin-load
unknown: rth
vs: 12
r1: 100
r2: 200
rl: 150
:::

And the load current from the equivalent:

::: example
template: thevenin-load
unknown: il
vs: 12
r1: 100
r2: 200
rl: 150
:::

The same method finds the current in the middle of a bridge, where the circuit cannot be reduced by series and parallel rules:

::: example
template: wheatstone-bridge
unknown: ig
vs: 10
r1: 1k
r2: 2k
r3: 1.5k
r4: 1k
rg: 500
:::

::: mistake
**Shorting the wrong source.** Switch off _independent_ sources only. A dependent source depends on something in the circuit and stays. The solver finds $R_{th}$ with a 1 A test source, which is correct with dependent sources.
:::

::: mistake
**Leaving the load in when finding $V\_{th}$.** The open-circuit voltage is measured with the load _removed_. With the load connected you measure a different, lower voltage.
:::

## Try it

::: practice
template: thevenin-load
unknown: il
:::

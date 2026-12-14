---
title: Series and parallel circuits, and the dividers
subject: dc-fundamentals
order: 2
summary: How resistors combine, and how a voltage or current splits between them.
minutes: 20
level: introductory
---

## Series: one path

Parts are in **series** when the same current flows through all of them. Their resistances add:

$$R_{series} = R_1 + R_2 + \cdots + R_n$$

The total is always larger than the largest part.

## Parallel: one voltage

Parts are in **parallel** when the same voltage is across all of them. It is the _conductances_ $G = 1/R$ that add:

$$\frac{1}{R_{parallel}} = \frac{1}{R_1} + \frac{1}{R_2} + \cdots + \frac{1}{R_n}$$

The total is always smaller than the smallest part. For two resistors it is easier to write

$$R_{parallel} = \frac{R_1 R_2}{R_1 + R_2}$$

Two equal resistors in parallel give half of one of them.

## Reducing a network

A network of series and parallel parts can be reduced from the far end toward the source: replace each simple group by its equivalent until one resistance is left. Then Ohm's law gives the total current, and you work back out to find any branch.

::: example
template: series-parallel
unknown: itotal
vs: 12
r1: 4
r2: 6
r3: 12
:::

The same network, asking for the current in one of the parallel branches:

::: example
template: series-parallel
unknown: i3
vs: 12
r1: 4
r2: 6
r3: 12
:::

## The voltage divider

Two resistors in series share the supply voltage in proportion to their resistances. The voltage across $R_2$ is

$$V_{out} = V_{in}\,\frac{R_2}{R_1 + R_2}$$

::: example
template: voltage-divider
unknown: vout
vs: 10
r1: 1k
r2: 2k
:::

## The current divider

Two resistors in parallel share the total current in inverse proportion to their resistances, so the _smaller_ resistor takes the _larger_ share. The current in $R_1$ is

$$I_1 = I_{total}\,\frac{R_2}{R_1 + R_2}$$

Note that $R_2$, the other resistor, is in the numerator.

::: mistake
**Loading the divider.** The divider formula assumes nothing is connected to the output. A load connected across $R_2$ is in parallel with it and lowers the output voltage. The effect is small only when the load is much larger than $R_2$.
:::

::: mistake
**Swapping the resistors in the current divider.** In the voltage divider the resistor you want is in the numerator. In the current divider it is the _other_ one. Check with common sense: the branch with less resistance carries more current.
:::

## Try it

Use the [series and parallel calculator](/calculators/resistor-combination) or the [voltage divider calculator](/calculators/voltage-divider), then practise.

::: practice
template: series-parallel
unknown: i2
:::

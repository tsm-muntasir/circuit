---
title: Maximum power transfer
subject: network-theorems
order: 3
summary: Which load takes the most power from a source, and why that is not the efficient choice.
minutes: 12
level: intermediate
---

## The question

A source with an internal resistance $R_{th}$ feeds a load $R_L$. What value of $R_L$ takes the most power?

If the load is very small, the current is large but the voltage across the load is almost nothing. If it is very large, the voltage is high but the current is tiny. Somewhere between the two there is a best value.

## The result

The load power is a maximum when the load resistance equals the Thevenin resistance of the source:

$$R_L = R_{th} \qquad P_{max} = \frac{V_{th}^2}{4 R_{th}}$$

At that point the load voltage is exactly half of $V_{th}$, and the load takes half of the power the source delivers. The other half is lost in $R_{th}$, so the efficiency is 50%.

## A worked example

For the circuit below, the solver finds the Thevenin equivalent seen by the load, then the maximum power it could take.

::: example
template: thevenin-load
unknown: pmax
vs: 12
r1: 100
r2: 200
rl: 150
:::

The curve of power against load resistance rises to a single peak and then falls, and it is flat near the top, so a load within 10% of the optimum already takes more than 99.7% of the maximum.

## When to match, and when not

::: note
**Matching is for signals, not for power systems.** A radio receiver wants the most signal power from an antenna, so it matches. A power station wants the least loss, so it does the opposite: it makes the load resistance much larger than the line resistance, and accepts that the line carries less than the maximum power.
:::

::: mistake
**Confusing maximum power with maximum current or voltage.** The load takes the most _current_ when it is zero (a short circuit) and the most _voltage_ when it is infinite (open). Power is the product of the two, and peaks in between.
:::

## Try it

Run the maximum power analysis in the [designer](/designer) on your own circuit, or practise:

::: practice
template: thevenin-load
unknown: pmax
:::

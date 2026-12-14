---
title: The RC circuit and the time constant
subject: transients
order: 1
summary: How a capacitor charges and discharges through a resistor, and what the time constant tells you.
minutes: 15
level: introductory
---

## What happens when a switch closes

A capacitor cannot change its voltage instantly, because that would need an infinite current. When a source is connected to a resistor and an uncharged capacitor in series, the capacitor voltage climbs from zero toward the source voltage, quickly at first and then more slowly.

$$v_C(t) = V_s\left(1 - e^{-t/\tau}\right), \qquad \tau = R C$$

The quantity $\tau$ is the **time constant**, in seconds. It is set by the resistance and the capacitance, and by nothing else.

## What the time constant means

- After one time constant the capacitor has reached 63.2% of its final voltage.
- After two, 86.5%. After three, 95.0%. After five, 99.3%.
- A circuit is usually said to have **settled** after five time constants.
- The initial slope is such that the capacitor would reach its final value after exactly one $\tau$ if it kept charging at the starting rate.

The current is the opposite shape: it starts at its largest value $V_s/R$ and decays with the same time constant, because the capacitor "fills up" and stops drawing current.

## A worked example

A 5 V source is switched onto a 1 kΩ resistor in series with a 1 µF capacitor. The calculator finds $\tau$, the rise time and the corner frequency, and the voltage after 1 ms. It checks itself by simulating the circuit.

::: calculator
calculator: time-constant
kind: rc
resistance: 1k
capacitance: 1u
source: 5
time: 1m
:::

After exactly one time constant the capacitor voltage is $5(1 - e^{-1})$ volts, which is the figure shown.

## Rise time and bandwidth

The time for the voltage to rise from 10% to 90% of its final value is $\tau \ln 9$, about $2.2\,\tau$. It is linked to the frequency at which the same circuit, used as a filter, loses half its power:

$$f_c = \frac{1}{2\pi\tau} \qquad t_r \approx \frac{0.35}{f_c}$$

A fast edge needs a high-bandwidth circuit, and a slow RC circuit rounds off a sharp pulse.

::: mistake
**Thinking the capacitor charges in a straight line.** The curve is exponential. Every time constant it closes the same _fraction_ of the gap to the final value, not the same _amount_.
:::

::: mistake
**Using the wrong resistance.** The time constant uses the resistance that the capacitor sees: with other resistors in the circuit, find the Thevenin resistance across the capacitor. The designer's transient analysis suggests a step and a stop time from it.
:::

## Try it

Run the same circuit in the [designer](/designer) with a transient analysis and compare the plot with the calculator, or use the [time constant calculator](/calculators/time-constant).

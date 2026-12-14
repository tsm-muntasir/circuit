---
title: Sinusoids, phasors and impedance
subject: ac-circuits
order: 1
summary: How to analyse a circuit driven by a sine wave without solving a differential equation.
minutes: 25
level: intermediate
---

## Sinusoids

A sinusoidal voltage has an **amplitude** $V_m$ (its peak), a **frequency** $f$ in hertz, and a **phase** $\varphi$:

$$v(t) = V_m \cos(\omega t + \varphi), \qquad \omega = 2\pi f$$

The **rms** value is the steady voltage that would deliver the same average power to a resistor. For a sinusoid it is the peak divided by $\sqrt{2}$:

$$V_{rms} = \frac{V_m}{\sqrt{2}}$$

A wall socket labelled 230 V is 230 V rms, so its peak is about 325 V.

## Phasors

In a linear circuit driven at one frequency, every voltage and current is a sinusoid of that same frequency. Only the amplitude and phase differ, so each can be written as one complex number, a **phasor**:

$$V_m\cos(\omega t + \varphi) \;\longleftrightarrow\; V_m \angle \varphi$$

This platform uses **peak** phasors, with angles measured from the cosine. Adding sinusoids of the same frequency becomes adding complex numbers:

::: calculator
calculator: phasors
waves: 10∠30°; 5∠-60°
function: cos
kind: peak
frequency: 50
:::

## Impedance

The ratio of the voltage phasor to the current phasor is the **impedance** $Z$, in ohms. It generalises resistance to parts that store energy:

$$Z_R = R \qquad Z_L = j\omega L \qquad Z_C = \frac{1}{j\omega C}$$

The imaginary part of $Z$ is the **reactance** $X$. An inductor has positive reactance $X_L = \omega L$, and a capacitor has negative reactance $-1/(\omega C)$. Impedances combine like resistances: they add in series, and admittances $Y = 1/Z$ add in parallel.

An inductor makes the current _lag_ the voltage by 90°, and a capacitor makes it _lead_ by 90°.

## A worked example

A resistor, an inductor and a capacitor in series, driven by a sine wave. The solver finds the reactances, the total impedance and the current, then the voltage across the capacitor.

::: example
template: series-rlc
unknown: vc
vs: 10
f: 1k
r: 100
l: 10m
c: 1u
:::

Notice that the voltage across the capacitor is larger than the source voltage. This is possible because the inductor and capacitor voltages are 180° apart and partly cancel, so the sum of all three is still the source voltage.

::: calculator
calculator: impedance
frequency: 1k
connection: series
resistance: 100
inductance: 10m
capacitance: 1u
:::

::: mistake
**Adding magnitudes.** Voltages across series parts add as phasors, not as numbers. A 30 V drop across a resistor and a 40 V drop across an inductor, 90° apart, make 50 V, not 70 V.
:::

::: mistake
**Mixing peak and rms.** A calculation uses one or the other all the way through. Convert at the start, and say which you used when you give the answer.
:::

## Try it

The [impedance calculator](/calculators/impedance) and the [phasor calculator](/calculators/phasors) check your own numbers.

::: practice
template: series-rlc
unknown: i
:::

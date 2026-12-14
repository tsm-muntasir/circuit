---
title: AC power, the power factor and resonance
subject: ac-circuits
order: 2
summary: Real, reactive and apparent power, why the power factor matters, and what happens at resonance.
minutes: 25
level: intermediate
---

## Three kinds of power

When a circuit holds inductors or capacitors, the voltage and current are not in step, and power splits into three parts.

- **Real power** $P$ (watts): the average power actually used, which heats a resistor or turns a motor.
- **Reactive power** $Q$ (vars): power that moves back and forth between the source and the inductors and capacitors, and does no net work.
- **Apparent power** $S$ (volt-amperes): the product of rms voltage and rms current, which is what the wires and the source must carry.

$$S = V_{rms} I_{rms}, \qquad S^2 = P^2 + Q^2$$

An inductive load has $Q > 0$ and a capacitive load has $Q < 0$.

## The power factor

The **power factor** is the fraction of the apparent power that is real:

$$\mathrm{pf} = \frac{P}{S} = \cos\varphi$$

A low power factor means the source and the wires carry a current that does no useful work, which wastes energy and needs heavier equipment. Power companies charge large customers for it.

## A worked example

For a series RLC circuit, the real power is the power in the resistor, and the power factor is the resistance over the magnitude of the impedance.

::: example
template: series-rlc
unknown: pf
vs: 10
f: 1k
r: 100
l: 10m
c: 1u
:::

## Correcting the power factor

A typical industrial load is inductive. A capacitor connected in parallel supplies the reactive power that the load needs, so the source does not have to. The calculator finds the capacitor, and checks the result in the circuit engine.

::: calculator
calculator: power-factor
p: 10k
pf: 0.7
type: lagging
voltage: 230
frequency: 50
target: 0.95
:::

## Resonance

In a series circuit, the reactances of the inductor and capacitor cancel at one frequency, the **resonant frequency**:

$$f_0 = \frac{1}{2\pi\sqrt{LC}}$$

At resonance the impedance is smallest and purely resistive, so the current is largest and in phase with the voltage. The sharpness of the peak is given by the **quality factor** $Q$, and the **bandwidth** between the half-power frequencies is $f_0/Q$.

::: calculator
calculator: resonance
connection: series
inductance: 10m
capacitance: 1u
resistance: 10
:::

::: application
**Radio tuning.** A tuned circuit passes the frequency it resonates at and rejects others. A high $Q$ gives a narrow, selective response. Changing $C$ shifts the resonant frequency, which is how an old radio dial worked.
:::

::: mistake
**Correcting to a power factor of exactly 1 with a fixed capacitor.** Loads change, and a capacitor that is right for one load over-corrects another, making the power factor _leading_. Real installations switch capacitor banks in steps.
:::

## Try it

::: practice
template: series-rlc
unknown: p
:::

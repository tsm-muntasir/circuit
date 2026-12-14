---
title: Voltage, current, resistance and Ohm's law
subject: dc-fundamentals
order: 1
summary: The three quantities every circuit is built from, and the law that connects them.
minutes: 15
level: introductory
---

## Current

**Current** is the rate at which charge flows past a point. It is measured in amperes (A), and one ampere is one coulomb of charge per second.

$$I = \frac{dQ}{dt}$$

Current has a direction. By convention it is drawn as the flow of positive charge, even though in a metal wire it is electrons that move the other way. The convention does not change any result, as long as you use it consistently.

## Voltage

**Voltage** is the energy given to each coulomb of charge as it moves between two points. It is measured in volts (V), and one volt is one joule per coulomb. Voltage is always between two points: "the voltage at a node" means the voltage between that node and a chosen reference, called ground.

::: definition
A **source** raises the energy of the charge that passes through it. A **load** takes energy from the charge and turns it into heat, light or motion.
:::

## Resistance and Ohm's law

A resistor limits current. For a resistor, the current through it is proportional to the voltage across it, and the constant is the **resistance** $R$, in ohms ($\Omega$).

$$V = I R \qquad I = \frac{V}{R} \qquad R = \frac{V}{I}$$

Doubling the resistance halves the current for the same voltage. Resistance is never negative in an ordinary resistor, and a resistor of zero ohms is a short circuit.

## Power

Charge that moves through a voltage loses energy, and the rate at which energy is converted is **power**, in watts (W):

$$P = V I = I^2 R = \frac{V^2}{R}$$

All three forms say the same thing. Use the one that matches the two quantities you know.

::: note
**Sign convention.** This platform counts power as positive when a part _absorbs_ it. A current that enters the positive terminal of a part makes $P = VI$ positive. A source delivering power therefore has a negative absorbed power, and the sum over the whole circuit is always zero.
:::

## A worked example

A 12 V supply is connected across a 470 Ω resistor. The calculator below applies Ohm's law and the power formulas, and checks its own answer.

::: calculator
calculator: ohm
voltage: 12
resistance: 470
:::

::: mistake
**Mixing units.** Resistances in kilohms and currents in milliamperes work together: 5 V across 1 kΩ is 5 mA. Mix a kilohm with an ampere and the answer is a thousand times out. Convert everything to volts, amperes and ohms, or keep the prefixes matched.
:::

::: mistake
**Using the wrong power formula.** $P = V^2/R$ needs the voltage _across the resistor_, not the supply voltage, when other parts share the circuit.
:::

## Try it

Open the [Ohm's law calculator](/calculators/ohm) and give it any two of voltage, current, resistance and power. Then try a practice problem.

::: practice
template: voltage-divider
unknown: current
:::

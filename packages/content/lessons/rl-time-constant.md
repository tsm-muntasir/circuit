---
title: The RL circuit
subject: transients
order: 2
summary: How the current in an inductor builds up and decays, and why switching an inductor off can be dangerous.
minutes: 12
level: intermediate
---

## The inductor resists a change in current

A capacitor holds its voltage. An inductor holds its **current**: it cannot change instantly, because that would need an infinite voltage ($v = L\,di/dt$). When a source is switched onto a resistor in series with an inductor, the current climbs from zero toward $V_s/R$:

$$i_L(t) = \frac{V_s}{R}\left(1 - e^{-t/\tau}\right), \qquad \tau = \frac{L}{R}$$

Compare this with the RC circuit. The shapes are identical, only the time constant is built differently. A bigger inductance makes the circuit slower, and a bigger resistance makes it faster.

## A worked example

A 10 V source is switched onto 10 Ω in series with 10 mH. The calculator gives the time constant, and the current and inductor voltage after two milliseconds.

::: calculator
calculator: time-constant
kind: rl
resistance: 10
inductance: 10m
source: 10
time: 2m
:::

At the first instant the whole source voltage is across the inductor and the current is zero. As the current grows, the resistor takes a larger share and the inductor voltage falls to zero. In the end the inductor behaves like a plain wire.

## Switching off an inductor

If the current in an inductor is interrupted suddenly, the rate of change $di/dt$ is very large, and so is the voltage $L\,di/dt$. A relay coil or a motor can produce a voltage spike many times the supply when its switch opens, and it can damage the switch or the electronics. The fix is a path for the current to decay: a diode across the coil is the usual one.

::: application
**Ignition coil.** A car's ignition coil uses this on purpose. The current in the coil is interrupted quickly, and the collapsing field produces the thousands of volts needed for the spark.
:::

::: mistake
**Treating an inductor as an open circuit at the instant of switching, and as a short circuit forever after.** For a _step_ the opposite is true: immediately after switching, the inductor carries the old current (zero if it started empty), so it acts as an open circuit. A long time later it carries a steady current and acts as a short.
:::

## Try it

Compare with the capacitor in [the RC lesson](/learning/rc-time-constant), then try the [time constant calculator](/calculators/time-constant) with an RL circuit.

/** Complex number in rectangular form. Used for AC (phasor) analysis. */
export interface Complex {
  readonly re: number;
  readonly im: number;
}

export const ZERO: Complex = { re: 0, im: 0 };
export const ONE: Complex = { re: 1, im: 0 };
/** The imaginary unit j (engineering notation). */
export const J: Complex = { re: 0, im: 1 };

export function complex(re: number, im = 0): Complex {
  return { re, im };
}

export function add(a: Complex, b: Complex): Complex {
  return { re: a.re + b.re, im: a.im + b.im };
}

export function sub(a: Complex, b: Complex): Complex {
  return { re: a.re - b.re, im: a.im - b.im };
}

export function neg(a: Complex): Complex {
  return { re: -a.re, im: -a.im };
}

export function scale(a: Complex, k: number): Complex {
  return { re: a.re * k, im: a.im * k };
}

export function mul(a: Complex, b: Complex): Complex {
  return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re };
}

/**
 * Division using Smith's algorithm, which avoids overflow and underflow when the
 * divisor has a very large or very small component.
 * @throws RangeError if the divisor is zero. A silent NaN would hide a singular circuit.
 */
export function div(a: Complex, b: Complex): Complex {
  if (b.re === 0 && b.im === 0) {
    throw new RangeError('Complex division by zero');
  }
  if (Math.abs(b.re) >= Math.abs(b.im)) {
    const r = b.im / b.re;
    const d = b.re + b.im * r;
    return { re: (a.re + a.im * r) / d, im: (a.im - a.re * r) / d };
  }
  const r = b.re / b.im;
  const d = b.re * r + b.im;
  return { re: (a.re * r + a.im) / d, im: (a.im * r - a.re) / d };
}

export function conj(a: Complex): Complex {
  return { re: a.re, im: -a.im };
}

/** Magnitude, computed with `hypot` to avoid intermediate overflow. */
export function abs(a: Complex): number {
  return Math.hypot(a.re, a.im);
}

/** Phase angle in radians, in (-π, π]. */
export function arg(a: Complex): number {
  return Math.atan2(a.im, a.re);
}

/** Build a complex number from magnitude and phase (radians). */
export function fromPolar(magnitude: number, phaseRad: number): Complex {
  return { re: magnitude * Math.cos(phaseRad), im: magnitude * Math.sin(phaseRad) };
}

export function toPolar(a: Complex): { magnitude: number; phaseRad: number } {
  return { magnitude: abs(a), phaseRad: arg(a) };
}

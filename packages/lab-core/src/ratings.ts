/**
 * What each part can take (docs/virtual-lab/04 section 9, `RATING_EXCEEDED`). A part at or above its rating is stressed
 * and the bench says so. A part at `FAILURE_FACTOR` times its rating is damaged: it fails open, which is written into the
 * bench like a blown fuse, and it stays failed until it is replaced. The ratings are the ones a data sheet gives for
 * continuous operation, rounded.
 */

export const FAILURE_FACTOR = 2;

export interface Rating {
  /** What is limited: the power in the part, or the current through it. */
  quantity: 'power' | 'current';
  value: number;
}

const BY_TYPE: Readonly<Record<string, Rating>> = {
  resistor: { quantity: 'power', value: 0.25 },
  led: { quantity: 'current', value: 0.025 },
  zener: { quantity: 'power', value: 0.5 },
  // Phase 4. A trimmer's track is rated for a half watt, the bridge is a DB107 (1 A), the P-channel MOSFET a BS250
  // (0.23 A continuous), and a logic indicator is an LED.
  rheostat: { quantity: 'power', value: 0.5 },
  'bridge-rectifier': { quantity: 'current', value: 1 },
  'mosfet-p': { quantity: 'current', value: 0.23 },
  'logic-indicator': { quantity: 'current', value: 0.025 },
};

const BY_MODEL: Readonly<Record<string, Rating>> = {
  '1N4148': { quantity: 'current', value: 0.2 },
  '1N4007': { quantity: 'current', value: 1 },
  '2N3904': { quantity: 'current', value: 0.2 },
  '2N3906': { quantity: 'current', value: 0.2 },
  BC547: { quantity: 'current', value: 0.1 },
  BC557: { quantity: 'current', value: 0.1 },
  '2N7000': { quantity: 'current', value: 0.2 },
  BS170: { quantity: 'current', value: 0.5 },
};

/** The rating of a part, or undefined for a part that has none. */
export function ratingOf(
  type: string,
  params: Record<string, number | string | boolean>,
): Rating | undefined {
  // A fuse is rated for the current its setting says.
  if (type === 'fuse') {
    const rating = params['rating'];
    return typeof rating === 'number' && rating > 0
      ? { quantity: 'current', value: rating }
      : undefined;
  }
  const model = params['model'];
  if (typeof model === 'string' && BY_MODEL[model] !== undefined) return BY_MODEL[model];
  return BY_TYPE[type];
}

/** The parts that can fail, which are the ones that have a `damaged` setting. */
export const CAN_FAIL: ReadonlySet<string> = new Set([
  'resistor',
  'diode',
  'zener',
  'led',
  'transistor-npn',
  'transistor-pnp',
  'mosfet-n',
  'mosfet-p',
  'fuse',
  'rheostat',
  'bridge-rectifier',
  'logic-indicator',
]);

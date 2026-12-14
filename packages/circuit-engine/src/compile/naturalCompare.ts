/**
 * Order strings so that "R2" comes before "R10". Used wherever output order must be stable
 * and match what a person expects: elements, node numbering, diagnostics.
 */
export function naturalCompare(a: string, b: string): number {
  const partsA = a.split(/(\d+)/);
  const partsB = b.split(/(\d+)/);
  const shared = Math.min(partsA.length, partsB.length);
  for (let i = 0; i < shared; i += 1) {
    const x = partsA[i]!;
    const y = partsB[i]!;
    if (x === y) continue;
    if (/^\d+$/.test(x) && /^\d+$/.test(y)) {
      const difference = Number(x) - Number(y);
      if (difference !== 0) return difference < 0 ? -1 : 1;
      continue;
    }
    return x < y ? -1 : 1;
  }
  if (partsA.length !== partsB.length) return partsA.length < partsB.length ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

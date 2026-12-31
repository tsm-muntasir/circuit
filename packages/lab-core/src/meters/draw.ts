/**
 * The levels of a timing diagram as the paths of an SVG, in a box one unit high and as many wide as the string is long.
 * High is at the top (y = 0) and low at the bottom (y = 1). The edge of a change is a vertical line at the point where the
 * new level begins, and a level that is not known (between the thresholds, or outside the record) is a dashed line in the middle.
 */
export function levelPath(levels: string): { path: string; unknown: string } {
  let path = '';
  let unknown = '';
  let drawn = false;
  let i = 0;
  while (i < levels.length) {
    const level = levels[i]!;
    let j = i;
    while (j < levels.length && levels[j] === level) j += 1;
    // The run covers the points i to j - 1, so it ends where the next begins: at j (or at the last point).
    const end = Math.min(j, levels.length - 1);
    if (level === 'X') {
      unknown += `M${i} 0.5H${Math.max(end, i)}`;
      drawn = false;
    } else {
      const y = level === 'H' ? 0 : 1;
      path += drawn ? `V${y}` : `M${i} ${y}`;
      path += `H${Math.max(end, i)}`;
      drawn = true;
    }
    i = j;
  }
  return { path, unknown };
}

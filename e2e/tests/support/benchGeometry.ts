import type { Locator, Page } from '@playwright/test';

/**
 * Where things are on the screen, found from the page and not from the application's code, so that a test uses the
 * mouse the way a person does. The breadboard is a fixed object: its outline is 167.64 by 55.88 mm, hole `a1` is
 * 5.08 mm from the left and 13.97 mm from the top of it, holes are 2.54 mm apart, and the rows are at the offsets
 * below. These are the figures of the 830-point board (the catalogue entry `bb-830`), read from its drawing.
 */
const BOARD_W = 167.64;
const PITCH = 2.54;
const FIRST_X = 5.08;
const ROW_Y: Record<string, number> = {
  a: 13.97,
  b: 16.51,
  c: 19.05,
  d: 21.59,
  e: 24.13,
  f: 31.75,
  g: 34.29,
  h: 36.83,
  i: 39.37,
  j: 41.91,
};

export interface Point {
  x: number;
  y: number;
}

/** The middle of an element on the screen. */
export async function centreOf(locator: Locator): Promise<Point> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('the element has no box on the screen');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** The screen position of a breadboard hole named as it is printed on the board: a letter, then a column. */
export async function holeOnScreen(page: Page, label: string): Promise<Point> {
  const match = /^([a-j])(\d{1,2})$/.exec(label);
  if (match === null) throw new Error(`not a hole of the terminal strips: ${label}`);
  const outline = await page.locator('[data-object="board:b1"] rect').first().boundingBox();
  if (outline === null) throw new Error('the breadboard is not on the screen');
  const scale = outline.width / BOARD_W;
  return {
    x: outline.x + (FIRST_X + (Number(match[2]) - 1) * PITCH) * scale,
    y: outline.y + ROW_Y[match[1]!]! * scale,
  };
}

/** A press, a move and a release: the wire tool's drag from one place to another. */
export async function dragBetween(page: Page, from: Point, to: Point): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}

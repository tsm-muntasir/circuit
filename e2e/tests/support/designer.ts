import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

/** Where the drawing canvas is on the page, and a way to turn fractions of it into pixels. */
export async function canvasFrame(page: Page): Promise<{
  at: (fx: number, fy: number) => { x: number; y: number };
}> {
  const canvas = page.getByRole('application', { name: /Circuit drawing canvas/ });
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;
  return { at: (fx, fy) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy }) };
}

/** Pick a part in the palette, then click the canvas where it should go. */
export async function placePart(
  page: Page,
  label: string,
  at: { x: number; y: number },
): Promise<void> {
  await page.getByRole('button', { name: label, exact: true }).click();
  await page.mouse.click(at.x, at.y);
}

/** The small circle at a terminal, found by the name its tooltip gives it, such as "R1.A". */
export const terminal = (page: Page, name: string): Locator =>
  page.locator('circle[data-terminal]', {
    has: page.locator('title', { hasText: new RegExp(`^${name.replace('.', '\\.')}$`) }),
  });

/** Wire one terminal to another: click the first, then the second. */
export async function wire(page: Page, from: string, to: string): Promise<void> {
  await terminal(page, from).click({ force: true });
  await terminal(page, to).click({ force: true });
}

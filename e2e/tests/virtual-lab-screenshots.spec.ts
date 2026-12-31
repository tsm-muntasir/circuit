import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { BENCH_STORAGE_KEY, bigBench } from './support/bigBench';

/**
 * Screenshots of the Virtual Lab at desktop, tablet and phone widths, in both themes, kept as part of the
 * `screenshots` CI artifact so the layout can be judged without running the stack. They are for review, not compared.
 */
const DIR = 'screenshots';

async function seeded(page: Page, parts = 10, wires = 6): Promise<void> {
  const big = bigBench(parts, wires);
  await page.addInitScript(
    ([key, value]) => window.localStorage.setItem(key as string, value as string),
    [BENCH_STORAGE_KEY, JSON.stringify(big.document)],
  );
}

/** The page scrolls inside the app shell, so a full-page capture does not see below the first screen. */
async function scrollEverything(page: Page, to: 'top' | 'bottom'): Promise<void> {
  await page.evaluate((where) => {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('*'))) {
      if (el.scrollHeight > el.clientHeight + 20 && getComputedStyle(el).overflowY !== 'visible') {
        el.scrollTop = where === 'top' ? 0 : el.scrollHeight;
      }
    }
  }, to);
}

const SIZES = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 820, height: 1180 },
  { name: 'phone', width: 390, height: 844 },
] as const;

for (const size of SIZES) {
  test.describe(`${size.name} layout`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test('empty bench and bench with parts', async ({ page }) => {
      await page.goto('/virtual-lab');
      await page.getByRole('application', { name: /Laboratory bench/ }).waitFor();
      await scrollEverything(page, 'top');
      await page.screenshot({ path: `${DIR}/vlab-${size.name}-empty.png` });
    });

    test('bench with parts and wires', async ({ page }) => {
      await seeded(page);
      await page.goto('/virtual-lab');
      await page.getByRole('application', { name: /Laboratory bench/ }).waitFor();
      await page.waitForTimeout(500);
      await scrollEverything(page, 'top');
      await page.screenshot({ path: `${DIR}/vlab-${size.name}-parts.png` });
      await scrollEverything(page, 'bottom');
      await page.screenshot({ path: `${DIR}/vlab-${size.name}-parts-below.png` });
    });
  });
}

test.describe('dark theme', () => {
  test.use({ colorScheme: 'dark', viewport: { width: 1440, height: 900 } });
  test('bench with parts and wires', async ({ page }) => {
    await seeded(page);
    await page.goto('/virtual-lab');
    await page.getByRole('application', { name: /Laboratory bench/ }).waitFor();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${DIR}/vlab-dark-parts.png`, fullPage: true });
  });
});

test.describe('experiment page', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test('an experiment bench', async ({ page }) => {
    await page.goto('/virtual-lab/experiments');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await page.screenshot({ path: `${DIR}/vlab-experiments-list.png`, fullPage: true });
  });
});

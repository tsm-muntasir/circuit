import { test } from '@playwright/test';

/**
 * Screenshots of the main screens, kept as a CI artifact (`screenshots`) so a person can look at the layout
 * without running the stack. They are not compared against references: they are for review.
 */
const DIR = 'screenshots';

test.use({ viewport: { width: 1440, height: 900 } });

test('designer with a solved example', async ({ page }) => {
  await page.goto('/designer');
  await page.getByLabel('Open an example circuit').selectOption({ label: 'Voltage divider' });
  await page.screenshot({ path: `${DIR}/designer-divider.png` });
  await page.getByRole('tab', { name: 'Analysis' }).click();
  await page.getByRole('button', { name: /Solve/ }).click();
  await page.getByText('Verified').first().waitFor();
  await page.screenshot({ path: `${DIR}/designer-divider-solved.png` });

  page.on('dialog', (d) => void d.accept());
  await page.getByLabel('Open an example circuit').selectOption({ label: 'RC step response' });
  await page.getByLabel('What to find').selectOption({ label: 'Transient response' });
  await page.getByRole('button', { name: /Suggest from circuit/ }).click();
  await page.getByRole('button', { name: /Solve/ }).click();
  await page.getByRole('img', { name: /against time/ }).waitFor();
  await page.screenshot({ path: `${DIR}/designer-rc-transient.png` });
});

test('simulation lab mid-run', async ({ page }) => {
  await page.goto('/simulation');
  await page.getByLabel('Open an example circuit').selectOption({ label: 'RC step response' });
  await page.getByRole('button', { name: 'Suggest from circuit' }).click();
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await page.getByRole('heading', { name: 'Transient run' }).waitFor();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.screenshot({ path: `${DIR}/lab-rc.png`, fullPage: true });
});

test('other pages', async ({ page }) => {
  for (const [path, name] of [
    ['/', 'dashboard'],
    ['/solver', 'solver'],
    ['/learning/thevenin', 'lesson'],
    ['/calculators/resonance', 'calculator'],
    ['/practice', 'practice'],
  ] as const) {
    await page.goto(path);
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await page.screenshot({ path: `${DIR}/${name}.png`, fullPage: true });
  }
});

test.describe('dark theme', () => {
  test.use({ colorScheme: 'dark' });
  test('designer', async ({ page }) => {
    await page.goto('/designer');
    await page
      .getByLabel('Open an example circuit')
      .selectOption({ label: 'Series RLC at resonance' });
    await page.screenshot({ path: `${DIR}/designer-rlc-dark.png` });
  });
});

import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { registerThroughThePage } from './support/account';
import { BENCH_STORAGE_KEY, bigBench } from './support/bigBench';

/** The Virtual Lab bench, end to end: the library, the canvas, the properties, undo, saving and the account. */

const canvasOf = (page: Page) => page.getByRole('application', { name: /Laboratory bench/ });

test('a part is put on the bench from the keyboard, edited, turned, undone and kept after a reload', async ({
  page,
}) => {
  await page.goto('/virtual-lab');
  await expect(canvasOf(page)).toBeVisible();

  // Enter on a library item puts the part down at the keyboard cursor, and selects it.
  const item = page.getByRole('button', { name: 'Resistor', exact: true });
  await item.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 2, name: 'Resistor' })).toBeVisible();
  await expect(page.getByRole('log', { name: 'Bench log' }).getByText('Added R1.')).toBeVisible();

  // Its value is typed in engineering notation.
  const resistance = page.getByLabel(/^Resistance/);
  await resistance.fill('4.7k');
  await resistance.press('Enter');
  await expect(resistance).toHaveValue('4.7k');

  // Turn it and undo the turn, from the toolbar.
  await page.getByRole('button', { name: 'Rotate (R)' }).click();
  await expect(page.getByText('Rotation: 90°')).toBeVisible();
  await page.getByRole('button', { name: /^Undo/ }).click();
  await expect(page.getByText('Rotation: 0°')).toBeVisible();
  await page.getByRole('button', { name: /^Redo/ }).click();
  await expect(page.getByText('Rotation: 90°')).toBeVisible();

  // The objects are listed for anyone who cannot see the drawing.
  await page.getByRole('tab', { name: 'Objects' }).click();
  await expect(
    page.getByRole('table', { name: 'Objects on the bench' }).getByRole('button', { name: 'R1' }),
  ).toBeVisible();

  // The bench is kept in this browser, so a reload brings it back with its value.
  await expect(page.getByText('Kept in this browser')).toBeVisible();
  await page.waitForTimeout(900);
  await page.reload();
  await page.getByRole('tab', { name: 'Objects' }).click();
  await page
    .getByRole('table', { name: 'Objects on the bench' })
    .getByRole('button', { name: 'R1' })
    .click();
  await expect(page.getByLabel(/^Resistance/)).toHaveValue('4.7k');
});

test('a part is dragged from the library onto the bench, moved and deleted', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'Playwright drives HTML5 drag and drop reliably only in Chromium.',
  );
  await page.goto('/virtual-lab');
  const canvas = canvasOf(page);
  const box = (await canvas.boundingBox())!;
  await page
    .getByRole('button', { name: 'LED', exact: true })
    .dragTo(canvas, { targetPosition: { x: box.width * 0.3, y: box.height * 0.2 } });
  await expect(page.getByRole('heading', { level: 2, name: 'LED' })).toBeVisible();
  await expect(page.getByLabel('Colour')).toHaveValue('red');

  // Moving it changes where it is, as the position fields say.
  const x = page.getByLabel(/^X/);
  const before = await x.inputValue();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3 + 80, box.y + box.height * 0.2 + 20, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByLabel(/^X/)).not.toHaveValue(before);

  await page.getByRole('button', { name: 'Delete (Del)' }).click();
  await expect(
    page.getByRole('log', { name: 'Bench log' }).getByText('Removed 1 object.'),
  ).toBeVisible();
});

test('the bench is reset after asking, and the reset can be undone', async ({ page }) => {
  await page.goto('/virtual-lab');
  await page.getByRole('button', { name: 'Resistor', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Resistor', exact: true }).focus();
  await page.keyboard.press('Enter');
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Reset bench' }).click();
  await expect(page.getByText('The bench was reset.')).toBeVisible();
  await page.getByRole('button', { name: /^Undo/ }).click();
  await page.getByRole('tab', { name: 'Objects' }).click();
  await expect(
    page.getByRole('table', { name: 'Objects on the bench' }).getByRole('button', { name: 'R2' }),
  ).toBeVisible();
});

test('a signed-in person saves the bench to the account and finds it again after a reload', async ({
  page,
}) => {
  await registerThroughThePage(page, { next: '/virtual-lab' });
  await expect(canvasOf(page)).toBeVisible();
  await page.getByRole('button', { name: 'Resistor', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Save to my account' }).click();
  await expect(page.getByText('Saved to your account')).toBeVisible();
  await expect(page).toHaveURL(/\/virtual-lab\?session=/);

  // A change is saved by itself.
  await page.getByRole('button', { name: 'Rotate (R)' }).click();
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  await expect(page.getByText('Saved to your account')).toBeVisible({ timeout: 10_000 });

  await page.reload();
  await page.getByRole('tab', { name: 'Objects' }).click();
  await expect(
    page.getByRole('table', { name: 'Objects on the bench' }).getByRole('button', { name: 'R1' }),
  ).toBeVisible();

  await page.getByRole('tab', { name: 'My benches' }).click();
  await expect(page.getByRole('link', { name: 'Untitled bench' })).toBeVisible();
  await expect(page.getByText('1 part', { exact: false }).first()).toBeVisible();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme });

    test('the bench with parts on it, selected and listed, passes axe', async ({ page }) => {
      const errors: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      page.on('pageerror', (error) => errors.push(error.message));

      const big = bigBench(10);
      await page.addInitScript(({ key, text }) => window.localStorage.setItem(key, text), {
        key: BENCH_STORAGE_KEY,
        text: JSON.stringify(big.document),
      });
      await page.goto('/virtual-lab');
      await expect(canvasOf(page)).toBeVisible();
      await page.getByRole('tab', { name: 'Objects' }).click();
      await page
        .getByRole('table', { name: 'Objects on the bench' })
        .getByRole('button', { name: 'R1' })
        .click();
      await expect(page.getByRole('heading', { level: 2, name: 'Resistor' })).toBeVisible();

      const unexpected = errors.filter((text) => !/401|Unauthorized/i.test(text));
      expect(unexpected, unexpected.join('\n')).toEqual([]);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      const summary = results.violations.map(
        (v) =>
          `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => n.target.join(' ')).join('\n  ')}`,
      );
      expect(summary, summary.join('\n')).toEqual([]);
    });
  });
}

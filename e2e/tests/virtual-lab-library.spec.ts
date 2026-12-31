import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * The component library in the browser: search, filters, favourites that survive a reload, what was used last, the data
 * sheet with its pinout, and a part put on the bench from it. Screenshots go to the `screenshots` artifact.
 */
const DIR = 'screenshots';
test.use({ viewport: { width: 1440, height: 900 } });

const library = (page: Page) => page.locator('.vlab-tray');
const item = (page: Page, name: string) => library(page).getByRole('button', { name, exact: true });

test('the library is searched, filtered, starred and read, and a part from it goes on the bench', async ({
  page,
}) => {
  await page.goto('/virtual-lab');
  await expect(library(page).getByText(/^\d+ components$/)).toBeVisible();
  await page.screenshot({ path: `${DIR}/library-1-all.png` });

  // Search: three op-amps, and a part found by one of its pins.
  await library(page).getByPlaceholder('Search the library').fill('op amp');
  await expect(item(page, 'LM741 operational amplifier')).toBeVisible();
  await expect(item(page, 'LM358 dual operational amplifier')).toBeVisible();
  await expect(item(page, 'LM324 quad operational amplifier')).toBeVisible();
  await expect(item(page, 'Resistor')).toHaveCount(0);
  await library(page).getByPlaceholder('Search the library').fill('discharge');
  await expect(item(page, 'NE555 timer')).toBeVisible();

  // The data sheet: the pinout with its 8 pins marked, the pin table, and what the model leaves out.
  await library(page)
    .getByRole('button', { name: 'Data sheet of NE555 timer', exact: true })
    .click();
  const sheet = library(page).getByRole('region', { name: 'Data sheet of NE555 timer' });
  await expect(sheet.getByRole('img', { name: 'Pinout of NE555 timer' })).toBeVisible();
  await expect(sheet.locator('[data-pin]')).toHaveCount(8);
  await expect(sheet.getByRole('table', { name: 'Pins' }).getByRole('row')).toHaveCount(9);
  await expect(sheet.getByText('Partly built')).toBeVisible();
  await expect(sheet.getByText('Not modelled', { exact: true })).toBeVisible();
  await page.screenshot({ path: `${DIR}/library-2-datasheet.png` });

  // The sheet has no accessibility violations.
  const scan = await new AxeBuilder({ page }).include('.vlab-tray').analyze();
  expect(scan.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

  // A star is kept after a reload.
  await library(page).getByRole('button', { name: 'Star NE555 timer' }).click();
  await page.reload();
  await library(page).getByRole('button', { name: 'Favourites' }).click();
  await expect(item(page, 'NE555 timer')).toBeVisible();
  await expect(item(page, 'Resistor')).toHaveCount(0);

  // Put it on the bench from the keyboard: the part is an 8-pin IC set to NE555, and what is used is listed as recent.
  await item(page, 'NE555 timer').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 2, name: 'IC, 8-pin DIP' })).toBeVisible();
  await expect(page.getByLabel('Device')).toHaveValue('NE555');
  await library(page).getByRole('button', { name: 'Recent' }).click();
  await expect(item(page, 'NE555 timer')).toBeVisible();

  // Under the properties the part has the same data sheet, with the same pins.
  await page.getByText(/^Data sheet: NE555 timer/).click();
  await expect(page.locator('.vlab-datasheet').getByRole('table', { name: 'Pins' })).toBeVisible();
  await page.screenshot({ path: `${DIR}/library-3-placed.png` });
});

test('the filters narrow the list by group, by how the part is modelled, and to what is not complete', async ({
  page,
}) => {
  await page.goto('/virtual-lab');
  await library(page).getByText('Filters').click();
  await library(page).getByLabel('All groups').selectOption('logic-ic');
  await expect(item(page, '74138 3-to-8 line decoder / demultiplexer')).toBeVisible();
  await expect(item(page, 'Resistor')).toHaveCount(0);
  await library(page).getByLabel('All groups').selectOption('all');
  await library(page).getByLabel('Not complete').check();
  await expect(item(page, 'NE555 timer')).toBeVisible();
  await expect(item(page, 'Resistor')).toHaveCount(0);
  await library(page).getByLabel('Not complete').uncheck();
  await library(page).getByLabel('Can fail on the bench').check();
  await expect(item(page, 'Resistor')).toBeVisible();
  await expect(item(page, '74138 3-to-8 line decoder / demultiplexer')).toHaveCount(0);
  await page.screenshot({ path: `${DIR}/library-4-filters.png` });
});

test('a part from the library works on the bench: a logic indicator lit through a wire from the supply', async ({
  page,
}) => {
  await page.goto('/virtual-lab');
  // The supply on 5 V, and an indicator from the library: the pin names and the wires are typed, as in the other tests.
  await item(page, 'DC power supply').focus();
  await page.keyboard.press('Enter');
  await page.getByRole('switch', { name: 'Power' }).check();
  await page.getByRole('button', { name: 'Output off' }).click();
  await library(page).getByPlaceholder('Search the library').fill('indicator');
  await item(page, 'Logic indicator (green)').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Colour')).toHaveValue('green');
  await page.getByLabel('Hole for lead IN').fill('e1');
  await page.getByLabel('Hole for lead IN').press('Enter');
  await expect(page.getByText(/In the breadboard: IN e1, GND e2/)).toBeVisible();
  await page.getByRole('tab', { name: 'Connections' }).click();
  for (const [from, to] of [
    ['PSU1.POS', 'a1'],
    ['PSU1.NEG', 'a2'],
  ] as const) {
    await page.getByLabel('From', { exact: true }).fill(from);
    await page.getByLabel('To', { exact: true }).fill(to);
    await page.getByRole('button', { name: 'Add wire' }).click();
    await expect(page.getByText(`Wire added from ${from} to ${to}.`)).toBeVisible();
  }
  // 5 V through 330 ohm and a green LED: about 8 mA, drawn as a lit LED in the bench.
  await expect(page.getByText('No problems found')).toBeVisible();
  await page.screenshot({ path: `${DIR}/library-5-indicator.png` });
});

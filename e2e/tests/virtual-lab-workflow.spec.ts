import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { registerThroughThePage } from './support/account';
import { centreOf, dragBetween, holeOnScreen } from './support/benchGeometry';

/**
 * The laboratory workflow, done with the mouse the way a student does it: open the lab, drag a resistor onto the
 * breadboard, add a power supply, connect wires, place a multimeter, read a measurement the solver calculates, save
 * the circuit, reload it, and find the circuit and its connections as they were. Every step is photographed into the
 * `screenshots` artifact.
 *
 * The expected reading is worked out here by hand from Ohm's law, not taken from the simulator: 9 V across 1 kΩ and
 * 2 kΩ in series puts 9 × 2/3 = 6 V across the 2 kΩ, less the 0.0005 V the meter's own 10 MΩ takes (2 kΩ in parallel
 * with 10 MΩ is 1999.6 Ω, which gives 5.9997 V).
 */
const DIR = 'screenshots';
test.use({ viewport: { width: 1440, height: 900 } });

const canvasOf = (page: Page) => page.getByRole('application', { name: /Laboratory bench/ });
const shot = (page: Page, name: string) => page.screenshot({ path: `${DIR}/workflow-${name}.png` });

/**
 * Drag a library item onto the bench so that its middle lands on the hole, the way a person drops it. A part lands in
 * the holes nearest its first lead, so a drop that is a pixel or two off puts it a column away. A person sees that and
 * moves it; here the part is taken off and dropped again, shifted by the columns it was off, once.
 */
async function dropOnHole(page: Page, item: string, hole: string, leadA: string): Promise<void> {
  const column = (label: string) => Number(/\d+/.exec(label)![0]);
  const row = hole[0]!;
  let target = column(hole);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const at = await holeOnScreen(page, `${row}${target}`);
    const box = (await canvasOf(page).boundingBox())!;
    await page
      .getByRole('button', { name: item, exact: true })
      .dragTo(canvasOf(page), { targetPosition: { x: at.x - box.x, y: at.y - box.y } });
    const seated = page.getByText(/In the breadboard: A [a-j]\d+/);
    await expect(seated).toBeVisible();
    const text = (await seated.textContent()) ?? '';
    const actual = /A ([a-j]\d+)/.exec(text)![1]!;
    if (actual === leadA) return;
    expect(attempt, `the part landed with lead A in ${actual}, not ${leadA}`).toBe(0);
    await page.getByRole('button', { name: 'Delete (Del)' }).click();
    target += column(leadA) - column(actual);
  }
}

test('open the lab, build a divider with the mouse, read it, save it, reload it, and find it as it was', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'Playwright drives HTML5 drag and drop reliably only in Chromium.',
  );

  // The account is made first, so the bench can be saved to it at the end.
  await registerThroughThePage(page, { next: '/virtual-lab' });

  // 1. Open the laboratory.
  await expect(canvasOf(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Resistor', exact: true })).toBeVisible();
  await shot(page, '01-open');

  // 2. Drag a resistor onto the breadboard. The view is zoomed in a little so that a hole is several pixels wide.
  for (let i = 0; i < 3; i += 1) await page.getByRole('button', { name: 'Zoom in (+)' }).click();
  await dropOnHole(page, 'Resistor', 'e3', 'e1');
  await expect(page.getByRole('heading', { level: 2, name: 'Resistor' })).toBeVisible();
  await expect(page.getByText(/In the breadboard: A e1, B e5/)).toBeVisible();
  await dropOnHole(page, 'Resistor', 'd7', 'd5');
  await expect(page.getByText(/In the breadboard: A d5, B d9/)).toBeVisible();
  const resistance = page.getByLabel(/^Resistance/);
  await resistance.fill('2k');
  await resistance.press('Enter');
  await expect(resistance).toHaveValue('2k');
  await shot(page, '02-resistors-in-the-breadboard');

  // 3. Add a power supply, switch it on and set 9 V.
  await page.getByRole('button', { name: 'DC power supply', exact: true }).dragTo(canvasOf(page));
  await page.getByLabel(/^X/).fill('-170');
  await page.getByLabel(/^X/).press('Enter');
  await page.getByLabel(/^Y/).fill('-80');
  await page.getByLabel(/^Y/).press('Enter');
  await page.getByRole('switch', { name: 'Power' }).check();
  const volts = page.getByLabel(/^Voltage/);
  await volts.fill('9');
  await volts.press('Enter');
  await page.getByRole('button', { name: 'Output off' }).click();
  await expect(page.getByText('Output 9.00 V and 0.000 A. Constant voltage.')).toBeVisible();
  await shot(page, '03-power-supply');

  // 4. Place a multimeter, to the right of the board.
  await page
    .getByRole('button', { name: 'Digital multimeter', exact: true })
    .dragTo(canvasOf(page));
  await page.getByLabel(/^X/).fill('150');
  await page.getByLabel(/^X/).press('Enter');
  await page.getByLabel(/^Y/).fill('-40');
  await page.getByLabel(/^Y/).press('Enter');
  await shot(page, '04-multimeter');

  // 5. Connect wires with the wire tool, by dragging from one socket or hole to another. The view is fitted first.
  await page.getByRole('button', { name: /fit the bench to the window/ }).click();
  await page.getByRole('button', { name: 'Wire (W)' }).click();
  const jack = (instrument: string, name: string) =>
    centreOf(
      page.locator(`[data-object="instrument:${instrument}"] [data-jack="${name}"] circle`).first(),
    );
  const wires: [() => Promise<{ x: number; y: number }>, string][] = [
    [() => jack('i1', 'POS'), 'a1'],
    [() => jack('i1', 'NEG'), 'a9'],
    [() => jack('i2', 'VOHM'), 'b5'],
    [() => jack('i2', 'COM'), 'b9'],
  ];
  for (const [from, hole] of wires) {
    await dragBetween(page, await from(), await holeOnScreen(page, hole));
  }
  await page.getByRole('tab', { name: 'Connections' }).click();
  for (const text of ['PSU1.POS → a1', 'PSU1.NEG → a9', 'DMM1.VΩ → b5', 'DMM1.COM → b9']) {
    await expect(page.getByText(text)).toBeVisible();
  }
  await expect(page.getByText('No problems found')).toBeVisible();
  await shot(page, '05-wires');

  // 6 and 7. The solver has been running since the supply went on: the meter shows what it calculates.
  await page.getByRole('tab', { name: 'Objects' }).click();
  await page
    .getByRole('table', { name: 'Objects on the bench' })
    .getByRole('button', { name: 'DMM1' })
    .click();
  await expect(page.getByText('6.00 V', { exact: true })).toBeVisible();
  await shot(page, '06-measurement');

  // 8. Save the circuit to the account.
  await page.getByRole('button', { name: 'Save to my account' }).click();
  await expect(page.getByText('Saved to your account')).toBeVisible();
  await expect(page).toHaveURL(/\/virtual-lab\?session=/);
  await shot(page, '07-saved');

  // 9 and 10. Reload: the circuit, its connections and the reading are as they were.
  await page.reload();
  await expect(canvasOf(page)).toBeVisible();
  await page.getByRole('tab', { name: 'Objects' }).click();
  const objects = page.getByRole('table', { name: 'Objects on the bench' });
  for (const name of ['R1', 'R2', 'PSU1', 'DMM1']) {
    await expect(objects.getByRole('button', { name })).toBeVisible();
  }
  await page.getByRole('tab', { name: 'Connections' }).click();
  for (const text of ['PSU1.POS → a1', 'PSU1.NEG → a9', 'DMM1.VΩ → b5', 'DMM1.COM → b9']) {
    await expect(page.getByText(text)).toBeVisible();
  }
  await page.getByRole('tab', { name: 'Objects' }).click();
  await objects.getByRole('button', { name: 'R2' }).click();
  await expect(page.getByLabel(/^Resistance/)).toHaveValue('2k');
  await expect(page.getByText(/In the breadboard: A d5, B d9/)).toBeVisible();
  await objects.getByRole('button', { name: 'DMM1' }).click();
  await expect(page.getByText('6.00 V', { exact: true })).toBeVisible();
  await shot(page, '08-reloaded');
});

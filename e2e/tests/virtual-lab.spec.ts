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

test('a series circuit is built in the breadboard from the keyboard, and read back as a connected group', async ({
  page,
}) => {
  await page.goto('/virtual-lab');
  await expect(canvasOf(page)).toBeVisible();

  // A resistor in row e, columns 10 to 14, and an LED in columns 20 and 21.
  await page.getByRole('button', { name: 'Resistor', exact: true }).focus();
  await page.keyboard.press('Enter');
  const resistorHole = page.getByLabel('Hole for lead A');
  await resistorHole.fill('e10');
  await resistorHole.press('Enter');
  await expect(page.getByText('In the breadboard: A e10, B e14')).toBeVisible();

  await page.getByRole('button', { name: 'LED', exact: true }).focus();
  await page.keyboard.press('Enter');
  const ledHole = page.getByLabel('Hole for lead A');
  await ledHole.fill('e20');
  await ledHole.press('Enter');
  await expect(page.getByText('In the breadboard: A e20, K e21')).toBeVisible();

  // Nothing joins them yet: each part is alone in its own columns.
  await page.getByRole('tab', { name: 'Connections' }).click();
  // The LED has a model now, so the check does not say it is left out, and says nothing else either.
  await expect(page.getByText(/has no electrical model yet/)).toHaveCount(0);
  await expect(page.getByText(/in the same strip/)).toHaveCount(0);
  await expect(page.getByText('R1.A', { exact: true })).toBeVisible();
  await expect(page.getByText('D1.A, D1.K')).toHaveCount(0);

  // A jumper from column 14 to column 20 puts the end of the resistor with the anode of the LED.
  await page.getByLabel('From', { exact: true }).fill('a14');
  await page.getByLabel('To', { exact: true }).fill('a20');
  await page.getByRole('button', { name: 'Add wire' }).click();
  await expect(page.getByText('Wire added from a14 to a20.')).toBeVisible();
  await expect(page.getByText('D1.A, R1.B')).toBeVisible();

  // A wire that lands on a lead is refused, in words.
  await page.getByLabel('From', { exact: true }).fill('a30');
  await page.getByLabel('To', { exact: true }).fill('e20');
  await page.getByRole('button', { name: 'Add wire' }).click();
  await expect(page.getByText('That hole is already taken.')).toBeVisible();

  // A wire across the resistor shorts it, and the check says so. (a14 has the first wire's pin in it, so b14.)
  await page.getByLabel('From', { exact: true }).fill('a10');
  await page.getByLabel('To', { exact: true }).fill('b14');
  await page.getByRole('button', { name: 'Add wire' }).click();
  await expect(page.getByText(/R1 has leads \(A, B\) in the same strip/)).toBeVisible();

  // Undo takes the short away again.
  await page.getByRole('button', { name: /^Undo/ }).click();
  await expect(page.getByText(/R1 has leads/)).toHaveCount(0);

  // The console kept what was done, in the names printed on the board.
  await page.getByRole('tab', { name: 'Console' }).click();
  await expect(
    page.getByRole('log', { name: 'Bench log' }).getByText('Wire from a14 to a20.'),
  ).toBeVisible();
});

test('a divider is built with the supply and the meter from the keyboard, and read: loaded 4.76 V, not 5 V', async ({
  page,
}) => {
  await page.goto('/virtual-lab');
  await expect(canvasOf(page)).toBeVisible();

  // Two 1 MΩ resistors in the breadboard, in columns 1 to 5 and 5 to 9.
  for (const hole of ['e1', 'd5']) {
    await page.getByRole('button', { name: 'Resistor', exact: true }).focus();
    await page.keyboard.press('Enter');
    const resistance = page.getByLabel(/^Resistance/);
    await resistance.fill('1M');
    await resistance.press('Enter');
    const field = page.getByLabel('Hole for lead A');
    await field.fill(hole);
    await field.press('Enter');
    await expect(page.getByText(new RegExp(`In the breadboard: A ${hole},`))).toBeVisible();
  }

  // The supply: 10 V, switched on, output on.
  await page.getByRole('button', { name: 'DC power supply', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('switch', { name: 'Power' }).check();
  const volts = page.getByLabel(/^Voltage/);
  await volts.fill('10');
  await volts.press('Enter');
  await page.getByRole('button', { name: 'Output off' }).click();
  await expect(page.getByText('Output 10.00 V and 0.000 A. Constant voltage.')).toBeVisible();

  // The meter, and the four leads, by name.
  await page.getByRole('button', { name: 'Digital multimeter', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('tab', { name: 'Connections' }).click();
  for (const [from, to] of [
    ['PSU1.POS', 'a1'],
    ['PSU1.NEG', 'a9'],
    ['DMM1.VΩ', 'b5'],
    ['DMM1.COM', 'b9'],
  ] as const) {
    await page.getByLabel('From', { exact: true }).fill(from);
    await page.getByLabel('To', { exact: true }).fill(to);
    await page.getByRole('button', { name: 'Add wire' }).click();
    await expect(page.getByText(`Wire added from ${from} to ${to}.`)).toBeVisible();
  }

  // The reading comes from the solver and includes the meter's own 10 MΩ.
  await page.getByRole('tab', { name: 'Objects' }).click();
  await page
    .getByRole('table', { name: 'Objects on the bench' })
    .getByRole('button', { name: 'DMM1' })
    .click();
  await expect(page.getByText('4.76 V', { exact: true })).toBeVisible();
  await expect(page.getByText('Auto range: 40 V.')).toBeVisible();

  // Resistance with the supply on is refused, and the reason is given.
  await page.getByLabel('Function').selectOption('ohm');
  await expect(
    page.getByText('---- A source is switched on in the circuit.', { exact: true }),
  ).toBeVisible();
  await page.getByRole('tab', { name: 'Connections' }).click();
  await expect(
    page.getByText(/is set to measure resistance in a circuit with a source/),
  ).toBeVisible();
});

test('the generator is put into the scope and the meter, and what they show is measured from the solved waveform', async ({
  page,
}) => {
  await page.goto('/virtual-lab');
  await expect(canvasOf(page)).toBeVisible();

  // The generator: 2 V peak, 1 kHz sine, output on.
  await page.getByRole('button', { name: 'Function generator', exact: true }).focus();
  await page.keyboard.press('Enter');
  const amplitude = page.getByRole('textbox', { name: /^Amplitude \(peak\)/ });
  await amplitude.fill('2');
  await amplitude.press('Enter');
  await page.getByRole('button', { name: 'Output off' }).click();
  await expect(page.getByRole('button', { name: 'Output on' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // The scope and the meter, and the leads, by name.
  await page.getByRole('button', { name: 'Oscilloscope', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Digital multimeter', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('tab', { name: 'Connections' }).click();
  for (const [from, to] of [
    ['FG1.OUT', 'a1'],
    ['FG1.GND', 'a2'],
    ['OSC1.CH1', 'b1'],
    ['OSC1.CH1G', 'b2'],
    ['DMM1.VΩ', 'c1'],
    ['DMM1.COM', 'c2'],
  ] as const) {
    await page.getByLabel('From', { exact: true }).fill(from);
    await page.getByLabel('To', { exact: true }).fill(to);
    await page.getByRole('button', { name: 'Add wire' }).click();
    await expect(page.getByText(`Wire added from ${from} to ${to}.`)).toBeVisible();
  }

  // The scope: 1 kHz, 4 V peak to peak, 1.414 V RMS, from the record.
  await page.getByRole('tab', { name: 'Objects' }).click();
  const objects = page.getByRole('table', { name: 'Objects on the bench' });
  await objects.getByRole('button', { name: 'OSC1' }).click();
  await expect(
    page.getByRole('img', { name: /Oscilloscope screen, 1 ms per division/ }),
  ).toBeVisible();
  await expect(page.getByRole('row', { name: /^Peak to peak 4 V$/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /^Frequency 1 kHz$/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /^RMS 1.414 V$/ })).toBeVisible();
  await expect(page.getByText(/Solved in \d+ steps of/)).toBeVisible();

  // Stopping holds the screen, and says so.
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByText(/The screen is held/)).toBeVisible();
  await page.getByRole('button', { name: 'Run' }).click();

  // The meter on AC volts reads the RMS from the phasor and says which method it used.
  await objects.getByRole('button', { name: 'DMM1' }).click();
  await page.getByLabel('Function').selectOption('vac');
  await expect(page.getByText('1.414 V', { exact: true })).toBeVisible();
  await expect(page.getByText(/from the phasors of the circuit at 1 kHz/)).toBeVisible();

  // A second ground clip on another point of the circuit is a ground loop, and the checks say so.
  await page.getByRole('tab', { name: 'Connections' }).click();
  await page.getByLabel('From', { exact: true }).fill('OSC1.CH2G');
  await page.getByLabel('To', { exact: true }).fill('e9');
  await page.getByRole('button', { name: 'Add wire' }).click();
  await expect(page.getByText(/ground clips of OSC1 are on two different points/)).toBeVisible();
});

test('an ammeter across the supply blows its fuse, and the bench keeps the blown fuse after a reload', async ({
  page,
}) => {
  await page.goto('/virtual-lab');
  await page.getByRole('button', { name: 'DC power supply', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('switch', { name: 'Power' }).check();
  await page.getByRole('button', { name: 'Output off' }).click();
  await page.getByRole('button', { name: 'Digital multimeter', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByLabel('Function').selectOption('madc');
  await page.getByRole('tab', { name: 'Connections' }).click();
  for (const [from, to] of [
    ['PSU1.POS', 'a1'],
    ['PSU1.NEG', 'a5'],
    ['DMM1.MA', 'b1'],
    ['DMM1.COM', 'b5'],
  ] as const) {
    await page.getByLabel('From', { exact: true }).fill(from);
    await page.getByLabel('To', { exact: true }).fill(to);
    await page.getByRole('button', { name: 'Add wire' }).click();
    await expect(page.getByText(`Wire added from ${from} to ${to}.`)).toBeVisible();
  }
  await expect(page.getByText(/DMM1 is across two points with only/)).toBeVisible();
  await expect(page.getByText(/The mA fuse of DMM1 is blown/)).toBeVisible();
  await page.getByRole('tab', { name: 'Console' }).click();
  await expect(
    page.getByRole('log', { name: 'Bench log' }).getByText(/The mA fuse of DMM1 blew at/),
  ).toBeVisible();

  // The fuse is part of the saved bench: after a reload it is still open.
  await expect(page.getByText('Kept in this browser')).toBeVisible();
  await page.waitForTimeout(900);
  await page.reload();
  await page.getByRole('tab', { name: 'Connections' }).click();
  await expect(page.getByText(/The mA fuse of DMM1 is blown/)).toBeVisible();
});

test('a lead is drawn with the mouse from one socket to another, and the meter reads the supply', async ({
  page,
}) => {
  await page.goto('/virtual-lab');
  await expect(canvasOf(page)).toBeVisible();
  // The supply and the meter side by side, with the supply on and set to 7.5 V.
  await page.getByRole('button', { name: 'DC power supply', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByLabel(/^X/).fill('-250');
  await page.getByLabel(/^X/).press('Enter');
  await page.getByRole('switch', { name: 'Power' }).check();
  await page.getByLabel(/^Voltage/).fill('7.5');
  await page.getByLabel(/^Voltage/).press('Enter');
  await page.getByRole('button', { name: 'Output off' }).click();
  await page.getByRole('button', { name: 'Digital multimeter', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByLabel(/^X/).fill('100');
  await page.getByLabel(/^X/).press('Enter');

  // Two leads with the wire tool: the plus post to the VΩ socket, the minus post to COM.
  await page.getByRole('button', { name: 'Wire (W)' }).click();
  // The two instruments have a socket called POS or COM each, so they are found one in each instrument.
  await page
    .locator('[data-object="instrument:i1"] [data-jack="POS"] circle')
    .first()
    .click({ force: true });
  await page
    .locator('[data-object="instrument:i2"] [data-jack="VOHM"] circle')
    .first()
    .click({ force: true });
  await page
    .locator('[data-object="instrument:i1"] [data-jack="NEG"] circle')
    .first()
    .click({ force: true });
  await page
    .locator('[data-object="instrument:i2"] [data-jack="COM"] circle')
    .first()
    .click({ force: true });

  await page.getByRole('tab', { name: 'Connections' }).click();
  await expect(page.getByText('PSU1.POS → DMM1.VΩ')).toBeVisible();
  // The browser has a worker, and the bench is calculated in it.
  await expect(page.getByText('Calculated in a worker, off the page.')).toBeVisible();
  await expect(page.getByText('PSU1.NEG → DMM1.COM')).toBeVisible();
  await page.getByRole('tab', { name: 'Objects' }).click();
  await page
    .getByRole('table', { name: 'Objects on the bench' })
    .getByRole('button', { name: 'DMM1' })
    .click();
  await expect(page.getByText('7.50 V', { exact: true })).toBeVisible();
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

      const checkAxe = async () => {
        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze();
        const summary = results.violations.map(
          (v) =>
            `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => n.target.join(' ')).join('\n  ')}`,
        );
        expect(summary, summary.join('\n')).toEqual([]);
      };
      await checkAxe();

      // The same bench with its connections listed: 30 wires, their groups and the wire tool's colours.
      await page.getByRole('button', { name: 'Wire (W)' }).click();
      await page.getByRole('tab', { name: 'Connections' }).click();
      await expect(page.getByRole('heading', { name: 'Connected groups' })).toBeVisible();
      await expect(page.getByRole('button', { name: /^Remove the wire/ })).toHaveCount(30);
      await checkAxe();

      // The scope and the generator, with their controls open.
      await page.getByRole('tab', { name: 'Objects' }).click();
      for (const ref of ['OSC1', 'FG1']) {
        await page
          .getByRole('table', { name: 'Objects on the bench' })
          .getByRole('button', { name: ref })
          .click();
        await expect(
          page.getByLabel('Waveform').or(page.getByLabel('Time per division')),
        ).toBeVisible();
        await checkAxe();
      }

      const unexpected = errors.filter((text) => !/401|Unauthorized/i.test(text));
      expect(unexpected, unexpected.join('\n')).toEqual([]);
    });
  });
}

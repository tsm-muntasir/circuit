import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { BENCH_STORAGE_KEY } from './support/bigBench';

/**
 * The instruments of Phase 5 in real circuits, in a browser. Each bench is built by `packages/lab-core/src/meters/
 * e2eBenches.test.ts` and read from `support/instrumentBenches.json`; that test checks the file against the model. The reading
 * each test expects was worked out by hand from the circuit (see docs/INSTRUMENTS.md section 4), not copied from the screen:
 *
 *   analog voltmeter  10 kohm || 200 kohm = 9.524 kohm; 10 * 9.524 / (10 + 9.524) = 4.878 V, read to 0.04 V: 4.88
 *   analog ammeter    10 V / (1000 + 5 + 0.01) = 9.950 mA, read to 0.02 mA: 9.96
 *   LCR meters        10 mH at 1 kHz: Z = j62.83 ohm, L = 10.00 mH.  100 nF: Z = -j1591.5 ohm, C = 100.0 nF
 *   logic analyzer    a 0 to 5 V square wave at 1 kHz: 1.000 kHz, 1.000 ms, 50 % high
 *   generator, 600 ohm into 1 kohm || 1 Mohm || 10 Mohm: Vpp = 2 * 998.9 / (998.9 + 600) = 1.2495 V, RMS = Vpp / (2 sqrt 2) = 0.4418 V
 *   supply            5 V with a limit of 50 mA across 50 ohm: constant current, 50 mA, 2.50 V
 *
 * Screenshots go to the `screenshots` artifact, at the desktop and the tablet size.
 */
const DIR = 'screenshots';

const benches = JSON.parse(
  readFileSync(new URL('./support/instrumentBenches.json', import.meta.url), 'utf8'),
) as Record<string, unknown>;

const canvasOf = (page: Page) => page.getByRole('application', { name: /Laboratory bench/ });

async function open(page: Page, name: string): Promise<void> {
  await page.addInitScript(
    ([key, value]) => window.localStorage.setItem(key as string, value as string),
    [BENCH_STORAGE_KEY, JSON.stringify(benches[name])],
  );
  await page.goto('/virtual-lab');
  await canvasOf(page).waitFor();
}

/** Selects an instrument from the list of objects, so that its controls and readout are shown. */
async function select(page: Page, ref: string): Promise<void> {
  await page.getByRole('tab', { name: 'Objects' }).click();
  await page
    .getByRole('table', { name: 'Objects on the bench' })
    .getByRole('button', { name: ref, exact: true })
    .click();
}

async function accessible(page: Page): Promise<void> {
  const scan = await new AxeBuilder({ page }).include('.vlab-instrument').analyze();
  expect(scan.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

const SIZES = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 820, height: 1180 },
] as const;

for (const size of SIZES) {
  test.describe(`${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    const shot = async (page: Page, name: string): Promise<void> => {
      await page.locator('.vlab-instrument').first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${DIR}/instruments-${size.name}-${name}.png` });
    };

    test('the analog voltmeter loads the circuit: 4.88 V, not the 5 V the divider has without it', async ({
      page,
    }) => {
      await open(page, 'analogVoltmeter');
      await select(page, 'AV1');
      await expect(page.getByText('4.88 V', { exact: true })).toBeVisible();
      await expect(page.getByText(/The meter changed it by -2\.44 %/)).toBeVisible();
      await expect(page.getByText(/Input resistance 200 kΩ/)).toBeVisible();
      await shot(page, 'voltmeter-20k');
      await accessible(page);
      // 1 kohm per volt: 10 kohm across 10 kohm, a third of the voltage lost.
      await page.getByLabel('Sensitivity', { exact: true }).selectOption('1k');
      await expect(page.getByText('3.32 V', { exact: true })).toBeVisible();
      await expect(page.getByText(/The meter changed it by -33\.33 %/)).toBeVisible();
      await shot(page, 'voltmeter-1k');
    });

    test('the LCR meter reads an inductor and a capacitor, at the frequency the panel says', async ({
      page,
    }) => {
      await open(page, 'lcrMeters');
      await select(page, 'LCR1');
      await expect(page.getByText(/Inductance 10\.00 mH/)).toBeVisible();
      await expect(page.getByText(/Impedance 62\.83 Ω, phase 90\.00°/)).toBeVisible();
      await shot(page, 'lcr-inductor');
      await accessible(page);
      await select(page, 'LCR2');
      await expect(page.getByText(/Capacitance 100\.0 nF/)).toBeVisible();
      await expect(page.getByText(/Impedance 1\.592 kΩ, phase -90\.00°/)).toBeVisible();
      await page.getByLabel('Frequency', { exact: true }).selectOption('10000');
      await expect(page.getByText(/Capacitance 100\.0 nF/)).toBeVisible();
      await expect(page.getByText(/Impedance 159\.2 Ω/)).toBeVisible();
      await shot(page, 'lcr-capacitor');
    });
  });
}

test.describe('desktop instruments', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  const shot = (page: Page, name: string) =>
    page.screenshot({ path: `${DIR}/instruments-desktop-${name}.png` });

  test('the analog ammeter drops 49.8 mV in the loop, and a range that is too small stops the pointer', async ({
    page,
  }) => {
    await open(page, 'analogAmmeter');
    await select(page, 'AA1');
    await expect(page.getByText('9.96 mA', { exact: true })).toBeVisible();
    await expect(page.getByText(/Burden voltage: 49\.8 mV/)).toBeVisible();
    await shot(page, 'ammeter-10mA');
    // 1 mA range: the shunt is 50 ohm, the current 9.52 mA, nearly ten times the scale.
    await page.getByLabel('Range', { exact: true }).selectOption('0.001');
    await expect(page.getByText(/past the end of the scale/)).toBeVisible();
    await shot(page, 'ammeter-overrange');
    await page.getByRole('tab', { name: 'Connections' }).click();
    await expect(page.getByText(/is on a fixed range of 1 mA/).first()).toBeVisible();
  });

  test('the logic analyzer reads 1 kHz, 1 ms and 50 % from the square wave, triggered on its rising edge', async ({
    page,
  }) => {
    await open(page, 'logicAnalyzer');
    await select(page, 'LA1');
    await expect(page.getByTestId('analyzer-screen')).toBeVisible();
    await expect(page.getByTestId('analyzer-screen').locator('[data-lane]')).toHaveCount(1);
    await expect(page.getByText('Triggered.', { exact: true })).toBeVisible();
    await expect(page.getByText(/1 kHz, period 1 ms, high 50\.\d %/)).toBeVisible();
    await shot(page, 'analyzer-timing');
    await accessible(page);
    // State mode lists the states and has no screen.
    await page.getByLabel('Display mode', { exact: true }).selectOption('state');
    await expect(page.getByTestId('analyzer-screen')).toHaveCount(0);
    await expect(page.getByText('States seen')).toBeVisible();
    await shot(page, 'analyzer-state');
  });

  test('the generator at 600 ohm makes a divider with its load: the scope and the meter agree', async ({
    page,
  }) => {
    await open(page, 'generatorImpedance');
    await select(page, 'DMM1');
    await expect(page.getByText('0.442 V', { exact: true })).toBeVisible();
    await select(page, 'FG1');
    await expect(page.getByText('Output impedance 600 Ω.')).toBeVisible();
    await select(page, 'OSC1');
    await expect(page.getByRole('row', { name: /Peak to peak/ }).first()).toContainText(
      /1\.2(5|49|50) V/,
    );
    await expect(page.getByRole('row', { name: /^Peak \d/ }).first()).toContainText(
      /62[45](\.\d)? mV/,
    );
    await shot(page, 'generator-600');
  });

  test('persistence leaves the earlier screens faint when a knob is turned', async ({ page }) => {
    await open(page, 'generatorImpedance');
    await select(page, 'OSC1');
    await page.getByLabel('Persistence', { exact: true }).selectOption('short');
    await select(page, 'FG1');
    const amplitude = page.getByRole('textbox', { name: /^Amplitude/ });
    await amplitude.fill('2');
    await amplitude.blur();
    await select(page, 'OSC1');
    await expect(page.getByTestId('scope-screen').locator('[data-ghost]').first()).toBeAttached();
    await shot(page, 'scope-persistence');
    // Off: the trail goes.
    await page.getByLabel('Persistence', { exact: true }).selectOption('off');
    await expect(page.getByTestId('scope-screen').locator('[data-ghost]')).toHaveCount(0);
  });

  test('the supply limits at 50 mA across 50 ohm: constant current, and the meter reads 2.5 V', async ({
    page,
  }) => {
    await open(page, 'supplyLimit');
    await select(page, 'PSU1');
    await expect(
      page.getByText('Output 2.50 V and 0.050 A. Constant current: the limit is working.'),
    ).toBeVisible();
    await select(page, 'DMM1');
    await expect(page.getByText('2.500 V', { exact: true })).toBeVisible();
    await shot(page, 'supply-limit');
  });
});

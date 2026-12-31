import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { EXPERIMENTS } from '@eee/lab-experiments';
import { playStep } from './support/experimentDriver';

/**
 * Every experiment, built and measured through the page with its scripted solution, one control at a time, to the end:
 * every step ticked, every reading recorded and inside its tolerance, the table full, and the report made.
 */

// The rectifier experiments solve a circuit in time for each reading, which the page does in a worker: a few seconds each, on a slow runner.
test.setTimeout(300_000);

test('the list of experiments passes axe in both themes, and each one is a link', async ({
  page,
}) => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto('/virtual-lab/experiments');
    await expect(page.getByRole('heading', { level: 1, name: 'Experiments' })).toBeVisible();
    for (const e of EXPERIMENTS)
      await expect(page.getByRole('link', { name: e.title, exact: true })).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(
      results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' ')}`),
    ).toEqual([]);
  }
});

// The first experiment, the three with the diode, the Zener diode and the transistor, which have their own symbols, the AC ones with the capacitor, the coupled windings and the AC source, and the analog ones: the amplifier with its junctions and electrolytic capacitors, the op-amp and the Zener curve.
for (const slug of [
  'series-kvl',
  'diode-drop',
  'zener-regulator',
  'transistor-bias',
  'rc-circuit',
  'half-wave-rectifier',
  'capacitor-filter',
  'ce-amplifier',
  'opamp-inverting',
  'zener-characteristics',
]) {
  test(`the page of the experiment ${slug} passes axe in both themes`, async ({ page }) => {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto(`/virtual-lab/experiments/${slug}`);
      await expect(page.getByRole('img', { name: /Circuit diagram of/ })).toBeVisible();
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(
        results.violations.map(
          (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' ')}`,
        ),
      ).toEqual([]);
    }
  });
}

for (const experiment of EXPERIMENTS) {
  test(`${experiment.title}: built and measured through the page, and reported`, async ({
    page,
  }) => {
    await page.goto(`/virtual-lab/experiments/${experiment.slug}`);
    await page.getByRole('button', { name: 'Start the experiment' }).click();
    await expect(page.getByRole('tab', { name: 'Experiment', selected: true })).toBeVisible();
    await expect(page.getByText('Not finished yet.')).toBeVisible();

    for (const step of experiment.solution) await playStep(page, experiment, step);

    // Every step ticked and every reading taken, and the circuit joined as the reference says.
    await expect(page.getByText('Every step is done and every reading is taken.')).toBeVisible();
    await expect(page.getByText('The circuit joins up as the experiment says.')).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: 'To do:' })).toHaveCount(0);

    // The observation table is filled in, and no reading is marked as outside its tolerance.
    await page.getByRole('tab', { name: 'Observations' }).click();
    for (const spec of experiment.tables) {
      const table = page.getByRole('table', { name: spec.title, exact: true });
      await expect(table).toBeVisible();
      for (const row of spec.rows)
        await expect(table.getByRole('rowheader', { name: row.label, exact: true })).toBeVisible();
    }
    await expect(page.getByText('Outside the tolerance of the reading.')).toHaveCount(0);

    // The report is made from it, with the diagram.
    await page.getByRole('tab', { name: 'Report' }).click();
    const frame = page.frameLocator('iframe[title="Preview of the report"]');
    await expect(frame.getByRole('heading', { level: 1 })).toContainText(experiment.title);
    await expect(frame.locator('svg')).toBeVisible();
    for (const task of experiment.tasks)
      await expect(frame.getByText(task.label).first()).toBeVisible();
    await expect(frame.getByText('not recorded')).toHaveCount(0);
  });
}

test('the bench of an experiment passes axe in both themes, with the experiment panel and the report open', async ({
  page,
}) => {
  const experiment = EXPERIMENTS[0]!;
  await page.goto(`/virtual-lab/experiments/${experiment.slug}`);
  await page.getByRole('button', { name: 'Start the experiment' }).click();
  for (const colorScheme of ['light', 'dark'] as const) {
    // Tabs fade between colours. Axe is asked when they have stopped.
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.waitForTimeout(400);
    for (const tab of ['Observations', 'Report', 'Console']) {
      await page.getByRole('tab', { name: tab }).click();
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(
        results.violations.map(
          (v) => `${tab} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' ')}`,
        ),
      ).toEqual([]);
    }
  }
});

test('an experiment is done in assessment mode: no hints or checks, then handed in, with the marks and the bench locked', async ({
  page,
}) => {
  const experiment = EXPERIMENTS[0]!;
  await page.goto(`/virtual-lab/experiments/${experiment.slug}`);
  await page.getByRole('button', { name: 'Start the experiment' }).click();
  await page.getByLabel('Mode').selectOption('assessment');
  await expect(page.getByText(/the checks are not shown until/)).toBeVisible();
  for (const step of experiment.solution) await playStep(page, experiment, step);
  // Nothing says the steps are done, or the circuit is right.
  await expect(page.getByText('Every step is done and every reading is taken.')).toHaveCount(0);
  await expect(page.getByText('The circuit joins up as the experiment says.')).toHaveCount(0);

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Hand in' }).click();
  await expect(page.getByRole('heading', { name: 'Result', exact: true })).toBeVisible();
  await expect(page.getByText(/of 100 marks/)).toBeVisible();
  await expect(page.getByText('It joins up as the reference says.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hand in' })).toHaveCount(0);

  // The result, with its marks, its table of readings and the mistakes, passes axe in both themes. Colours fade
  // between themes, so axe is asked until the page has settled, and says what it found if it never does.
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await expect
      .poll(
        async () => {
          const results = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
            .analyze();
          return results.violations.map(
            (v) =>
              `${colorScheme} ${v.id}: ${v.nodes
                .slice(0, 3)
                .map((n) => `${n.target.join(' ')} ${n.any[0]?.message ?? ''}`)
                .join(' | ')}`,
          );
        },
        { timeout: 8000 },
      )
      .toEqual([]);
  }

  // The report is also a PDF.
  await page.getByRole('tab', { name: 'Report' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download PDF' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(`${experiment.slug}-report.pdf`);
});

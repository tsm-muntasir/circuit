import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Experiment, SolutionStep } from '@eee/lab-experiments';

/**
 * Does a step of a scripted solution with the controls of the page, as a person would: the Objects list to pick a
 * thing, its properties to set it, the Connections tab to add a lead, the experiment panel to record a reading. The
 * same steps finish the experiment in the contract test without a page, so the two cannot drift apart.
 */

async function pick(page: Page, ref: string): Promise<void> {
  await page.getByRole('tab', { name: 'Objects' }).click();
  await page
    .getByRole('table', { name: 'Objects on the bench' })
    .getByRole('button', { name: ref, exact: true })
    .click();
}

export async function playStep(
  page: Page,
  experiment: Experiment,
  step: SolutionStep,
): Promise<void> {
  switch (step.do) {
    case 'seat': {
      await pick(page, step.ref);
      const field = page.getByLabel(/^Hole for lead/);
      await field.fill(step.at);
      await field.press('Enter');
      await expect(page.getByText(new RegExp(`In the breadboard: \\w+ ${step.at},`))).toBeVisible();
      return;
    }
    case 'set': {
      await pick(page, step.ref);
      if (step.key === 'power') {
        await page.getByRole('switch', { name: 'Power' }).setChecked(step.value === true);
      } else if (step.key === 'output') {
        const button = page.getByRole('button', { name: /^Output (on|off)$/ });
        const on = (await button.getAttribute('aria-pressed')) === 'true';
        if (on !== (step.value === true)) await button.click();
        await expect(button).toHaveAttribute('aria-pressed', String(step.value === true));
      } else if (step.key === 'mode') {
        await page.getByLabel('Function').selectOption(String(step.value));
      } else if (step.key === 'shape') {
        // The generator's waveform: a select whose options are valued by the name of the shape.
        await page.getByLabel('Waveform').selectOption(String(step.value));
      } else if (step.key === 'frequency' || step.key === 'amplitude') {
        // A box that takes a number with its unit: "Amplitude is for" beside it is a select, so the role says which.
        const field = page.getByRole('textbox', {
          name: step.key === 'frequency' ? /^Frequency/ : /^Amplitude/,
        });
        await field.fill(String(step.value));
        await field.press('Enter');
        await expect(page.locator('.invalid-feedback')).toHaveCount(0);
      } else if (step.key === 'timeDiv' && step.ref.startsWith('LA')) {
        // The analyzer's time base is a number with its unit, as the generator's frequency is.
        const field = page.getByRole('textbox', { name: /^Time per division/ });
        await field.fill(String(step.value));
        await field.press('Enter');
        await expect(page.locator('.invalid-feedback')).toHaveCount(0);
      } else if (step.key === 'timeDiv') {
        // The time base is a list of the 1-2-5 steps, valued by the number of seconds.
        await page.getByLabel('Time per division').selectOption(String(step.value));
      } else if (step.key === 'model') {
        // The model of a diode, a transistor or a regulator is a choice, valued by its name.
        await page.getByLabel('Model', { exact: true }).selectOption(String(step.value));
      } else if (/^ch[12](Coupling|On)$/.test(step.key)) {
        // Each channel of the scope is a group of its own.
        const channel = page.getByRole('group', { name: new RegExp(`Channel ${step.key[2]}`) });
        if (step.key.endsWith('On'))
          await channel.getByLabel('On', { exact: true }).setChecked(step.value === true);
        else await channel.getByLabel('Coupling').selectOption(String(step.value));
      } else if (typeof step.value === 'boolean') {
        // A setting that is on or off is a box to tick: the switch of a part is Closed.
        await page
          .getByLabel(
            step.key === 'closed' ? /^Closed$/ : step.key === 'level' ? /^Output high/ : step.key,
          )
          .setChecked(step.value);
        // A flip-flop or a counter sees an edge only in a bench that was solved. The next step is taken when this one has been.
        await page.waitForTimeout(150);
        // Any instrument of the experiment that shows a reading: the multimeter, or else the logic analyzer.
        const reader = experiment.start.find(
          (x) => x.do === 'instrument' && (x.type === 'dmm' || x.type === 'la'),
        );
        await pick(page, reader?.do === 'instrument' ? reader.ref : 'DMM1');
        await expect(page.locator('.vlab-readout[aria-busy="false"]').first()).toBeVisible();
      } else {
        const label =
          step.key === 'voltage'
            ? /^Voltage/
            : step.key === 'resistance'
              ? /^Resistance/
              : step.key === 'breakdownVoltage'
                ? /^Breakdown voltage/
                : step.key;
        const field = page.getByLabel(label);
        await field.fill(String(step.value));
        await field.press('Enter');
        await expect(page.locator('.invalid-feedback')).toHaveCount(0);
      }
      return;
    }
    case 'lead': {
      await page.getByRole('tab', { name: 'Connections' }).click();
      await page.getByLabel('From', { exact: true }).fill(step.from);
      await page.getByLabel('To', { exact: true }).fill(step.to);
      await page.getByRole('button', { name: 'Add wire' }).click();
      await expect(page.getByText(`Wire added from ${step.from} to ${step.to}.`)).toBeVisible();
      return;
    }
    case 'unlead': {
      await page.getByRole('tab', { name: 'Connections' }).click();
      await page.getByRole('button', { name: `Remove the wire ${step.from} → ${step.to}` }).click();
      await expect(
        page.getByRole('button', { name: `Remove the wire ${step.from} → ${step.to}` }),
      ).toHaveCount(0);
      return;
    }
    case 'record': {
      const task = experiment.tasks.find((t) => t.id === step.task)!;
      // Its name starts with the words on it, "Record" and then "Record again", so it is found by either.
      const escaped = task.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const button = page.getByRole('button', {
        name: new RegExp(`^Record( again)?: ${escaped}$`),
      });
      // The bench is calculated in a worker, so the button is enabled when the answer has come.
      await expect(button).toBeEnabled({ timeout: 60_000 });
      await button.click();
      await expect(button).toHaveText('Record again');
      return;
    }
    default:
      throw new Error(`The page cannot play a ${step.do} step: it is part of the start.`);
  }
}

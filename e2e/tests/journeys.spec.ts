import { expect, test } from '@playwright/test';
import { canvasFrame, placePart, terminal, wire } from './support/designer';
import { PASSWORD, registerThroughThePage, uniqueEmail } from './support/account';

/** More journeys, end to end. Each one starts from a fresh browser context, so nothing carries over. */

const MAIL_URL = process.env.E2E_MAIL_URL ?? 'http://localhost:8025';

test.describe('the designer, by hand', () => {
  test('a voltage divider built from nothing solves to half the supply', async ({ page }) => {
    await page.goto('/designer');
    const canvas = await canvasFrame(page);
    // Defaults: 5 V and two 1 kΩ resistors, so the middle is 2.5 V and the current is 2.5 mA.
    await placePart(page, 'DC voltage source', canvas.at(0.2, 0.4));
    await placePart(page, 'Resistor', canvas.at(0.45, 0.2));
    await placePart(page, 'Resistor', canvas.at(0.7, 0.4));
    await placePart(page, 'Ground', canvas.at(0.2, 0.75));
    await placePart(page, 'Ground', canvas.at(0.75, 0.75));
    await expect(page.locator('g[data-component-id]')).toHaveCount(5);

    await wire(page, 'V1.P', 'R1.A');
    await wire(page, 'R1.B', 'R2.A');
    await wire(page, 'R2.B', 'GND2.G');
    await wire(page, 'V1.N', 'GND1.G');
    await expect(page.locator('[data-wire-id]')).toHaveCount(4);

    await page.getByRole('tab', { name: 'Analysis' }).click();
    await page.getByRole('button', { name: /Solve/ }).click();
    await expect(page.getByRole('tab', { name: 'Results' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByText('Verified').first()).toBeVisible();
    await expect(page.getByRole('cell', { name: /^2\.5\d* V$/ }).first()).toBeVisible();
    await expect(page.getByRole('cell', { name: /^2\.5\d* mA, P = / }).first()).toBeVisible();
  });

  test('two wires that cross are not connected, only a junction would join them', async ({
    page,
  }) => {
    await page.goto('/designer');
    const canvas = await canvasFrame(page);
    // The wire from the source to R1 runs across the wire from R2 down to its ground. If crossing joined them, the
    // source would be shorted to ground and the circuit would have no answer. Apart, R1 carries 5 V / 1 kΩ = 5 mA.
    await placePart(page, 'DC voltage source', canvas.at(0.15, 0.45));
    await placePart(page, 'Resistor', canvas.at(0.7, 0.7));
    await placePart(page, 'Resistor', canvas.at(0.3, 0.15));
    // The first ground goes straight under R2's right-hand terminal, so that wire runs straight down.
    const r2b = (await terminal(page, 'R2.B').boundingBox())!;
    await placePart(page, 'Ground', {
      x: r2b.x + r2b.width / 2,
      y: canvas.at(0, 0.9).y,
    });
    await placePart(page, 'Ground', canvas.at(0.15, 0.85));
    await placePart(page, 'Ground', canvas.at(0.95, 0.85));

    await wire(page, 'V1.P', 'R1.A'); // across, then down
    await wire(page, 'R2.B', 'GND1.G'); // straight down, through the first wire
    await wire(page, 'R1.B', 'GND3.G');
    await wire(page, 'V1.N', 'GND2.G');

    const ids = await page.locator('[data-wire-id]').evaluateAll((els) =>
      els.map((el) => ({
        id: el.getAttribute('data-wire-id'),
        box: el.getBoundingClientRect().toJSON() as {
          x: number;
          y: number;
          width: number;
          height: number;
        },
      })),
    );
    expect(ids).toHaveLength(4);
    const across = ids[0]!.box;
    const down = ids[1]!.box;
    // The drawing really does have the second wire passing through the first, not beside it.
    expect(down.x).toBeGreaterThan(across.x);
    expect(down.x).toBeLessThan(across.x + across.width);
    expect(down.y).toBeLessThan(across.y);
    expect(down.y + down.height).toBeGreaterThan(across.y);

    await page.getByRole('tab', { name: 'Analysis' }).click();
    await page.getByRole('button', { name: /Solve/ }).click();
    await expect(page.getByText('Verified').first()).toBeVisible();
    await expect(page.getByRole('cell', { name: /^5(\.0+)? mA, P = / }).first()).toBeVisible();
  });

  test('undo and redo take a part off and put it back', async ({ page }) => {
    await page.goto('/designer');
    const canvas = await canvasFrame(page);
    const undo = page.getByRole('button', { name: /^Undo/ });
    const redo = page.getByRole('button', { name: /^Redo/ });
    await expect(undo).toBeDisabled();

    await placePart(page, 'Resistor', canvas.at(0.5, 0.5));
    await expect(page.locator('g[data-component-id]')).toHaveCount(1);
    await expect(undo).toBeEnabled();

    await undo.click();
    await expect(page.locator('g[data-component-id]')).toHaveCount(0);
    await expect(redo).toBeEnabled();

    await redo.click();
    await expect(page.locator('g[data-component-id]')).toHaveCount(1);
    await expect(terminal(page, 'R1.A')).toBeAttached();
  });
});

test('the theme can be switched and is remembered after a reload', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-bs-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-bs-theme', 'dark');
  await page.getByRole('button', { name: 'Light theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-bs-theme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-bs-theme', 'light');
});

test('a lesson is marked as read, and that is remembered after a reload', async ({ page }) => {
  await page.goto('/learning/thevenin');
  const mark = page.getByRole('button', { name: 'Mark as read' });
  await mark.click();
  await expect(page.getByRole('button', { name: 'Marked as read' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.reload();
  await expect(page.getByRole('button', { name: 'Marked as read' })).toBeVisible();
  // The table of contents jumps within the lesson, and the next lesson is a link.
  const toc = page.getByRole('navigation', { name: 'On this page' });
  await expect(toc.getByRole('link').first()).toBeVisible();
  await page.getByRole('button', { name: 'Marked as read' }).click();
  await expect(page.getByRole('button', { name: 'Mark as read' })).toBeVisible();
});

test('a forgotten password is reset with the link that arrives by e-mail', async ({
  page,
  request,
}) => {
  const mail = await request.get(`${MAIL_URL}/api/v1/messages`).catch(() => undefined);
  test.skip(mail === undefined || !mail.ok(), 'The mail server (mailpit) is not reachable here');

  const email = uniqueEmail('e2e-reset');
  const created = await request.post('/api/v1/auth/register', {
    data: { email, password: PASSWORD, displayName: 'Forgetful Student' },
  });
  expect(created.ok()).toBe(true);

  await page.goto('/signin');
  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await page.getByLabel('E-mail address').fill(email);
  await page.getByRole('button', { name: 'Send the link' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Check your e-mail' })).toBeVisible();

  // The mail is sent in the background, so wait for it.
  let link: string | undefined;
  await expect
    .poll(
      async () => {
        const list = (await (await request.get(`${MAIL_URL}/api/v1/messages`)).json()) as {
          messages: { ID: string; Subject: string; To: { Address: string }[] }[];
        };
        const found = list.messages.find(
          (m) => /Reset/i.test(m.Subject) && m.To.some((to) => to.Address === email),
        );
        if (found === undefined) return false;
        const body = (await (
          await request.get(`${MAIL_URL}/api/v1/message/${found.ID}`)
        ).json()) as {
          Text: string;
        };
        link = /https?:\/\/\S+\/reset-password\?token=[A-Za-z0-9_-]+/.exec(body.Text)?.[0];
        return link !== undefined;
      },
      { timeout: 20_000 },
    )
    .toBe(true);

  const newPassword = 'a different long passphrase 2';
  await page.goto(new URL(link!).pathname + new URL(link!).search);
  await page.getByLabel('New password', { exact: true }).fill(newPassword);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Your password has been changed' }),
  ).toBeVisible();

  // The old password no longer works, and the new one does.
  await page.locator('#main-content').getByRole('link', { name: 'Sign in' }).click();
  await page.getByLabel('E-mail address').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByLabel('Password').fill(newPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(
    page.getByRole('button', { name: 'Account menu for Forgetful Student' }),
  ).toBeVisible();

  // A reset link works once.
  await page.goto(new URL(link!).pathname + new URL(link!).search);
  await page.getByLabel('New password', { exact: true }).fill('yet another long passphrase 3');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
});

test.describe('notes and favourites need an account and are kept on it', () => {
  test('a note on a lesson is saved, survives a reload, and can be deleted', async ({ page }) => {
    await registerThroughThePage(page, { next: '/learning/thevenin' });
    const notes = page.getByRole('region', { name: 'Notes' });
    await expect(notes).toBeVisible();
    await expect(notes.getByText('No notes yet.')).toBeVisible();

    await notes.getByRole('button', { name: 'New note' }).click();
    await notes.getByLabel('Title').fill('Check the sign of the source');
    await notes
      .getByLabel('Note')
      .fill('Remove the load first, then find the open-circuit voltage.');
    await notes.getByRole('button', { name: 'Save note' }).click();
    await expect(notes.getByText('Check the sign of the source')).toBeVisible();

    await page.reload();
    await expect(notes.getByText('Check the sign of the source')).toBeVisible();

    page.once('dialog', (d) => void d.accept());
    await notes.getByRole('button', { name: 'Delete' }).click();
    await expect(notes.getByText('No notes yet.')).toBeVisible();
  });

  test('a starred calculator and a starred part are still starred after a reload', async ({
    page,
  }) => {
    await registerThroughThePage(page, { next: '/calculators/resonance' });
    await page
      .getByRole('button', { name: /^Add .* to your favourites$/ })
      .first()
      .click();
    await expect(
      page.getByRole('button', { name: /^Remove .* from your favourites$/ }).first(),
    ).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(
      page.getByRole('button', { name: /^Remove .* from your favourites$/ }).first(),
    ).toBeVisible();

    await page.goto('/designer');
    await page.getByRole('button', { name: 'Add Resistor to your favourites' }).click();
    await expect(page.getByRole('button', { name: 'Favourites', exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Favourites', exact: true })).toBeVisible();
  });
});

import { expect, test } from '@playwright/test';

/** The main journeys, end to end through nginx, the API, the worker threads and PostgreSQL. */

test('the designer solves an example circuit in the browser and shows a verified answer', async ({
  page,
}) => {
  await page.goto('/designer');
  await page.getByLabel('Open an example circuit').selectOption({ label: 'Voltage divider' });
  await page.getByRole('tab', { name: 'Analysis' }).click();
  await page.getByRole('button', { name: /Solve/ }).click();
  // The analysis runs in a Web Worker, which the Content-Security-Policy must allow.
  await expect(page.getByRole('tab', { name: 'Results' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Verified').first()).toBeVisible();
});

test('the Circuit Solver answers golden case 2 through the API', async ({ page, request }) => {
  const res = await request.post('/api/v1/analysis/solve', {
    data: {
      template: 'series-parallel',
      unknown: 'itotal',
      values: { vs: 12, r1: 4, r2: 6, r3: 12 },
    },
  });
  expect(res.ok()).toBe(true);
  const body = (await res.json()) as { status: string; answer: { value: number } };
  expect(body.status).toBe('ok');
  expect(body.answer.value).toBeCloseTo(1.5, 12);

  await page.goto('/solver');
  await page.getByRole('button', { name: /Solve/ }).click();
  await expect(page.getByText('Verified').first()).toBeVisible();
});

test('an account: register, stay signed in across a reload, sign out, sign in', async ({
  page,
}) => {
  const email = `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  const password = 'correct horse battery staple';

  await page.goto('/register?next=/projects');
  await page.getByLabel('Your name').fill('E2E Student');
  await page.getByLabel('E-mail address').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/projects$/);
  await expect(page.getByRole('heading', { level: 1, name: 'My Projects' })).toBeVisible();

  // The access token lives in memory only; after a reload the refresh cookie must restore the session.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'My Projects' })).toBeVisible();

  await page.getByRole('button', { name: 'Account menu for E2E Student' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/projects');
  await expect(page).toHaveURL(/\/signin/);

  await page.getByLabel('E-mail address').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'My Projects' })).toBeVisible();
});

test('a wrong password is refused with a message, not a crash', async ({ page }) => {
  await page.goto('/signin');
  await page.getByLabel('E-mail address').fill('nobody@example.com');
  await page.getByLabel('Password').fill('not the password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(/\/signin/);
});

test('a new project is named in a dialog, opens in the designer and saves to the account', async ({
  page,
}) => {
  const email = `e2e-project-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  await page.goto('/register?next=/projects');
  await page.getByLabel('Your name').fill('E2E Designer');
  await page.getByLabel('E-mail address').fill(email);
  await page.getByLabel('Password').fill('correct horse battery staple');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'My Projects' })).toBeVisible();

  await page.getByRole('button', { name: /New project/ }).click();
  const dialog = page.getByRole('dialog', { name: 'New project' });
  await expect(dialog.getByLabel('Project name')).toBeFocused();
  await dialog.getByLabel('Project name').fill('E2E bridge');
  await dialog.getByRole('button', { name: 'Create' }).click();

  await expect(page).toHaveURL(/\/designer\?project=/);
  // Replacing a non-empty drawing asks first; accept if it does.
  page.on('dialog', (d) => void d.accept());
  await page.getByLabel('Open an example circuit').selectOption({ label: 'Voltage divider' });
  const status = page.getByRole('toolbar').getByRole('status');
  await expect(status).toHaveText(/Unsaved changes|Saving…/);
  await expect(status).toHaveText('Saved to your account', { timeout: 15_000 });

  // The drawing comes back from the server after a reload.
  await page.reload();
  await expect(page.getByText(/Compiled: 3 nodes, 3 elements/)).toBeVisible();

  await page.goto('/projects');
  await expect(page.getByText('E2E bridge').first()).toBeVisible();
});

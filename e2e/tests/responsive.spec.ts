import { expect, test } from '@playwright/test';

/** On a phone-sized screen the sidebar becomes a drawer behind the navigation button. */
test('the navigation opens from the menu button on a small screen', async ({ page }) => {
  await page.goto('/');
  const toggle = page.getByRole('button', { name: 'Toggle navigation' });
  await expect(toggle).toBeVisible();
  await toggle.click();
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav).toBeVisible();
  await nav.getByRole('link', { name: /Calculators/ }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Engineering Calculators' }),
  ).toBeVisible();
});

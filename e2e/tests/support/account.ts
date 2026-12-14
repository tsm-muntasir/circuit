import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

export const PASSWORD = 'correct horse battery staple';

export const uniqueEmail = (prefix: string): string =>
  `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;

/** Create an account through the register page and land on `next`. */
export async function registerThroughThePage(
  page: Page,
  options: { name?: string; email?: string; next?: string } = {},
): Promise<{ email: string; name: string }> {
  const name = options.name ?? 'E2E Student';
  const email = options.email ?? uniqueEmail('e2e');
  await page.goto(`/register?next=${encodeURIComponent(options.next ?? '/projects')}`);
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('E-mail address').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('button', { name: `Account menu for ${name}` })).toBeVisible();
  return { email, name };
}

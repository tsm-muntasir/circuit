import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * Every page, in a real browser served by the production web container, in the light and the dark theme: it
 * renders, logs no errors (a blocked script or style under the Content-Security-Policy shows up here), and axe
 * finds no WCAG 2.1 A or AA problem.
 */
const PAGES: { path: string; heading: RegExp }[] = [
  { path: '/', heading: /./ },
  { path: '/designer', heading: /Circuit Designer/ },
  { path: '/virtual-lab', heading: /Virtual Lab/ },
  { path: '/solver', heading: /Circuit Solver/ },
  { path: '/learning', heading: /Learning Center/ },
  { path: '/learning/thevenin', heading: /Th[eé]venin/ },
  { path: '/practice', heading: /Practice Problems/ },
  { path: '/calculators', heading: /Engineering Calculators/ },
  { path: '/calculators/resonance', heading: /./ },
  { path: '/signin', heading: /Sign in/ },
  { path: '/register', heading: /Create an account/ },
  { path: '/forgot-password', heading: /Forgot your password/ },
  { path: '/reset-password', heading: /Choose a new password/ },
  { path: '/verify-email', heading: /Confirm your e-mail address/ },
  { path: '/simulation', heading: /Run Playback/ },
  { path: '/no-such-page', heading: /Page not found/ },
];

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} theme`, () => {
    // The app follows the system colour scheme until the user picks a theme.
    test.use({ colorScheme });

    for (const { path, heading } of PAGES) {
      test(`${path} renders without errors and passes axe`, async ({ page }) => {
        const errors: string[] = [];
        page.on('console', (message) => {
          if (message.type() === 'error') errors.push(message.text());
        });
        page.on('pageerror', (error) => errors.push(error.message));

        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1, name: heading })).toBeAttached();
        await expect(page.locator('html')).toHaveAttribute('data-bs-theme', colorScheme);
        // The session check on load answers 401 when nobody is signed in. That is expected, not an error.
        const unexpected = errors.filter((text) => !/401|Unauthorized/i.test(text));
        expect(unexpected, unexpected.join('\n')).toEqual([]);

        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze();
        const summary = results.violations.map(
          (v) =>
            `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => n.target.join(' ')).join('\n  ')}`,
        );
        expect(summary, summary.join('\n')).toEqual([]);
      });
    }
  });
}

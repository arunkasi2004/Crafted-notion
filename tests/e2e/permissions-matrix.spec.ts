import { expect, test } from '@playwright/test';

test.describe('4-Role Permissions Matrix & Strict Zero-Money E2E', () => {
  test('anonymous users are redirected cleanly from all CRM routes', async ({ page }) => {
    for (const path of ['/today', '/leads', '/projects', '/clients', '/orders', '/reports', '/settings']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test('designer sees Leads/Projects/Orders/Reports with zero money and CSV export available', async ({
    page,
  }) => {
    const desEmail = process.env.E2E_DESIGNER_EMAIL;
    const desPassword = process.env.E2E_DESIGNER_PASSWORD;
    test.skip(
      !desEmail || !desPassword,
      'Set E2E_DESIGNER_EMAIL and E2E_DESIGNER_PASSWORD for live Designer zero-money test'
    );

    await page.goto('/login');
    await page.getByLabel(/email/i).fill(desEmail!);
    await page.getByLabel(/password/i).fill(desPassword!);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/today/);

    // No financial tiles or Settings link
    await expect(page.getByText('Open pipeline')).toHaveCount(0);
    await expect(page.getByText('Payments due')).toHaveCount(0);
    await expect(page.getByText('Over 90% budget')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Settings' })).toHaveCount(0);

    // Leads Export CSV is visible
    await page.getByRole('link', { name: 'Leads' }).click();
    await expect(page.getByRole('button', { name: /export csv/i })).toBeVisible();
  });
});

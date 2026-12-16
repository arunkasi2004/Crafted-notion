import { expect, test } from '@playwright/test';

test.describe('Phase 4 Schedule & Contractor Scoping Acceptance', () => {
  test('contractor login shows only assigned work and hides studio CRM tabs', async ({
    page,
  }) => {
    const contEmail = process.env.E2E_CONTRACTOR_EMAIL;
    const contPassword = process.env.E2E_CONTRACTOR_PASSWORD;
    test.skip(
      !contEmail || !contPassword,
      'Set E2E_CONTRACTOR_EMAIL and E2E_CONTRACTOR_PASSWORD after creating a contractor login'
    );

    await page.goto('/login');
    await page.getByLabel(/email/i).fill(contEmail!);
    await page.getByLabel(/password/i).fill(contPassword!);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/today/);

    await expect(page.getByRole('heading', { name: /site engineer workspace/i })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Leads' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Orders' })).toHaveCount(0);
  });

  test('owner sees Studio calendar toggle on Today when authenticated', async ({ page }) => {
    const ownerEmail = process.env.E2E_OWNER_EMAIL;
    const ownerPassword = process.env.E2E_OWNER_PASSWORD;
    test.skip(
      !ownerEmail || !ownerPassword,
      'Set E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD for live Today calendar test'
    );

    await page.goto('/login');
    await page.getByLabel(/email/i).fill(ownerEmail!);
    await page.getByLabel(/password/i).fill(ownerPassword!);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page.getByRole('button', { name: /studio calendar/i })).toBeVisible();
  });
});

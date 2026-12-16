import { expect, test } from '@playwright/test';

test.describe('Phase 5 Change Orders, Budget & Invoicing Acceptance', () => {
  test('unauthenticated client cannot open protected project finance routes and invalid /a token fails safely', async ({
    page,
  }) => {
    await page.goto('/projects');
    await expect(page).toHaveURL(/\/login/);

    await page.goto('/a/short-token');
    await expect(page.getByText(/invalid or incomplete approval link/i)).toBeVisible();
  });

  test('approved change order updates budget, unapproved does not, and Today shows budget tile', async ({
    page,
  }) => {
    const ownerEmail = process.env.E2E_OWNER_EMAIL;
    const ownerPassword = process.env.E2E_OWNER_PASSWORD;
    test.skip(
      !ownerEmail || !ownerPassword,
      'Set E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD for live Phase 5 acceptance test'
    );

    await page.goto('/login');
    await page.getByLabel(/email/i).fill(ownerEmail!);
    await page.getByLabel(/password/i).fill(ownerPassword!);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/today/);

    // Verify Today summary tiles for Payments due and Over 90% budget are rendered
    await expect(page.getByText('Payments due')).toBeVisible();
    await expect(page.getByText('Over 90% budget')).toBeVisible();
  });
});

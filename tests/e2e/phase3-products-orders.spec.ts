import { expect, test } from '@playwright/test';

test.describe('Phase 3 Products, Boards & Orders Acceptance', () => {
  test('public board approval route handles short tokens with studio branding', async ({ page }) => {
    await page.goto('/a/short-token');
    await expect(page.getByRole('img', { name: /crafted notion/i })).toBeVisible();
    await expect(page.getByText(/invalid|incomplete/i)).toBeVisible();
  });

  test('orders hub & material estimator work for authenticated user', async ({ page }) => {
    const ownerEmail = process.env.E2E_OWNER_EMAIL;
    const ownerPassword = process.env.E2E_OWNER_PASSWORD;
    test.skip(
      !ownerEmail || !ownerPassword,
      'Set E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD after deploying Phase 3 SQL/functions'
    );

    await page.goto('/login');
    await page.getByLabel(/email/i).fill(ownerEmail!);
    await page.getByLabel(/password/i).fill(ownerPassword!);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/today/);

    await page.goto('/orders');
    await expect(page.getByRole('heading', { name: /orders & catalogue/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /material estimator/i })).toBeVisible();
  });
});

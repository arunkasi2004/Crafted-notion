import { expect, test } from '@playwright/test';

const ownerEmail = process.env.E2E_OWNER_EMAIL;
const ownerPassword = process.env.E2E_OWNER_PASSWORD;

test.describe('Phase 9 Tenders & Vendor Quote Requests (/q/:token)', () => {
  test('public RFQ route handles short or invalid tokens cleanly without horizontal overflow', async ({
    page,
  }) => {
    await page.goto('/q/invalid-token');
    await expect(page.getByText(/quote request unavailable/i)).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflow).toBe(false);
  });

  test('authenticated owner sees Tenders & RFQs tab in Orders', async ({ page }) => {
    test.skip(
      !ownerEmail || !ownerPassword,
      'Set E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD to run authenticated Phase 9 E2E.'
    );

    await page.goto('/login');
    await page.getByLabel('Email').fill(ownerEmail!);
    await page.getByLabel('Password', { exact: true }).fill(ownerPassword!);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/today$/);

    await page.goto('/orders');
    await page.getByRole('tab', { name: /tenders & rfqs/i }).click();
    await expect(page.getByRole('button', { name: /new rfq package/i })).toBeVisible();
  });
});

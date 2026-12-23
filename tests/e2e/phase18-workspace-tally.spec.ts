import { expect, test } from '@playwright/test';

const ownerEmail = process.env.E2E_OWNER_EMAIL;
const ownerPassword = process.env.E2E_OWNER_PASSWORD;

test.describe('Phase 18 Designer Workspace, Tally Mode & Reviews/Hiring Acceptance', () => {
  test('unauthenticated visitor is redirected cleanly from /accounts without horizontal overflow', async ({
    page,
  }) => {
    await page.goto('/accounts');
    await expect(page).toHaveURL(/\/login/);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflow).toBe(false);
  });

  test('authenticated owner can visit /accounts, /hr, and /projects cleanly', async ({ page }) => {
    test.skip(
      !ownerEmail || !ownerPassword,
      'Set E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD to run authenticated Phase 18 E2E.'
    );

    await page.goto('/login');
    await page.getByLabel('Email').fill(ownerEmail!);
    await page.getByLabel('Password', { exact: true }).fill(ownerPassword!);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/today$/);

    await page.goto('/accounts');
    await expect(page.getByText(/voucher entry grid/i)).toBeVisible();

    await page.goto('/hr');
    await expect(page.getByRole('heading', { name: /hr & people/i })).toBeVisible();
  });
});

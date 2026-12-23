import { expect, test } from '@playwright/test';

const ownerEmail = process.env.E2E_OWNER_EMAIL;
const ownerPassword = process.env.E2E_OWNER_PASSWORD;

test.describe('Phase 15 Flexible Roles, Feature Switches & Grouped Menu Acceptance', () => {
  test('unauthenticated visitor is redirected from /hr and /settings cleanly without overflow', async ({
    page,
  }) => {
    await page.goto('/hr');
    await expect(page).toHaveURL(/\/login/);
    const hrOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(hrOverflow).toBe(false);

    await page.goto('/settings');
    await expect(page).toHaveURL(/\/login/);
  });

  test('authenticated owner sees v2.2 feature switches on Settings', async ({ page }) => {
    test.skip(
      !ownerEmail || !ownerPassword,
      'Set E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD to run authenticated Phase 15 E2E.'
    );

    await page.goto('/login');
    await page.getByLabel('Email').fill(ownerEmail!);
    await page.getByLabel('Password', { exact: true }).fill(ownerPassword!);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/today$/);

    await page.goto('/settings');
    await expect(page.getByText(/Studio Desk v2\.2 Feature Switches/i)).toBeVisible();
  });
});

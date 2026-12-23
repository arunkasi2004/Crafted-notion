import { expect, test } from '@playwright/test';

const ownerEmail = process.env.E2E_OWNER_EMAIL;
const ownerPassword = process.env.E2E_OWNER_PASSWORD;

test.describe('Phase 17 Payroll & Statutory Acceptance', () => {
  test('unauthenticated visitor is redirected cleanly from /hr without horizontal overflow', async ({
    page,
  }) => {
    await page.goto('/hr');
    await expect(page).toHaveURL(/\/login/);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflow).toBe(false);
  });

  test('authenticated owner can open /hr and view HR or Payroll feature-gate safely', async ({
    page,
  }) => {
    test.skip(
      !ownerEmail || !ownerPassword,
      'Set E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD to run authenticated Phase 17 E2E.'
    );

    await page.goto('/login');
    await page.getByLabel('Email').fill(ownerEmail!);
    await page.getByLabel('Password', { exact: true }).fill(ownerPassword!);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/today$/);

    await page.goto('/hr');
    await expect(page.getByRole('heading', { name: /hr & people/i })).toBeVisible();

    const payrollTab = page.getByRole('button', { name: /^payroll$/i });
    if (await payrollTab.isVisible()) {
      await payrollTab.click();
      await expect(
        page.getByText(/payroll module is turned off|monthly payroll runs/i)
      ).toBeVisible();
    }
  });
});

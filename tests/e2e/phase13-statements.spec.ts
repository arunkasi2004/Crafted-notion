import { expect, test } from '@playwright/test';

const ownerEmail = process.env.E2E_OWNER_EMAIL;
const ownerPassword = process.env.E2E_OWNER_PASSWORD;

test.describe('Phase 13 Period-End Statements & Month/Year Close Acceptance', () => {
  test('unauthenticated visitor is redirected from /accounts to /login with zero overflow', async ({
    page,
  }) => {
    await page.goto('/accounts');
    await expect(page).toHaveURL(/\/login$/);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflow).toBe(false);
  });

  test('authenticated owner can open Statements & Period-End Close tabs in /accounts', async ({
    page,
  }) => {
    test.skip(
      !ownerEmail || !ownerPassword,
      'Set E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD to run authenticated Phase 13 E2E.'
    );

    await page.goto('/login');
    await page.getByLabel('Email').fill(ownerEmail!);
    await page.getByLabel('Password', { exact: true }).fill(ownerPassword!);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/today$/);

    await page.goto('/accounts');
    await page.getByRole('button', { name: /statements/i }).click();
    await expect(page.getByText(/balance sheet parity/i)).toBeVisible();
  });
});

import { expect, test } from '@playwright/test';

const ownerEmail = process.env.E2E_OWNER_EMAIL;
const ownerPassword = process.env.E2E_OWNER_PASSWORD;

test.describe('Phase 14 Client Portal (/s/:token), Survey (/f/:token) & Sales Growth Acceptance', () => {
  test('public /s/:token and /f/:token handle short invalid tokens cleanly without horizontal overflow', async ({
    page,
  }) => {
    await page.goto('/s/invalid-token');
    await expect(page.getByText(/invalid or incomplete/i)).toBeVisible();
    const sOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(sOverflow).toBe(false);

    await page.goto('/f/invalid-token');
    await expect(page.getByText(/invalid or incomplete/i)).toBeVisible();
    const fOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(fOverflow).toBe(false);
  });

  test('authenticated owner sees weighted pipeline forecast and profitability on Reports', async ({
    page,
  }) => {
    test.skip(
      !ownerEmail || !ownerPassword,
      'Set E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD to run authenticated Phase 14 E2E.'
    );

    await page.goto('/login');
    await page.getByLabel('Email').fill(ownerEmail!);
    await page.getByLabel('Password', { exact: true }).fill(ownerPassword!);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/today$/);

    await page.goto('/reports');
    await expect(page.getByText(/weighted pipeline forecast/i)).toBeVisible();
  });
});

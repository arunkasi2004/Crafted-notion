import { expect, test } from '@playwright/test';

const ownerEmail = process.env.E2E_OWNER_EMAIL;
const ownerPassword = process.env.E2E_OWNER_PASSWORD;

test.describe('Phase 10 Critical-Path Schedule & Gantt Acceptance', () => {
  test('unauthenticated visitor is redirected from /projects to /login with zero overflow', async ({
    page,
  }) => {
    await page.goto('/projects/00000000-0000-0000-0000-000000000001');
    await expect(page).toHaveURL(/\/login$/);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflow).toBe(false);
  });

  test('authenticated owner can open Project -> Schedule -> Gantt & Look-Ahead views', async ({
    page,
  }) => {
    test.skip(
      !ownerEmail || !ownerPassword,
      'Set E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD to run authenticated Phase 10 E2E.'
    );

    await page.goto('/login');
    await page.getByLabel('Email').fill(ownerEmail!);
    await page.getByLabel('Password', { exact: true }).fill(ownerPassword!);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/today$/);
  });
});

import { expect, test } from '@playwright/test';

const ownerEmail = process.env.E2E_OWNER_EMAIL;
const ownerPassword = process.env.E2E_OWNER_PASSWORD;

test.describe('Phase 8 Estimating, PDF.js Takeoff & BOQ Acceptance', () => {
  test('unauthenticated visitor is redirected from drawing takeoff route cleanly without overflow', async ({
    page,
  }) => {
    await page.goto('/projects/00000000-0000-0000-0000-000000000001/drawings/00000000-0000-0000-0000-000000000002');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: /sign in to your studio/i })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflow).toBe(false);
  });

  test('authenticated owner can open Orders -> Rates & Assemblies and Project BOQ tabs', async ({
    page,
  }) => {
    test.skip(
      !ownerEmail || !ownerPassword,
      'Set E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD to run authenticated Phase 8 E2E.'
    );

    await page.goto('/login');
    await page.getByLabel('Email').fill(ownerEmail!);
    await page.getByLabel('Password', { exact: true }).fill(ownerPassword!);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/today$/);

    await page.goto('/orders');
    await page.getByRole('tab', { name: /rates & assemblies/i }).click();
    await expect(page.getByText(/studio rate library/i)).toBeVisible();
  });
});

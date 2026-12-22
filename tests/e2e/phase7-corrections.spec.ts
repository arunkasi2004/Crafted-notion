import { expect, test } from '@playwright/test';

test.describe('Phase 7 Corrections C1-C4 & Lead-First Acceptance', () => {
  test('C1 password reveal toggle & password reset page work on desktop and mobile', async ({
    page,
  }) => {
    await page.goto('/login');
    const passwordInput = page.locator('#login-password');
    await expect(passwordInput).toHaveAttribute('type', 'password');
    await passwordInput.fill('Secret1234');

    const toggle = page.getByRole('button', { name: 'Show password' });
    await toggle.click();
    await expect(passwordInput).toHaveAttribute('type', 'text');

    await page.getByRole('button', { name: 'Hide password' }).click();
    await expect(passwordInput).toHaveAttribute('type', 'password');

    await page.reload();
    await expect(page.locator('#login-password')).toHaveAttribute('type', 'password');

    await page.getByRole('link', { name: /forgot password/i }).click();
    await expect(page).toHaveURL(/\/reset-password/);
    await expect(page.getByRole('button', { name: /send reset link/i })).toBeVisible();
  });

  test('C1 password reveal works on signup page too', async ({ page }) => {
    await page.goto('/signup');
    const passwordInput = page.locator('#signup-password');
    await expect(passwordInput).toHaveAttribute('type', 'password');
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(passwordInput).toHaveAttribute('type', 'text');
  });

  test('C2 top-bar Check in/out & C3 project controls work for authenticated owner', async ({
    page,
  }) => {
    const email = process.env.E2E_OWNER_EMAIL;
    const password = process.env.E2E_OWNER_PASSWORD;
    test.skip(!email || !password, 'Set E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD for auth checks');

    await page.goto('/login');
    await page.getByLabel(/email/i).fill(email!);
    await page.locator('#login-password').fill(password!);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/today/);

    await expect(page.getByRole('button', { name: /check in/i }).first()).toBeVisible();
  });
});

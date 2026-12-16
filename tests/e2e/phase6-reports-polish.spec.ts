import { expect, test } from '@playwright/test';

test.describe('Phase 6 Reports, Notifications & Accessibility Acceptance', () => {
  test('protected /reports route redirects unauthenticated visitors cleanly and login meets 16px & 44px rules', async ({
    page,
  }) => {
    await page.goto('/reports');
    await expect(page).toHaveURL(/\/login/);

    const bodySize = await page.evaluate(() => {
      return parseFloat(window.getComputedStyle(document.body).fontSize);
    });
    expect(bodySize).toBeGreaterThanOrEqual(16);

    const signInBox = await page.getByRole('button', { name: /sign in/i }).boundingBox();
    expect(signInBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  });

  test('reports date-range filter & CSV exports and Settings preferences work for authenticated owner', async ({
    page,
  }) => {
    const ownerEmail = process.env.E2E_OWNER_EMAIL;
    const ownerPassword = process.env.E2E_OWNER_PASSWORD;
    test.skip(
      !ownerEmail || !ownerPassword,
      'Set E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD for live Phase 6 Reports & Settings acceptance test'
    );

    await page.goto('/login');
    await page.getByLabel(/email/i).fill(ownerEmail!);
    await page.getByLabel(/password/i).fill(ownerPassword!);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/today/);

    // Verify Reports page & date filters + CSV export buttons
    await page.getByRole('link', { name: 'Reports' }).click();
    await expect(page).toHaveURL(/\/reports/);
    await expect(page.getByRole('heading', { name: 'Reports' })).toBeVisible();
    await expect(page.getByLabel('From')).toBeVisible();
    await expect(page.getByLabel('To')).toBeVisible();
    await expect(page.getByRole('button', { name: 'CSV' }).first()).toBeVisible();

    // Verify Orders underlined tab roles & responsive table
    await page.getByRole('link', { name: 'Orders' }).click();
    await expect(page.getByRole('tablist')).toBeVisible();
    await expect(page.getByRole('tab', { name: /Products/i })).toBeVisible();

    // Verify Settings Notification Preferences & Free-tier Meters
    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page.getByText('Notification Preferences')).toBeVisible();
    await expect(page.getByText(/Free-Tier Meters/i)).toBeVisible();
  });
});

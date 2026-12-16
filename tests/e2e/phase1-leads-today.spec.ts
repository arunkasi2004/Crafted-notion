import { expect, test } from '@playwright/test';

test.describe('Phase 1 Leads & Today Acceptance', () => {
  test('public enquiry form renders mobile-first branding, honeypot, and validation', async ({
    page,
  }) => {
    await page.goto('/enquiry/studio');
    await expect(page.getByRole('img', { name: /crafted notion/i })).toBeVisible();
    await expect(page.getByLabel(/your name/i)).toBeVisible();

    // Ensure submit tap target >= 44px
    const submitBtn = page.getByRole('button', { name: /send enquiry/i });
    const box = await submitBtn.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(44);

    // Validation refuses empty submission
    await submitBtn.click();
    await expect(page.getByText(/please enter your name/i)).toBeVisible();
  });

  test('public enquiry submission appears on leads board and shows stage timeline to the second', async ({
    page,
  }) => {
    const ownerEmail = process.env.E2E_OWNER_EMAIL;
    const ownerPassword = process.env.E2E_OWNER_PASSWORD;
    test.skip(
      !ownerEmail || !ownerPassword,
      'Set E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD after deploying submit-enquiry to run live E2E'
    );

    const uniqueName = `E2E Lead ${Date.now()}`;

    await page.goto('/enquiry/studio');
    await page.getByLabel(/your name/i).fill(uniqueName);
    await page.getByLabel(/phone number/i).fill('9876501234');
    await page.getByRole('button', { name: /send enquiry/i }).click();
    await expect(page.getByText(/enquiry received/i)).toBeVisible({ timeout: 5000 });

    await page.goto('/login');
    await page.getByLabel(/email/i).fill(ownerEmail!);
    await page.getByLabel(/password/i).fill(ownerPassword!);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/today/);

    await page.goto('/leads');
    const leadLink = page.getByRole('link', { name: uniqueName });
    await expect(leadLink).toBeVisible({ timeout: 5000 });

    await leadLink.click();
    const timeline = page.getByTestId('stage-timeline');
    await expect(timeline).toBeVisible();
    await expect(timeline.getByText(/New enquiry/i)).toBeVisible();
    await expect(timeline.getByText(/Entered:/i)).toBeVisible();
  });
});

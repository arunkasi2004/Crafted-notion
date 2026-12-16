import { expect, test } from '@playwright/test';

test.describe('Phase 0 Foundation Acceptance', () => {
  test('unauthenticated visitor sees Crafted Notion - Studio CRM login with >=16px body text', async ({
    page,
  }) => {
    await page.goto('/today');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: /sign in to your studio/i })).toBeVisible();
    await expect(page.getByRole('img', { name: /crafted notion/i })).toBeVisible();

    const bodyFontSize = await page.evaluate(() => {
      return parseFloat(window.getComputedStyle(document.body).fontSize);
    });
    expect(bodyFontSize).toBeGreaterThanOrEqual(16);
  });

  test('signup page renders Owner first-user notice and >=44px tap targets', async ({ page }) => {
    await page.goto('/signup');
    await expect(page.getByText(/first user to register automatically becomes/i)).toBeVisible();

    const submitBtn = page.getByRole('button', { name: /create account/i });
    const box = await submitBtn.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  });

  test('unauthenticated requests to Supabase REST tables are refused when configured', async ({
    request,
  }) => {
    const supabaseUrl = process.env.VITE_SUPABASE_URL;
    const anonKey = process.env.VITE_SUPABASE_ANON_KEY;
    test.skip(!supabaseUrl || !anonKey, 'Supabase env vars not set for live REST check');

    for (const table of ['profiles', 'settings', 'lookup_values', 'audit_log']) {
      const response = await request.get(`${supabaseUrl}/rest/v1/${table}?select=*`, {
        headers: {
          apikey: anonKey!,
          Authorization: `Bearer ${anonKey!}`,
          Connection: 'close',
        },
      });
      if (response.ok()) {
        const body = await response.json();
        expect(body).toEqual([]);
      } else {
        expect([401, 403]).toContain(response.status());
      }
    }
  });
});

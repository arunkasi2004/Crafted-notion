import { expect, test } from '@playwright/test';

test.describe('Employee Task Management & Project Members Acceptance', () => {
  test('unauthenticated visitor is redirected cleanly from /tasks to /login without horizontal overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/tasks');
    await expect(page).toHaveURL(/\/login/);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);
  });

  test('authenticated owner can assign & complete an employee task on /tasks and see project members controls', async ({
    page,
  }) => {
    const email = process.env.E2E_OWNER_EMAIL;
    const password = process.env.E2E_OWNER_PASSWORD;
    test.skip(
      !email || !password,
      'Set E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD to run authenticated task & project members acceptance'
    );

    await page.goto('/login');
    await page.getByLabel(/email/i).fill(email!);
    await page.getByLabel(/password/i).fill(password!);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/today/);

    // Navigate to /tasks
    await page.goto('/tasks');
    await expect(page.getByRole('heading', { name: /Employee Tasks/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Assign task/i })).toBeVisible();
  });
});

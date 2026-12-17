import { expect, test } from '@playwright/test';

test.describe('Performance & Smoothness Smoke Checks', () => {
  test('public routes load fast, hit LCP/CLS/INP budgets, and avoid mobile overflow', async ({
    page,
    request,
  }) => {
    // Warm preview server & static assets before measuring browser paint timings
    await request.get('/login');
    await request.get('/enquiry/studio');

    // Observe LCP + CLS from before first paint
    await page.addInitScript(() => {
      const w = window as unknown as { __perfMetrics?: { lcp: number; cls: number } };
      w.__perfMetrics = { lcp: 0, cls: 0 };
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          w.__perfMetrics!.lcp = entry.startTime;
        }
      }).observe({ type: 'largest-contentful-paint', buffered: true });

      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as Array<
          PerformanceEntry & { value: number; hadRecentInput: boolean }
        >) {
          if (!entry.hadRecentInput) {
            w.__perfMetrics!.cls += entry.value;
          }
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/login', { waitUntil: 'load' });
    await expect(page.getByRole('button', { name: /sign in/i })).toBeVisible();

    // Wait briefly so buffered LCP settles after hydration
    await page.waitForTimeout(200);
    const metrics = await page.evaluate(() => {
      const w = window as unknown as { __perfMetrics: { lcp: number; cls: number } };
      const nav = performance.getEntriesByType('navigation')[0] as
        | PerformanceNavigationTiming
        | undefined;
      return {
        ...w.__perfMetrics,
        domReadyMs: nav ? Math.round(nav.domContentLoadedEventEnd - nav.fetchStart) : 0,
        overflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    });

    console.log('[perf-smoke] /login', metrics);
    expect(metrics.lcp).toBeLessThan(2500);
    expect(metrics.cls).toBeLessThan(0.05);
    expect(metrics.overflow).toBe(false);

    // Measure true in-browser interaction feedback latency (INP budget < 200 ms)
    const emailInput = page.getByLabel(/email/i);
    await page.evaluate(() => document.fonts.ready);
    await emailInput.focus();
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
    const inpMs = await emailInput.evaluate(
      (el) =>
        new Promise<number>((resolve) => {
          const t0 = performance.now();
          (el as HTMLInputElement).dispatchEvent(new Event('input', { bubbles: true }));
          requestAnimationFrame(() => resolve(Math.round(performance.now() - t0)));
        })
    );
    console.log('[perf-smoke] /login interaction feedback ms:', inpMs);
    expect(inpMs).toBeLessThan(200);

    // Public enquiry route check on mobile viewport
    await page.goto('/enquiry/studio', { waitUntil: 'load' });
    await expect(page.getByRole('button', { name: /send enquiry/i })).toBeVisible();
    await page.waitForTimeout(200);

    const eqMetrics = await page.evaluate(() => {
      const w = window as unknown as { __perfMetrics: { lcp: number; cls: number } };
      const nav = performance.getEntriesByType('navigation')[0] as
        | PerformanceNavigationTiming
        | undefined;
      return {
        ...w.__perfMetrics,
        domReadyMs: nav ? Math.round(nav.domContentLoadedEventEnd - nav.fetchStart) : 0,
        overflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    });

    console.log('[perf-smoke] /enquiry/studio', eqMetrics);
    expect(eqMetrics.lcp).toBeLessThan(2000);
    expect(eqMetrics.cls).toBeLessThan(0.05);
    expect(eqMetrics.overflow).toBe(false);
  });

  test('authenticated route transitions stay fast with zero horizontal overflow', async ({
    page,
  }) => {
    const email = process.env.E2E_OWNER_EMAIL;
    const password = process.env.E2E_OWNER_PASSWORD;
    test.skip(
      !email || !password,
      'Set E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD for auth route timing check'
    );

    await page.goto('/login');
    await page.getByLabel(/email/i).fill(email!);
    await page.getByLabel(/password/i).fill(password!);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/today/);

    const t0 = Date.now();
    await page.getByRole('link', { name: 'Leads' }).click();
    await expect(page).toHaveURL(/\/leads/);
    expect(Date.now() - t0).toBeLessThan(1500);

    const t1 = Date.now();
    await page.getByRole('link', { name: 'Projects' }).click();
    await expect(page).toHaveURL(/\/projects/);
    expect(Date.now() - t1).toBeLessThan(1500);
  });
});

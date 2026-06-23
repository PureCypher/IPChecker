import { test, expect } from '@playwright/test';

/**
 * Smoke test: navigate to the Geofence tab and verify the form is reachable.
 * Stops short of a real network check because Playwright cannot guarantee
 * working Tor circuits in CI; the unit and integration suites cover that.
 */
test('Geofence tab renders the form', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Geofence/i }).click();
  await expect(page.getByLabel(/URL to check/i)).toBeVisible();
  await expect(page.getByRole('button', { name: /Check geofence/i })).toBeVisible();
});

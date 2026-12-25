import { waitForHydration } from '@nuxt/test-utils/e2e';
import type { Page } from 'playwright-core';

/**
 * Reload the current page and wait for Nuxt hydration. Use instead of `page.reload()`:
 * it returns as soon as the server-rendered markup is visible, and clicks on that
 * markup before hydration are silently lost (or submit forms natively).
 */
export async function reloadHydrated(page: Page): Promise<void> {
  await page.reload();
  await waitForHydration(page, page.url(), 'hydration');
}

/**
 * Open `address` without waiting for hydration, for a test that asserts the server-rendered
 * markup itself. Every other navigation passes `{ waitUntil: 'hydration' }`.
 */
export async function gotoServerRendered(page: Page, address: string): Promise<void> {
  await page.goto(address);
}

/**
 * Fill the login form and wait until the authenticated shell is visible.
 */
export async function loginAs(
  page: Page,
  email: string,
  password = 'secret',
  options: { width?: number; height?: number } = {},
): Promise<Page> {
  await page.setViewportSize({
    width: options.width ?? 1280,
    height: options.height ?? 800,
  });
  await page.locator('[data-testid="email"] input, [data-testid="email"]').first().fill(email);
  await page
    .locator('[data-testid="password"] input, [data-testid="password"]')
    .first()
    .fill(password);
  await page.click('[data-testid="login-button"]');
  await page.waitForSelector('[data-testid="app-topbar"]');
  return page;
}

/** Stores an API key for a Tracker in this browser, where the Tracker connection looks it up. */
export async function seedApiKey(page: Page, trackerId: string): Promise<void> {
  await page.evaluate((key) => window.localStorage.setItem(key, 'e2e-api-key'), `rsc:${trackerId}`);
}

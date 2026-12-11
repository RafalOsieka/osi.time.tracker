import { expect, it } from 'vitest';
import { createPage } from '@nuxt/test-utils/e2e';
import { requireBrowser } from '../harness/guards';
import { provisionDatabase } from '../harness/database';
import { seedUser } from '../helpers/seed';
import { loginAs, reloadHydrated } from '../helpers/ui';
import { setupServer } from '../harness/setup-server';
import { apiLogin } from '../helpers/auth';
import { createTracker } from '../helpers/http';

const describeShell = requireBrowser();

describeShell('authenticated shell navigation', async () => {
  const dbUrl = await provisionDatabase();
  await setupServer({ databaseUrl: dbUrl, browser: true });

  async function openAuthed() {
    const user = await seedUser(dbUrl, { displayName: 'shelluser' });
    const page = await createPage('/');
    await loginAs(page, user.email, user.password);
    await page.waitForSelector('[data-testid="app-sidebar"]');
    return page;
  }

  it('shell renders top bar and sidebar after login', async () => {
    const page = await openAuthed();
    expect(await page.locator('[data-testid="app-topbar"]').isVisible()).toBe(true);
    expect(await page.locator('[data-testid="app-sidebar"]').isVisible()).toBe(true);
  });

  it('a sidebar link opens its page and marks only that link as current', async () => {
    const page = await openAuthed();
    const current = page.locator('[data-testid="app-sidebar"] [aria-current="page"]');

    await page.click('[data-testid="app-sidebar"] a[href="/reports/monthly"]');
    await page.waitForSelector('[data-testid="reports-monthly"]');
    expect(await current.count()).toBe(1);
    expect(await current.getAttribute('href')).toBe('/reports/monthly');

    await page.click('[data-testid="app-sidebar"] a[href="/"]');
    await page.waitForSelector('[data-testid="dashboard-page"]');
    expect(new URL(page.url()).pathname).toBe('/');
    expect(await current.count()).toBe(1);
    expect(await current.getAttribute('href')).toBe('/');
  });

  it('opens extension status details from the collapsed rail and on a touch viewport', async () => {
    const user = await seedUser(dbUrl, { displayName: 'shellextuser' });
    const { jar, token } = await apiLogin(user.email, user.password);
    await createTracker(jar, token, 'Direct Shell Tracker ' + Date.now());
    const page = await createPage('/');
    await loginAs(page, user.email, user.password, { width: 390, height: 844 });
    await page.locator('[data-testid="app-topbar"] [data-slot="toggle"]').click();
    const mobileFooter = page.locator('[data-testid="extension-status-footer"]:visible');
    await mobileFooter.waitFor();
    await mobileFooter.locator('[data-testid="extension-status-trigger"]').click();
    await page.waitForSelector('[data-testid="extension-status-popover"]');
    await page.keyboard.press('Escape');

    const desktop = await createPage('/');
    await loginAs(desktop, user.email, user.password, { height: 900 });
    await desktop.waitForSelector('[data-testid="sidebar-collapse"]');
    await desktop.click('[data-testid="sidebar-collapse"]');
    await desktop.waitForSelector('[data-testid="extension-status-trigger"]');
    expect(await desktop.locator('[data-testid="extension-status-label"]').count()).toBe(0);
    await desktop.locator('[data-testid="extension-status-trigger"]').focus();
    await desktop.waitForSelector('[data-testid="extension-status-popover"]');
    await desktop.close();
    await page.close();
  });

  it('logout is reachable via the sidebar account menu', async () => {
    const page = await openAuthed();
    await page.waitForSelector('[data-testid="app-user-footer"]');
    expect(await page.locator('[data-testid="app-user-footer-primary"]').textContent()).toMatch(
      /shelluser/i,
    );
    await page.click('[data-testid="app-user-footer-trigger"]');
    await page
      .getByRole('menuitem', { name: /log.?out/i })
      .first()
      .click();
    await page.waitForSelector('[data-testid="login-form"]');
  });

  it('switches the theme from the account menu with the keyboard and keeps it after reload', async () => {
    const page = await openAuthed();
    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForSelector('[data-testid="app-user-footer"]');

    await page.focus('[data-testid="app-user-footer-trigger"]');
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu').first();
    await menu.waitFor();
    // Profile and Theme come first; language never appears in the account menu.
    expect(await menu.getByRole('menuitem', { name: 'Profile' }).count()).toBe(1);
    expect(await menu.getByText(/English|Polish|Language/).count()).toBe(0);

    const theme = menu.getByRole('menuitem', { name: 'Theme' });
    await theme.focus();
    await page.keyboard.press('ArrowRight');
    const dark = page.getByRole('menuitemcheckbox', { name: 'Dark' });
    await dark.waitFor();
    await dark.focus();
    await page.keyboard.press('Enter');

    await expect.poll(() => page.locator('html').getAttribute('class')).toContain('dark');
    expect(await dark.getAttribute('aria-checked')).toBe('true');

    await reloadHydrated(page);
    await page.waitForSelector('[data-testid="app-sidebar"]');
    expect(await page.locator('html').getAttribute('class')).toContain('dark');
  });
});

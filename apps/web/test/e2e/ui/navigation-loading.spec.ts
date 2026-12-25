import { expect, it } from 'vitest';
import { createPage } from '@nuxt/test-utils/e2e';
import { url } from '../helpers/url';
import { requireBrowser } from '../harness/guards';
import { provisionDatabase } from '../harness/database';
import { seedUser } from '../helpers/seed';
import { loginAs as fillLogin } from '../helpers/ui';
import { setupServer } from '../harness/setup-server';

const describeNavigationLoading = requireBrowser();

/**
 * Client navigation never waits for page data: with the destination's
 * request held back, the page is already on screen with its loading state.
 */
describeNavigationLoading('client navigation with slow page data', async () => {
  const dbUrl = await provisionDatabase();
  const user = await seedUser(dbUrl, { displayName: 'navloading' });
  await setupServer({ databaseUrl: dbUrl, browser: true });

  async function openProjects() {
    const page = await createPage('/');
    await fillLogin(page, user.email, user.password);
    await page.goto(url('/projects'), { waitUntil: 'hydration' });
    await page.waitForSelector('[data-testid="projects-page"]');
    return page;
  }

  type BrowserPage = Awaited<ReturnType<typeof openProjects>>;

  /** Holds every request matching `pattern` until the returned release is called. */
  async function holdRequests(page: BrowserPage, pattern: string) {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(pattern, async (route) => {
      await gate;
      await route.continue();
    });
    return release;
  }

  // Each page's loading state itself is a nuxt test; this pins that client navigation shows it.
  it.each([
    {
      href: '/timer',
      request: '**/api/time-entries/feed**',
      loading: 'timer-view-loading',
      loaded: 'timer-view-never-tracked',
    },
    {
      href: '/',
      request: '**/api/dashboard**',
      loading: 'dashboard-loading',
      loaded: 'dashboard-empty-account',
    },
    {
      href: '/reports/monthly',
      request: '**/api/reports/monthly**',
      loading: 'reports-monthly-table',
      loaded: 'reports-monthly-empty',
    },
  ])(
    'opens $href with its loading state before its data answers',
    async ({ href, request, loading, loaded }) => {
      const page = await openProjects();
      const release = await holdRequests(page, request);

      await page.click(`[data-testid="app-sidebar"] a[href="${href}"]`);
      await page.waitForSelector(`[data-testid="${loading}"]`);
      expect(await page.locator(`[data-testid="${loaded}"]`).count()).toBe(0);

      release();
      await page.waitForSelector(`[data-testid="${loaded}"]`);
      expect(await page.locator(`[data-testid="${loading}"]`).count()).toBe(0);
      await page.close();
    },
  );
});

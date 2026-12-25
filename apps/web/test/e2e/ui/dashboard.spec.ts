import { expect, it } from 'vitest';
import { createPage } from '@nuxt/test-utils/e2e';
import type { Page } from 'playwright-core';
import { Temporal } from 'temporal-polyfill';
import { z } from 'zod';
import { requireBrowser } from '../harness/guards';
import { provisionDatabase } from '../harness/database';
import { setupServer } from '../harness/setup-server';
import { apiLogin, patchTimezone } from '../helpers/auth';
import { zoneAwayFromMidnight } from '../helpers/fixtures';
import { createProject, createTracker, startEntry } from '../helpers/http';
import { seedUser } from '../helpers/seed';
import { loginAs, reloadHydrated } from '../helpers/ui';
import { url } from '../helpers/url';

const describeDashboardUi = requireBrowser();

async function waitForLabel(page: Page, label: string): Promise<void> {
  await page
    .locator('[data-testid="dashboard-period-label"]', {
      hasText: new RegExp(`^\\s*${label}\\s*$`),
    })
    .waitFor();
  await page.waitForSelector('[data-testid="dashboard-summary"]');
}

function total(page: Page): Promise<string | null> {
  return page.textContent('[data-testid="dashboard-total"]');
}

function groupRows(page: Page): Promise<Array<Array<string>>> {
  return page
    .locator('[data-testid="dashboard-groups-table"] tbody tr')
    .evaluateAll((rows) =>
      rows.map((row) =>
        [...row.querySelectorAll<HTMLElement>('th, td')].map((cell) => cell.innerText.trim()),
      ),
    );
}

/** Whether today's day and the weekday labels of the 12-month heatmap are inside its box. */
async function pastYearInView(page: Page): Promise<{ today: boolean; weekdays: boolean }> {
  const heatmap = page.locator('[data-testid="dashboard-past-year-scroll"]');
  const [box, today, weekday] = await Promise.all([
    heatmap.boundingBox(),
    // The tab stop starts on today.
    heatmap.locator('[data-testid="dashboard-past-year-cell"][tabindex="0"]').boundingBox(),
    heatmap.locator('[data-testid="dashboard-past-year-row"]').first().boundingBox(),
  ]);
  if (!box || !today || !weekday) {
    throw new Error('The 12-month heatmap is drawn');
  }
  const inside = (part: { x: number; width: number }) =>
    part.x >= box.x - 1 && part.x + part.width <= box.x + box.width + 1;
  return { today: inside(today), weekdays: inside(weekday) };
}

describeDashboardUi('Dashboard journey', async () => {
  const dbUrl = await provisionDatabase();
  await setupServer({ databaseUrl: dbUrl, browser: true });

  it('goes from login through periods to the Timer view and to Remote Sync', async () => {
    const user = await seedUser(dbUrl);
    const { jar, token } = await apiLogin(user.email, user.password);
    await patchTimezone(jar, token, 'UTC');
    const project = await createProject(jar, token, 'Books');
    const tracker = await createTracker(jar, token, 'Redmine');
    const site = await createProject(jar, token, 'Site', tracker.id);
    // Two days back stays in the Export backlog even if the day turns during the test.
    const backlogDay = Temporal.Now.plainDateISO('UTC').subtract({ days: 2 }).toString();
    for (const entry of [
      {
        startedAt: '2026-03-31T10:00:00.000Z',
        stoppedAt: '2026-03-31T12:00:00.000Z',
        projectId: null,
      },
      {
        startedAt: '2026-04-01T10:00:00.000Z',
        stoppedAt: '2026-04-01T13:30:00.000Z',
        projectId: project.id,
      },
      {
        startedAt: `${backlogDay}T10:00:00.000Z`,
        stoppedAt: `${backlogDay}T11:00:00.000Z`,
        projectId: site.id,
      },
    ]) {
      const created = await startEntry(jar, token, { title: 'Work', ...entry });
      expect(created.status).toBe(200);
    }

    const page = await createPage('/login');
    await loginAs(page, user.email, user.password);
    await page.waitForSelector('[data-testid="dashboard-page"]');
    expect(new URL(page.url()).pathname).toBe('/');
    await page.waitForSelector('[data-testid="dashboard-summary"]');
    expect(await page.isDisabled('[data-testid="dashboard-next"]')).toBe(true);

    await page.goto(url('/?period=month&date=2026-04-15'), { waitUntil: 'hydration' });
    await waitForLabel(page, 'April 2026');
    expect(await total(page)).toBe('3:30');
    expect(await groupRows(page)).toEqual([['Books', '3:30', '100%']]);

    await page.focus('[data-testid="dashboard-grouping-project"]');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-testid="dashboard-grouping-tracker"][aria-pressed="true"]');
    expect(await groupRows(page)).toEqual([['Local', '3:30', '100%']]);
    expect(new URL(page.url()).search).toBe('?period=month&date=2026-04-15');

    await page.click('[data-testid="dashboard-prev"]');
    await waitForLabel(page, 'March 2026');
    expect(new URL(page.url()).search).toBe('?period=month&date=2026-03-31');
    expect(await total(page)).toBe('2:00');

    await page.click('[data-testid="dashboard-kind-week"]');
    await page.waitForURL('**/?period=week&date=2026-03-31');
    await page.locator('[data-testid="dashboard-total"]', { hasText: '5:30' }).waitFor();
    expect(await page.textContent('[data-testid="dashboard-days"]')).toBe('2');
    expect(await page.textContent('[data-testid="dashboard-average"]')).toBe('2:45');
    expect(await groupRows(page)).toEqual([
      ['Local', '3:30', '64%'],
      ['No project', '2:00', '36%'],
    ]);

    await reloadHydrated(page);
    expect(await total(page)).toBe('5:30');
    expect(await page.getAttribute('[data-testid="dashboard-kind-week"]', 'aria-pressed')).toBe(
      'true',
    );

    await page.goBack();
    await waitForLabel(page, 'March 2026');
    expect(new URL(page.url()).search).toBe('?period=month&date=2026-03-31');

    // Choosing the same kind again retries a failed load.
    await page.route('**/api/dashboard**', (route) => route.fulfill({ status: 500 }));
    await page.click('[data-testid="dashboard-prev"]');
    await page.waitForSelector('[data-testid="dashboard-error"]');
    await page.unroute('**/api/dashboard**');
    await page.click('[data-testid="dashboard-kind-month"]');
    await waitForLabel(page, 'February 2026');

    await page.click('[data-testid="app-sidebar"] a[href="/timer"]');
    await page.waitForSelector('[data-testid="timer-view-page"]');
    expect(new URL(page.url()).pathname).toBe('/timer');

    await page.click('[data-testid="app-sidebar"] a[href="/"]');
    await page.waitForSelector('[data-testid="dashboard-page"]');
    expect(new URL(page.url()).search).toBe('');

    await page.click(`[data-testid="dashboard-export-backlog"] a[href="/sync/${backlogDay}"]`);
    await page.waitForSelector('[data-testid="remote-sync-page"]');
    expect(new URL(page.url()).pathname).toBe(`/sync/${backlogDay}`);
    await page.close();
  });

  // Reading the charts by keyboard and pointer is the page's nuxt test.
  it('draws the charts on the server without a layout shift or a hydration warning', async () => {
    const user = await seedUser(dbUrl);
    const { jar, token } = await apiLogin(user.email, user.password);
    await patchTimezone(jar, token, 'UTC');
    const books = await createProject(jar, token, 'Books');
    for (const [startedAt, stoppedAt, projectId] of [
      ['2026-04-01T08:00:00.000Z', '2026-04-01T10:00:00.000Z', books.id],
      ['2026-04-01T10:00:00.000Z', '2026-04-01T11:00:00.000Z', null],
      ['2026-04-02T08:00:00.000Z', '2026-04-02T09:30:00.000Z', books.id],
    ] as const) {
      const created = await startEntry(jar, token, {
        title: 'Work',
        startedAt,
        stoppedAt,
        projectId,
      });
      expect(created.status).toBe(200);
    }

    const page = await createPage('/login');
    const warnings: Array<string> = [];
    page.on('console', (message) => {
      if (/hydration/i.test(message.text())) {
        warnings.push(message.text());
      }
    });
    await loginAs(page, user.email, user.password);
    await page.waitForSelector('[data-testid="dashboard-page"]');
    const response = await page.goto(url('/?period=month&date=2026-04-15'), {
      waitUntil: 'hydration',
    });
    const html = (await response?.text()) ?? '';
    expect(html.match(/data-testid="dashboard-chart-column"/g)).toHaveLength(30);
    expect(html.match(/data-testid="dashboard-chart-segment"/g)).toHaveLength(3);
    expect(html.match(/data-testid="dashboard-weekday-hours-cell"/g)).toHaveLength(7 * 24);

    const layoutShifts = await page.evaluate(
      () =>
        new Promise<Array<unknown>>((resolve) => {
          const shifts: Array<unknown> = [];
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              shifts.push(entry.toJSON());
            }
          }).observe({ type: 'layout-shift', buffered: true });
          setTimeout(() => resolve(shifts), 500);
        }),
    );
    expect(z.array(z.object({ value: z.number() })).parse(layoutShifts)).toEqual([]);
    expect(warnings).toEqual([]);
    await page.close();
  });

  it('opens the week of a day picked in the 12-month heatmap, from the top', async () => {
    const user = await seedUser(dbUrl);
    const { jar, token } = await apiLogin(user.email, user.password);
    const { timezone, offset, today } = zoneAwayFromMidnight();
    await patchTimezone(jar, token, timezone);
    const day = Temporal.PlainDate.from(today).subtract({ days: 10 }).toString();
    const created = await startEntry(jar, token, {
      title: 'Work',
      startedAt: `${day}T01:00:00${offset}`,
      stoppedAt: `${day}T03:30:00${offset}`,
    });
    expect(created.status).toBe(200);

    const page = await createPage('/login');
    await loginAs(page, user.email, user.password);
    await page.waitForSelector('[data-testid="dashboard-summary"]');
    const response = await page.goto(url('/'), { waitUntil: 'hydration' });
    const firstDay = Temporal.PlainDate.from(today).subtract({ years: 1 }).add({ days: 1 });
    expect(
      ((await response?.text()) ?? '').match(/data-testid="dashboard-past-year-cell"/g),
    ).toHaveLength(firstDay.until(today).days + 1);

    // A day of today's year is named without the year.
    const dayName = new Intl.DateTimeFormat('en', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: day.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${day}T00:00:00Z`));
    // Moving between cells by keyboard is the heatmap's nuxt test.
    await page.focus(`[data-testid="dashboard-past-year-cell"][aria-label="${dayName}: 2:30"]`);
    const scrolled = () =>
      page.locator('[data-testid="dashboard-page"]').evaluate((page) => {
        let top = 0;
        for (let element: Element | null = page; element; element = element.parentElement) {
          top = Math.max(top, element.scrollTop);
        }
        return top;
      });
    expect(await scrolled()).toBeGreaterThan(0);

    await page.keyboard.press('Enter');
    await page.waitForURL(`**/?period=week&date=${day}`);
    await page.waitForSelector('[data-testid="dashboard-kind-week"][aria-pressed="true"]');
    await page.locator('[data-testid="dashboard-total"]', { hasText: '2:30' }).waitFor();
    expect(await scrolled()).toBe(0);
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe(
      'dashboard-kind-week',
    );
    await page.close();
  });

  it('fits a phone without scrolling the page sideways', async () => {
    const user = await seedUser(dbUrl);
    const page = await createPage('/login');
    await loginAs(page, user.email, user.password, { width: 360, height: 800 });
    // A week across two years has the longest label.
    await page.goto(url('/?period=week&date=2026-12-30'), { waitUntil: 'hydration' });
    await page.waitForSelector('[data-testid="dashboard-empty-account"]');
    for (const id of ['dashboard-kind-year', 'dashboard-next', 'empty-state-cta']) {
      const box = await page.locator(`[data-testid="${id}"]`).boundingBox();
      expect((box?.x ?? Infinity) + (box?.width ?? Infinity)).toBeLessThanOrEqual(360);
    }

    const { jar, token } = await apiLogin(user.email, user.password);
    expect((await startEntry(jar, token, { title: 'Work' })).status).toBe(200);
    await reloadHydrated(page);
    await page.waitForSelector('[data-testid="dashboard-summary"]');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      360,
    );

    const project = await createProject(jar, token, 'Long'.repeat(20));
    const created = await startEntry(jar, token, {
      title: 'Work',
      projectId: project.id,
      startedAt: '2026-04-01T10:00:00.000Z',
      stoppedAt: '2026-04-01T13:30:00.000Z',
    });
    expect(created.status).toBe(200);
    await page.goto(url('/?period=month&date=2026-04-15'), { waitUntil: 'hydration' });
    expect(await groupRows(page)).toEqual([[project.name, '3:30', '100%']]);
    // On a phone the month's columns fit the chart's box; at 360px the day's hours and the year
    // still scroll inside their heatmaps.
    const chart = page.locator('[data-testid="dashboard-chart-scroll"]');
    expect(await chart.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(
      false,
    );
    for (const id of ['dashboard-past-year-scroll', 'dashboard-weekday-hours-scroll']) {
      const heatmap = page.locator(`[data-testid="${id}"]`);
      expect(await heatmap.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(
        true,
      );
    }
    // The 12-month heatmap shows its latest weeks already in the server's HTML, so nothing jumps
    // when scripts run.
    const serverOnly = await createPage('/?period=month&date=2026-04-15', {
      javaScriptEnabled: false,
      viewport: { width: 360, height: 800 },
      storageState: await page.context().storageState(),
    });
    for (const shown of [serverOnly, page]) {
      expect(await pastYearInView(shown)).toEqual({ today: true, weekdays: true });
    }
    await serverOnly.close();
    const share = page.locator('[data-testid="dashboard-groups-table"] td').last();
    const shareBox = await share.boundingBox();
    expect((shareBox?.x ?? Infinity) + (shareBox?.width ?? Infinity)).toBeLessThanOrEqual(360);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      360,
    );
    await page.close();
  });
});

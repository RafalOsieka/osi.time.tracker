import { expect, it } from 'vitest';
import { createPage } from '@nuxt/test-utils/e2e';
import type { NuxtPage } from '@nuxt/test-utils/e2e';
import { url } from '../helpers/url';
import type { Page } from 'playwright-core';
import { requireBrowser } from '../harness/guards';
import { provisionDatabase } from '../harness/database';
import { seedUsers } from '../helpers/seed';
import { loginAs as fillLogin } from '../helpers/ui';
import { setupServer } from '../harness/setup-server';
import { apiLogin, patchTimezone } from '../helpers/auth';
import type { CookieJar } from '../helpers/auth';
import { pageIncludesTextScript } from '../helpers/dom';
import type { JsonObject } from '@osi/time-tracker-remote-trackers/contracts';
import {
  expectStartEdgesEqual,
  expectEndEdgesEqual,
  expectNoHorizontalOverflow,
} from './layout-geometry';
import { jsonBody } from '../helpers/http';
import type { ProjectDto } from '../../../shared/types/project';
import type { TimeEntryDto } from '../../../shared/types/time-entry';
import type { RemoteSyncDayDto } from '../../../shared/types/remote-sync-day';

const describeRemoteSyncUI = requireBrowser();
const pageIncludesText = pageIncludesTextScript();

const OPENPROJECT_BASE_URL = 'https://op.remote-sync-ui.example.com';

async function createTracker(
  jar: CookieJar,
  token: string,
  name: string,
  overrides: JsonObject = {},
): Promise<{ id: string; name: string }> {
  const res = await fetch(url('/api/trackers'), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
    body: JSON.stringify({
      name,
      systemType: 'openproject',
      baseUrl: `https://${
        name
          .toLowerCase()
          .replaceAll(/[^a-z0-9]+/g, '-')
          .replaceAll(/^-|-$/g, '') || 'tracker'
      }.example.com`,
      directBrowserAccess: true,
      roundingRule: 'none',
      ...overrides,
    }),
  });
  return jsonBody(res);
}

async function createProject(
  jar: CookieJar,
  token: string,
  name: string,
  trackerId: string,
): Promise<ProjectDto> {
  const res = await fetch(url('/api/projects'), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
    body: JSON.stringify({ name, trackerId }),
  });
  expect(res.status).toBe(200);
  return jsonBody(res);
}

async function createEntry(
  jar: CookieJar,
  token: string,
  body: JsonObject,
): Promise<TimeEntryDto & { taskId: string }> {
  const res = await fetch(url('/api/time-entries'), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
    body: JSON.stringify(body),
  });
  expect(res.status).toBe(200);
  return jsonBody(res);
}

async function loginPage(email: string) {
  const page = await createPage('/timer');
  await fillLogin(page, email, 'secret', { height: 900 });
  return page;
}

/** Serves the OpenProject time-entry form so activities load and the row becomes manageable. */
async function mockOpenProjectActivities(page: Page): Promise<void> {
  await page.route(`${OPENPROJECT_BASE_URL}/api/v3/time_entries/form**`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        _embedded: {
          schema: {
            activity: {
              _embedded: {
                allowedValues: [{ id: 1, name: 'Development' }],
              },
            },
          },
        },
      }),
    });
  });
}

async function chooseDevelopment(page: Page, taskId: string) {
  const activitySelect = `[data-testid="remote-sync-activity-select-${taskId}"]`;
  const activityError = `[data-testid="remote-sync-activity-error-${taskId}"]`;
  await page.waitForFunction(
    ({ select, error }) => !!(document.querySelector(select) || document.querySelector(error)),
    { select: activitySelect, error: activityError },
  );
  if ((await page.locator(activityError).count()) > 0) {
    await page.click(`[data-testid="remote-sync-activity-retry-${taskId}"]`);
    await page.waitForSelector(activitySelect);
  }
  await page.locator(activitySelect).click();
  await page.getByRole('option', { name: 'Development' }).click();
}

async function seedBrowserSecret(page: Page, configId: string) {
  await page.evaluate(({ id, secret }) => window.localStorage.setItem(`rsc:${id}`, secret), {
    id: configId,
    secret: 'e2e-remote-sync-secret',
  });
}

async function openSyncDay(page: NuxtPage, dayKey: string, taskName: string) {
  // Rows are server-rendered; clicking one before hydration is silently ignored.
  await page.goto(url(`/sync/${dayKey}`), { waitUntil: 'hydration' });
  await page.waitForSelector('[data-testid="remote-sync-page"]');
  await page.waitForFunction(pageIncludesText, taskName);
}

describeRemoteSyncUI('remote sync page UI flow', async () => {
  const dbUrl = await provisionDatabase();
  await seedUsers(dbUrl, [
    { email: 'remotesyncui@example.com', displayName: 'Remote Sync UI' },
    // Its own user, so the day holds no other test's Tracker without an API key in this browser.
    { email: 'remotesynclink@example.com', displayName: 'Remote Sync Link' },
  ]);
  await setupServer({ databaseUrl: dbUrl, browser: true });

  it('opens Remote Sync from a Timer-view day, edits a rounded duration, and links an issue inline', async () => {
    const { jar, token } = await apiLogin('remotesyncui@example.com');
    await patchTimezone(jar, token, 'UTC');

    const tracker = await createTracker(jar, token, 'Sync UI Tracker ' + Date.now(), {
      baseUrl: OPENPROJECT_BASE_URL,
      roundingRule: 'up_15m',
    });
    const project = await createProject(jar, token, 'Sync UI Project ' + Date.now(), tracker.id);
    const config = tracker;

    const now = new Date();
    const startedAt = new Date(now.getTime() - 20 * 60 * 1000).toISOString();
    const stoppedAt = now.toISOString();
    const title = 'Sync UI Task ' + Date.now();
    const entry = await createEntry(jar, token, {
      title,
      projectId: project.id,
      startedAt,
      stoppedAt,
    });
    expect(entry.taskId).toBeDefined();
    const linkRes = await fetch(url('/api/time-entries/reassign'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
      body: JSON.stringify({
        ids: [entry.id],
        remoteIssueId: '123',
        cachedTitle: 'Linked Issue',
      }),
    });
    const linkedEntries = await linkRes.json();
    entry.taskId = linkedEntries[0]?.taskId ?? entry.taskId;

    // User timezone is UTC (set above). Near local midnight the browser zone and
    // the saved UTC zone disagree on the calendar day, so open the sync page
    // with the UTC day key used by GET /api/sync/day (same pattern as the other
    // cases in this file) after confirming the entry is visible on Timer view.
    const dayKey = startedAt.slice(0, 10);

    const page = await loginPage('remotesyncui@example.com');
    await seedBrowserSecret(page, config.id);
    await mockOpenProjectActivities(page);
    await page.waitForSelector('[data-testid="timer-view-page"]');
    await page.waitForFunction(pageIncludesText, title);
    await openSyncDay(page, dayKey, title);

    const rowSelector = `[data-testid="remote-sync-row-${entry.taskId}"]`;
    await page.waitForSelector(rowSelector);
    const stateText = await page.textContent(`[data-testid="remote-sync-state-${entry.taskId}"]`);
    expect(stateText).toBeTruthy();
    expect(
      await page
        .locator(`[data-testid="remote-sync-state-${entry.taskId}"]`)
        .getAttribute('aria-label'),
    ).toMatch(/^.+: .+$/);
    expect(await page.locator('[data-testid="remote-sync-total-day"]').count()).toBe(1);
    expect(await page.locator('[data-testid="remote-sync-total-in-tracker"]').count()).toBe(1);
    expect(await page.locator('[data-testid="remote-sync-summaries"] > *').count()).toBe(2);

    await chooseDevelopment(page, entry.taskId);

    await page.click(`[data-testid="remote-sync-to-send-${entry.taskId}"]`);
    const toSendInput = `[data-testid="remote-sync-to-send-input-${entry.taskId}"]`;
    await page.waitForSelector(toSendInput);
    await page.locator(toSendInput).fill('00:00:00');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
      const btn = document.querySelector('[data-testid="remote-sync-export-button"]');
      return btn instanceof HTMLButtonElement && btn.disabled;
    });

    await page.click(`[data-testid="remote-sync-to-send-${entry.taskId}"]`);
    await page.waitForSelector(toSendInput);
    await page.locator(toSendInput).fill('00:30:00');
    await page.keyboard.press('Tab');

    // Wait until the row is exportable (activity default applied + non-zero duration).
    await page.waitForFunction(() => {
      const btn = document.querySelector('[data-testid="remote-sync-export-button"]');
      return btn instanceof HTMLButtonElement && !btn.disabled;
    });

    // Open review dialog, cancel without sending.
    await page.route(`${OPENPROJECT_BASE_URL}/api/v3/time_entries**`, async (route) => {
      if (route.request().method() === 'POST') {
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ id: 9001 }),
        });
        return;
      }
      await route.continue();
    });
    await page.click('[data-testid="remote-sync-export-button"]');
    await page.waitForSelector('[data-testid="remote-sync-export-dialog-body"]');
    await page.waitForSelector(`[data-testid="remote-sync-export-row-${entry.taskId}"]`);
    await page.click('[data-testid="remote-sync-export-cancel"]');
    await page.waitForSelector('[data-testid="remote-sync-export-dialog-body"]', {
      state: 'hidden',
    });

    await page.click(`[data-testid="remote-sync-task-name-${entry.taskId}"]`);
    const commentInput = `[data-testid="remote-sync-comment-${entry.taskId}"]`;
    await page.waitForSelector(commentInput);
    await page.locator(commentInput).fill('Reviewed comment from E2E');
    await page.keyboard.press('Tab');
    await page.click('[data-testid="remote-sync-export-button"]');
    await page.waitForSelector('[data-testid="remote-sync-export-dialog-body"]');
    await page.waitForSelector(`[data-testid="remote-sync-export-row-${entry.taskId}"]`);
    await page.click('[data-testid="remote-sync-export-confirm"]');
    await page.waitForSelector('[data-testid="remote-sync-export-dialog"]', { state: 'hidden' });
    await page.waitForFunction((taskId) => {
      const el = document.querySelector(`[data-testid="remote-sync-state-${taskId}"]`);
      return !!el && (el.textContent?.includes('Sent') || el.textContent?.includes('Wysłane'));
    }, entry.taskId);

    await page.close();
  });

  it('keeps duration on the row and lists entries without selection in details', async () => {
    const { jar, token } = await apiLogin('remotesyncui@example.com');
    await patchTimezone(jar, token, 'UTC');

    const tracker = await createTracker(jar, token, 'Suggestion Tracker ' + Date.now(), {
      baseUrl: OPENPROJECT_BASE_URL,
      roundingRule: 'nearest_15m',
    });
    const project = await createProject(jar, token, 'Suggestion Project ' + Date.now(), tracker.id);
    const config = tracker;

    // 1h 03m total across two entries so floor/ceil suggestions differ from exact.
    // Anchor a few hours in the past so the pair is always valid against clock skew.
    const dayStart = new Date(Date.now() - 5 * 60 * 60 * 1000);
    dayStart.setUTCMinutes(0, 0, 0);
    const title = 'Suggestion Task ' + Date.now();
    const entryA = await createEntry(jar, token, {
      title,
      projectId: project.id,
      startedAt: new Date(dayStart.getTime()).toISOString(),
      stoppedAt: new Date(dayStart.getTime() + 40 * 60 * 1000).toISOString(),
    });
    const entryB = await createEntry(jar, token, {
      title,
      projectId: project.id,
      startedAt: new Date(dayStart.getTime() + 40 * 60 * 1000).toISOString(),
      stoppedAt: new Date(dayStart.getTime() + 63 * 60 * 1000).toISOString(),
    });
    expect(entryA.taskId).toBe(entryB.taskId);
    const linkRes = await fetch(url('/api/time-entries/reassign'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
      body: JSON.stringify({
        ids: [entryA.id, entryB.id],
        remoteIssueId: '456',
        cachedTitle: 'Suggestion Issue',
      }),
    });
    const linkedEntries = await linkRes.json();
    entryA.taskId = linkedEntries[0]?.taskId ?? entryA.taskId;
    entryB.taskId = entryA.taskId;

    const dayKey = dayStart.toISOString().slice(0, 10);
    const dayApi = await fetch(url(`/api/sync/day?date=${dayKey}`), {
      headers: { cookie: jar.header() },
    });
    expect(dayApi.status).toBe(200);
    const dayBody = await jsonBody<RemoteSyncDayDto>(dayApi);
    expect(dayBody.rows.some((row: { taskId: string }) => row.taskId === entryA.taskId)).toBe(true);

    const page = await loginPage('remotesyncui@example.com');
    await seedBrowserSecret(page, config.id);
    await mockOpenProjectActivities(page);
    await openSyncDay(page, dayKey, title);
    await page.waitForSelector(`[data-testid="remote-sync-row-${entryA.taskId}"]`);

    // Activities must resolve before the expanded detail exposes duration controls.
    const activitySelect = `[data-testid="remote-sync-activity-select-${entryA.taskId}"]`;
    const activityError = `[data-testid="remote-sync-activity-error-${entryA.taskId}"]`;
    await page.waitForFunction(
      ({ select, error }) => !!(document.querySelector(select) || document.querySelector(error)),
      { select: activitySelect, error: activityError },
    );
    if ((await page.locator(activityError).count()) > 0) {
      await page.click(`[data-testid="remote-sync-activity-retry-${entryA.taskId}"]`);
      await page.waitForSelector(activitySelect);
    }

    await expect
      .poll(async () =>
        page.evaluate((taskId) => {
          const el = document.querySelector(`[data-testid="remote-sync-to-send-${taskId}"]`);
          if (el instanceof HTMLInputElement) {
            return el.value;
          }
          return el?.textContent ?? '';
        }, entryA.taskId),
      )
      .toContain('1:00');

    await page.click(`[data-testid="remote-sync-expand-${entryA.taskId}"]`);
    await page.waitForSelector(`[data-testid="remote-sync-detail-${entryA.taskId}"]`);
    expect(await page.locator(`[data-testid="remote-sync-entry-check-${entryA.id}"]`).count()).toBe(
      0,
    );
    expect(await page.locator(`[data-testid="remote-sync-entry-check-${entryB.id}"]`).count()).toBe(
      0,
    );
    expect(await page.locator(`[data-testid="remote-sync-entry-${entryA.id}"]`).count()).toBe(1);

    const list = page.locator('[data-testid="remote-sync-list"]');
    const row = page.locator(`[data-testid="remote-sync-row-${entryA.taskId}"]`);
    for (const [header, index] of [
      ['Export comment', 2],
      ['Issue', 3],
      ['Activity', 4],
    ] as const) {
      await expectStartEdgesEqual(
        list.getByRole('columnheader', { name: header }),
        row.getByRole('cell').nth(index),
      );
    }
    await expectEndEdgesEqual(
      row.getByRole('cell').nth(5),
      page.locator(`[data-testid="remote-sync-entry-${entryA.id}"]`).getByRole('cell').last(),
    );

    await page.setViewportSize({ width: 375, height: 900 });
    const titleBox = await row.getByRole('cell').nth(2).boundingBox();
    const issueBox = await row.getByRole('cell').nth(3).boundingBox();
    const activityBox = await row.getByRole('cell').nth(4).boundingBox();
    expect(titleBox).not.toBeNull();
    expect(issueBox).not.toBeNull();
    expect(activityBox).not.toBeNull();
    expect(titleBox!.y).toBeLessThan(issueBox!.y);
    expect(issueBox!.y).toBeLessThan(activityBox!.y);
    await expectNoHorizontalOverflow(page);

    await page.close();
  });

  it('navigates between days and keeps bulk selection summaries in sync', async () => {
    const { jar, token } = await apiLogin('remotesyncui@example.com');
    await patchTimezone(jar, token, 'UTC');

    const tracker = await createTracker(jar, token, 'Sync Nav Tracker ' + Date.now(), {
      baseUrl: OPENPROJECT_BASE_URL,
      roundingRule: 'none',
    });
    const project = await createProject(jar, token, 'Sync Nav Project ' + Date.now(), tracker.id);
    const config = tracker;

    // Use a day a few days in the past (still valid vs clock skew) so navigation
    // to the next empty day is deterministic.
    const dayDate = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    const day = dayDate.toISOString().slice(0, 10);
    const next = new Date(dayDate.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const startedAt = `${day}T09:00:00.000Z`;
    const stoppedAt = `${day}T10:00:00.000Z`;
    const title = 'Sync Nav Task ' + Date.now();
    const entry = await createEntry(jar, token, {
      title,
      projectId: project.id,
      startedAt,
      stoppedAt,
    });
    expect(entry.taskId).toBeDefined();
    const linkRes = await fetch(url('/api/time-entries/reassign'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
      body: JSON.stringify({
        ids: [entry.id],
        remoteIssueId: '321',
        cachedTitle: 'Nav Issue',
      }),
    });
    const linkedEntries = await linkRes.json();
    entry.taskId = linkedEntries[0]?.taskId ?? entry.taskId;

    const dayApi = await fetch(url(`/api/sync/day?date=${day}`), {
      headers: { cookie: jar.header() },
    });
    expect(dayApi.status).toBe(200);
    expect((await dayApi.json()).rows.length).toBeGreaterThan(0);

    const page = await loginPage('remotesyncui@example.com');
    await seedBrowserSecret(page, config.id);
    await mockOpenProjectActivities(page);
    await openSyncDay(page, day, title);
    await page.waitForSelector(`[data-testid="remote-sync-row-${entry.taskId}"]`);

    await chooseDevelopment(page, entry.taskId);

    // Wait until the row is exportable so tracked includes the hour.
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="remote-sync-total-day"]');
      return !!el && el.textContent?.includes('1:00');
    });

    expect(await page.locator('[data-testid="remote-sync-include-all"]').count()).toBe(0);
    expect(await page.locator('[data-testid="remote-sync-exclude-all"]').count()).toBe(0);
    expect(await page.locator(`[data-testid="remote-sync-include-${entry.taskId}"]`).count()).toBe(
      0,
    );
    expect(await page.locator('[data-testid="remote-sync-today"]').count()).toBe(0);
    expect(await page.locator('[data-testid="remote-sync-pick-date"]').count()).toBe(0);
    expect(await page.locator('[data-testid="remote-sync-export-button"]').count()).toBe(1);

    await page.click('[data-testid="remote-sync-next-day"]');
    await page.waitForURL(`**/sync/${next}`);
    await page.waitForSelector('[data-testid="remote-sync-empty-state"]');

    await page.click('[data-testid="remote-sync-prev-day"]');
    await page.waitForURL(`**/sync/${day}`);
    await page.waitForSelector(`[data-testid="remote-sync-row-${entry.taskId}"]`);
    await chooseDevelopment(page, entry.taskId);
    // Review state must not carry over from the empty day (defaults restore).
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="remote-sync-total-day"]');
      return !!el && el.textContent?.includes('1:00');
    });

    await page.click('[data-testid="remote-sync-date-label"]');
    await page.waitForSelector('[data-testid="remote-sync-calendar"]');
    // Escape closes the calendar popover without navigating.
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="remote-sync-calendar"]', { state: 'detached' });
    expect(page.url()).toContain(`/sync/${day}`);

    // Pointer: click the target day's cell directly by its calendar value.
    await page.click('[data-testid="remote-sync-date-label"]');
    await page.waitForSelector('[data-testid="remote-sync-calendar"]');
    await page.click(`[data-testid="remote-sync-calendar"] [data-value="${next}"]`);
    await page.waitForURL(`**/sync/${next}`);
    await page.waitForSelector('[data-testid="remote-sync-empty-state"]');

    // Keyboard: focus the selected day's cell, arrow left to the previous day, Enter navigates.
    await page.click('[data-testid="remote-sync-date-label"]');
    await page.waitForSelector('[data-testid="remote-sync-calendar"]');
    await page.locator(`[data-testid="remote-sync-calendar"] [data-value="${next}"]`).focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await page.waitForURL(`**/sync/${day}`);
    await page.waitForSelector(`[data-testid="remote-sync-row-${entry.taskId}"]`);

    await page.close();
  });

  it('links an unlinked remote log and deletes the linked entry', async () => {
    const { jar, token } = await apiLogin('remotesynclink@example.com');
    await patchTimezone(jar, token, 'UTC');
    const tracker = await createTracker(jar, token, 'Link Tracker ' + Date.now(), {
      baseUrl: OPENPROJECT_BASE_URL,
      roundingRule: 'none',
    });
    const project = await createProject(jar, token, 'Link Project ' + Date.now(), tracker.id);
    const startedAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const stoppedAt = new Date().toISOString();
    const dayKey = startedAt.slice(0, 10);
    const title = 'Link Journey Task ' + Date.now();
    const entry = await createEntry(jar, token, {
      title,
      projectId: project.id,
      startedAt,
      stoppedAt,
    });
    const linkRes = await fetch(url('/api/time-entries/reassign'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
      body: JSON.stringify({
        ids: [entry.id],
        remoteIssueId: '123',
        cachedTitle: 'Linked Issue',
      }),
    });
    const linkedEntries = await linkRes.json();
    const taskId = linkedEntries[0]?.taskId ?? entry.taskId;

    const page = await loginPage('remotesynclink@example.com');
    await seedBrowserSecret(page, tracker.id);
    await mockOpenProjectActivities(page);
    await page.route(`${OPENPROJECT_BASE_URL}/api/v3/users/me**`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ id: 7, name: 'Ada' }),
      });
    });
    let deleted = false;
    let failLogs = true;
    // Holds the first logs response so the loading state can be observed before it fails.
    let releaseLogs!: () => void;
    const logsGate = new Promise<void>((resolve) => {
      releaseLogs = resolve;
    });
    await page.route(`${OPENPROJECT_BASE_URL}/api/v3/time_entries**`, async (route) => {
      const method = route.request().method();
      if (method === 'DELETE') {
        deleted = true;
        await route.fulfill({ status: 204, body: '' });
        return;
      }
      if (method === 'GET') {
        if (failLogs) {
          await logsGate;
          await route.fulfill({ status: 503, body: 'Unavailable' });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            _embedded: {
              elements: deleted
                ? []
                : [
                    {
                      id: 11,
                      spentOn: dayKey,
                      hours: 'PT1H',
                      comment: { raw: 'Existing remote' },
                      _links: {
                        workPackage: {
                          href: '/api/v3/work_packages/123',
                          title: 'Remote work package',
                        },
                        activity: { href: '/api/v3/time_entry_activities/1', title: 'Development' },
                        user: { href: '/api/v3/users/7' },
                      },
                    },
                  ],
            },
          }),
        });
        return;
      }
      await route.continue();
    });

    await openSyncDay(page, dayKey, title);
    await page.waitForSelector('[data-testid="remote-sync-total-in-tracker-loading"]');
    expect(await page.locator('[data-testid="remote-sync-total-in-tracker-parts"]').count()).toBe(
      0,
    );
    releaseLogs();
    await page.waitForSelector('[data-testid="remote-sync-total-in-tracker-unavailable"]');
    expect(
      await page.locator('[data-testid="remote-sync-total-in-tracker-unavailable"]').textContent(),
    ).toContain(tracker.name);
    failLogs = false;
    await page.locator('[data-testid="remote-sync-total-in-tracker-unavailable"] button').click();
    await page.waitForSelector('[data-testid="remote-sync-total-in-tracker-parts"]');
    await page.click(`[data-testid="remote-sync-expand-${taskId}"]`);
    await page.waitForSelector('[data-testid="remote-sync-link-entry-11"]');
    await expectEndEdgesEqual(
      page.locator(`[data-testid="remote-sync-row-${taskId}"]`).getByRole('cell').nth(6),
      page.locator('[data-testid="remote-sync-remote-log-11"]').getByRole('cell').nth(3),
    );
    await page.click('[data-testid="remote-sync-link-entry-11"]');
    await page.waitForSelector('[data-testid="confirm-modal"]');
    await page.click('[data-testid="confirm-accept"]');
    await page.waitForFunction(() =>
      /now matched|jest teraz powiązany/i.test(document.body.textContent ?? ''),
    );
    // Refresh keeps the row expanded; toggling here would collapse details.
    await page.waitForSelector('[data-testid="remote-sync-delete-entry-11"]');
    await page.click('[data-testid="remote-sync-delete-entry-11"]');
    await page.waitForSelector('[data-testid="confirm-modal"]');
    await page.click('[data-testid="confirm-accept"]');
    await page.waitForFunction(() =>
      /was deleted|został usunięty/i.test(document.body.textContent ?? ''),
    );
    expect(deleted).toBe(true);
    await page.close();
  });
});

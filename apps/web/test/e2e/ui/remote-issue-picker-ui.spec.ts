import { expect, it } from 'vitest';
import { createPage } from '@nuxt/test-utils/e2e';
import { url } from '../helpers/url';
import type { Locator, Page } from 'playwright-core';
import { requireBrowser } from '../harness/guards';
import { provisionDatabase } from '../harness/database';
import { seedUsers } from '../helpers/seed';
import { loginAs as fillLogin, reloadHydrated, seedApiKey } from '../helpers/ui';
import { setupServer } from '../harness/setup-server';
import { apiLogin, type CookieJar } from '../helpers/auth';
import type { JsonObject } from '@osi/time-tracker-remote-trackers/contracts';

const describeRemoteIssuePickerUI = requireBrowser();

const OPENPROJECT_BASE_URL = 'https://op.remote-issue-picker-ui.example.com';

describeRemoteIssuePickerUI('remote issue picker UI flow', async () => {
  const dbUrl = await provisionDatabase();
  await seedUsers(dbUrl, [
    { email: 'remoteissuepickerui@example.com', displayName: 'remoteissuepickeruiuser' },
  ]);
  await setupServer({ databaseUrl: dbUrl, browser: true });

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
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') || 'tracker'
        }.example.com`,
        directBrowserAccess: true,
        roundingRule: 'none',
        ...overrides,
      }),
    });
    return res.json();
  }

  async function createProject(
    jar: CookieJar,
    token: string,
    name: string,
    trackerId: string,
    scope?: { remoteProjectId: string; remoteProjectTitle: string },
  ): Promise<string> {
    const res = await fetch(url('/api/projects'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
      body: JSON.stringify({ name, trackerId, ...scope }),
    });
    return (await res.json()).id;
  }

  async function createTaskViaEntry(
    jar: CookieJar,
    token: string,
    title: string,
    projectId: string,
  ): Promise<string> {
    const startRes = await fetch(url('/api/time-entries'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
      body: JSON.stringify({ title, projectId }),
    });
    const entry = await startRes.json();
    await fetch(url(`/api/time-entries/${entry.id}`), {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
      body: JSON.stringify({ stoppedAt: new Date().toISOString() }),
    });
    return entry.taskId;
  }

  async function loginAsInBrowser(email: string, trackerId: string): Promise<Page> {
    const page = await createPage('/timer');
    await fillLogin(page, email, 'secret', { height: 900 });
    await seedApiKey(page, trackerId);
    return page;
  }

  /** Registers a route mock that serves the OpenProject work-packages API. */
  async function mockOpenProject(
    page: Page,
    handlers: {
      onSearch?: (searchParams: URLSearchParams) => { status: number; body: unknown };
      onById?: (id: string) => { status: number; body: unknown };
    },
  ): Promise<void> {
    await page.route(`${OPENPROJECT_BASE_URL}/api/v3/work_packages**`, async (route) => {
      const reqUrl = new URL(route.request().url());
      const pathAfterBase = reqUrl.pathname.replace('/api/v3/work_packages', '');
      if (pathAfterBase.startsWith('/') && pathAfterBase.length > 1) {
        const id = pathAfterBase.slice(1);
        const result = handlers.onById?.(id) ?? { status: 404, body: {} };
        await route.fulfill({
          status: result.status,
          contentType: 'application/json',
          body: JSON.stringify(result.body),
        });
        return;
      }
      const result = handlers.onSearch?.(reqUrl.searchParams) ?? {
        status: 200,
        body: { _embedded: { elements: [] } },
      };
      await route.fulfill({
        status: result.status,
        contentType: 'application/json',
        body: JSON.stringify(result.body),
      });
    });
  }

  function workPackagesPayload(items: { id: string; subject: string }[]) {
    return { _embedded: { elements: items } };
  }

  async function setupClientAndTask(
    label: string,
    scope?: { remoteProjectId: string; remoteProjectTitle: string },
  ) {
    const { jar, token } = await apiLogin('remoteissuepickerui@example.com');
    const tracker = await createTracker(jar, token, `${label} Tracker ${Date.now()}`, {
      baseUrl: OPENPROJECT_BASE_URL,
      systemType: 'openproject',
      directBrowserAccess: true,
    });
    const projectId = await createProject(
      jar,
      token,
      `${label} Project ${Date.now()}`,
      tracker.id,
      scope,
    );
    const taskId = await createTaskViaEntry(jar, token, `${label} Task ${Date.now()}`, projectId);
    return { jar, token, taskId, trackerId: tracker.id };
  }

  async function dismissRemoteIssuePicker(page: Page) {
    await page.keyboard.press('Escape');
    await page.locator('[data-testid="remote-issue-picker-query"]').waitFor({ state: 'hidden' });
  }

  async function openRemoteIssuePicker(group: Locator) {
    const page = group.page();
    if ((await page.locator('[data-testid="remote-issue-picker-query"]').count()) > 0) {
      await dismissRemoteIssuePicker(page);
    }
    const link = group.locator('[data-testid^="timer-group-remote-issue-link-"]');
    if ((await link.count()) > 0) {
      await link.first().hover();
      await group.locator('[data-testid="remote-issue-picker-edit-menu"]').waitFor({
        state: 'visible',
      });
      await group.locator('[data-testid="remote-issue-picker-trigger"]').click();
      return;
    }
    await group
      .locator(
        '[data-testid="remote-issue-picker-trigger"], [data-testid^="timer-group-remote-issue-unlinked-"]',
      )
      .first()
      .click();
  }

  /**
   * After a day-scoped reassignment the task/group id changes. Read the new
   * key from the remote-issue link (or unlinked badge) test id suffix.
   */
  async function groupKeyFromIssueLink(page: Page): Promise<string> {
    const key = await page.evaluate(() => {
      const linked = document.querySelector('[data-testid^="timer-group-remote-issue-link-"]');
      if (linked) {
        return linked.getAttribute('data-testid')!.slice('timer-group-remote-issue-link-'.length);
      }
      const unlinked = document.querySelector(
        '[data-testid^="timer-group-remote-issue-unlinked-"]',
      );
      if (unlinked) {
        return unlinked
          .getAttribute('data-testid')!
          .slice('timer-group-remote-issue-unlinked-'.length);
      }
      return null;
    });
    if (!key) throw new Error('issue link/unlinked badge not found');
    return key;
  }

  it('6.1 searches by title, links, replaces, and unlinks a remote issue reference', async () => {
    const { taskId, trackerId } = await setupClientAndTask('Title');
    const page = await loginAsInBrowser('remoteissuepickerui@example.com', trackerId);
    await page.waitForSelector('[data-testid="timer-view-page"]');

    await mockOpenProject(page, {
      onSearch: (params) => {
        expect(params.get('filters')).toContain('~');
        return {
          status: 200,
          body: workPackagesPayload([{ id: '111', subject: 'First Match' }]),
        };
      },
    });

    // Locate the newly created task's row via its task id (pre-link).
    await reloadHydrated(page);
    await page.waitForSelector('[data-testid="timer-view-page"]');
    await page.waitForSelector(`[data-testid="timer-group-${taskId}"]`);

    let groupKey = taskId;
    let group = page.locator(`[data-testid="timer-group-${groupKey}"]`);

    await openRemoteIssuePicker(group);
    await page.waitForSelector('[data-testid="remote-issue-picker-query"]');

    const idMode = page
      .locator('[data-testid="remote-issue-picker-mode"]')
      .getByRole('button', { name: /id/i });
    expect(await idMode.getAttribute('aria-pressed')).toBe('true');
    const queryFocused = await page.evaluate(() => {
      const active = document.activeElement;
      return (
        !!active?.closest('[data-testid="remote-issue-picker-query"]') ||
        active?.getAttribute('data-testid') === 'remote-issue-picker-query'
      );
    });
    expect(queryFocused).toBe(true);

    await page
      .locator('[data-testid="remote-issue-picker-mode"]')
      .getByRole('button', { name: /title/i })
      .click();

    // Explicit submission: typing alone must not trigger a search.
    await page
      .locator(
        '[data-testid="remote-issue-picker-query"] input, [data-testid="remote-issue-picker-query"]',
      )
      .first()
      .fill('Fir');
    await page.waitForTimeout(200);
    expect(await page.locator('[data-testid="remote-issue-picker-results"]').count()).toBe(0);

    await page.click('[data-testid="remote-issue-picker-submit"]');
    await page.waitForSelector('[data-testid="remote-issue-picker-result-111"]');
    await page.click('[data-testid="remote-issue-picker-result-111"]');
    await dismissRemoteIssuePicker(page);

    // Day-scoped reassignment changes the group key; wait by issue label.
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid^="timer-group-remote-issue-link-"]')
          ?.textContent?.trim() === '#111',
    );
    groupKey = await groupKeyFromIssueLink(page);
    group = page.locator(`[data-testid="timer-group-${groupKey}"]`);
    const linkText = await page.textContent(
      `[data-testid="timer-group-remote-issue-link-${groupKey}"]`,
    );
    expect(linkText?.trim()).toBe('#111');
    const href = await page.getAttribute(
      `[data-testid="timer-group-remote-issue-link-${groupKey}"]`,
      'href',
    );
    expect(href).toBe(`${OPENPROJECT_BASE_URL}/work_packages/111`);
    const accessibleName = await page.getAttribute(
      `[data-testid="timer-group-remote-issue-link-${groupKey}"]`,
      'aria-label',
    );
    expect(accessibleName).toContain('First Match');

    // --- Replace the link with a new selection ---
    await mockOpenProject(page, {
      onSearch: () => ({
        status: 200,
        body: workPackagesPayload([{ id: '222', subject: 'Second Match' }]),
      }),
    });
    await openRemoteIssuePicker(group);
    await page.waitForSelector('[data-testid="remote-issue-picker-query"]');
    await page
      .locator('[data-testid="remote-issue-picker-mode"]')
      .getByRole('button', { name: /title/i })
      .click();
    await page
      .locator(
        '[data-testid="remote-issue-picker-query"] input, [data-testid="remote-issue-picker-query"]',
      )
      .first()
      .fill('Sec');
    await page.click('[data-testid="remote-issue-picker-submit"]');
    await page.waitForSelector('[data-testid="remote-issue-picker-result-222"]');
    await page.click('[data-testid="remote-issue-picker-result-222"]');
    await dismissRemoteIssuePicker(page);

    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid^="timer-group-remote-issue-link-"]')
          ?.textContent?.trim() === '#222',
    );
    groupKey = await groupKeyFromIssueLink(page);
    group = page.locator(`[data-testid="timer-group-${groupKey}"]`);

    // --- Unlink from the hover dropdown, not the popover ---
    await group.locator('[data-testid^="timer-group-remote-issue-link-"]').first().hover();
    await group.locator('[data-testid="remote-issue-picker-edit-menu"]').waitFor({
      state: 'visible',
    });
    expect(await page.locator('[data-testid="remote-issue-picker-query"]').count()).toBe(0);
    await group.locator('[data-testid="remote-issue-picker-unlink"]').click();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid^="timer-group-remote-issue-link-"]') &&
        !!document.querySelector('[data-testid^="timer-group-remote-issue-unlinked-"]'),
    );

    await page.close();
  });

  it('6.1/6.2 searches by exact id, and 6.2 covers validation, not-found, network failure, and bounded results', async () => {
    const { taskId, trackerId } = await setupClientAndTask('IdSearch');
    const page = await loginAsInBrowser('remoteissuepickerui@example.com', trackerId);
    await page.waitForSelector('[data-testid="timer-view-page"]');
    await page.waitForSelector(`[data-testid="timer-group-${taskId}"]`);

    let groupKey = taskId;
    let group = page.locator(`[data-testid="timer-group-${groupKey}"]`);

    // --- Exact-ID search success ---
    await mockOpenProject(page, {
      onById: (id) => ({ status: 200, body: { id, subject: 'Exact Issue' } }),
    });
    await openRemoteIssuePicker(group);
    await page.waitForSelector('[data-testid="remote-issue-picker-mode"]');

    await page
      .locator(
        '[data-testid="remote-issue-picker-query"] input, [data-testid="remote-issue-picker-query"]',
      )
      .first()
      .fill('999');
    await page.click('[data-testid="remote-issue-picker-submit"]');
    await page.waitForSelector('[data-testid="remote-issue-picker-result-999"]');
    await page.click('[data-testid="remote-issue-picker-result-999"]');
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid^="timer-group-remote-issue-link-"]')
          ?.textContent?.trim() === '#999',
    );
    groupKey = await groupKeyFromIssueLink(page);
    group = page.locator(`[data-testid="timer-group-${groupKey}"]`);
    await page.waitForSelector(`[data-testid="timer-group-remote-issue-link-${groupKey}"]`);
    // Close any leftover popover from the pre-reassign group instance.
    await page.keyboard.press('Escape');

    async function openPickerOnCurrentGroup() {
      await openRemoteIssuePicker(group);
      await page.waitForSelector('[data-testid="remote-issue-picker-query"]', {
        state: 'visible',
      });
    }

    async function fillQuery(value: string) {
      const locator = page
        .locator(
          '[data-testid="remote-issue-picker-query"] input, [data-testid="remote-issue-picker-query"]',
        )
        .first();
      await locator.waitFor({ state: 'visible' });
      await locator.fill(value);
    }

    // --- Invalid ID input: no network call, validation message shown ---
    let networkCalled = false;
    await page.unroute(`${OPENPROJECT_BASE_URL}/api/v3/work_packages**`);
    await page.route(`${OPENPROJECT_BASE_URL}/api/v3/work_packages**`, async (route) => {
      networkCalled = true;
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    await openPickerOnCurrentGroup();
    await page
      .locator('[data-testid="remote-issue-picker-mode"]')
      .getByRole('button', { name: /id/i })
      .click();
    await fillQuery('');
    await page.click('[data-testid="remote-issue-picker-submit"]');
    await page.waitForFunction(() => document.body.textContent?.includes('Enter a valid issue id'));
    expect(networkCalled).toBe(false);

    // --- ID not found ---
    await page.unroute(`${OPENPROJECT_BASE_URL}/api/v3/work_packages**`);
    await mockOpenProject(page, { onById: () => ({ status: 404, body: {} }) });
    await fillQuery('12345');
    await page.click('[data-testid="remote-issue-picker-submit"]');
    await page.waitForFunction(() =>
      document.body.textContent?.includes('No issue was found with that id'),
    );

    // --- Network/remote failure ---
    await page.unroute(`${OPENPROJECT_BASE_URL}/api/v3/work_packages**`);
    await page.route(`${OPENPROJECT_BASE_URL}/api/v3/work_packages**`, async (route) => {
      await route.abort('failed');
    });
    await page.click('[data-testid="remote-issue-picker-submit"]');
    await page.waitForFunction(() =>
      document.body.textContent?.includes('The tracker could not be reached'),
    );

    // --- Bounded title results: mocked backend returns more than the cap; UI must still cap at 25 ---
    await page.unroute(`${OPENPROJECT_BASE_URL}/api/v3/work_packages**`);
    const oversized = Array.from({ length: 40 }, (_, i) => ({
      id: String(i + 1),
      subject: `Bounded Issue ${i + 1}`,
    }));
    await mockOpenProject(page, {
      onSearch: () => ({ status: 200, body: workPackagesPayload(oversized) }),
    });
    await page
      .locator('[data-testid="remote-issue-picker-mode"]')
      .getByRole('button', { name: /title/i })
      .click();
    await fillQuery('Bounded');
    await page.click('[data-testid="remote-issue-picker-submit"]');
    await page.waitForSelector('[data-testid="remote-issue-picker-results"]');
    const resultCount = await page
      .locator('[data-testid="remote-issue-picker-results"] li')
      .count();
    expect(resultCount).toBeLessThanOrEqual(25);

    await page.close();
    expect(taskId).toBeTruthy();
  });

  it('5.2 applies the project scope by default, widens on toggle-off, and flags an out-of-scope id result', async () => {
    const scopeRootId = '3';
    const { taskId, trackerId } = await setupClientAndTask('Scope', {
      remoteProjectId: scopeRootId,
      remoteProjectTitle: 'Spike Root',
    });
    const page = await loginAsInBrowser('remoteissuepickerui@example.com', trackerId);
    await page.waitForSelector('[data-testid="timer-view-page"]');
    await page.waitForSelector(`[data-testid="timer-group-${taskId}"]`);
    const group = page.locator(`[data-testid="timer-group-${taskId}"]`);

    const requestPaths: string[] = [];
    await page.route(`${OPENPROJECT_BASE_URL}/api/v3/**`, async (route) => {
      const reqUrl = new URL(route.request().url());
      requestPaths.push(reqUrl.pathname + reqUrl.search);

      // Scoped exact lookup for id 39 (outside scope): no match.
      if (reqUrl.pathname === `/api/v3/projects/${scopeRootId}/work_packages`) {
        const filters = reqUrl.searchParams.get('filters') ?? '';
        if (filters.includes('"39"')) {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ _embedded: { elements: [] } }),
          });
          return;
        }
        // Scoped title search.
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            _embedded: { elements: [{ id: 111, subject: 'Scoped Match' }] },
          }),
        });
        return;
      }
      // Direct (unscoped) lookup of id 39: found, but outside the applied scope.
      if (reqUrl.pathname === '/api/v3/work_packages/39') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ id: 39, subject: 'Unrelated Issue' }),
        });
        return;
      }
      // Tracker-wide title search (toggle off).
      if (reqUrl.pathname === '/api/v3/work_packages') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            _embedded: { elements: [{ id: 222, subject: 'Wide Match' }] },
          }),
        });
        return;
      }
      await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    });

    await openRemoteIssuePicker(group);
    await page.waitForSelector('[data-testid="remote-issue-picker-query"]');

    // Toggle defaults on.
    const toggle = page.locator('[data-testid="remote-issue-picker-scope-toggle"]');
    expect(await toggle.getAttribute('aria-checked')).toBe('true');

    await page
      .locator('[data-testid="remote-issue-picker-mode"]')
      .getByRole('button', { name: /title/i })
      .click();
    await page
      .locator(
        '[data-testid="remote-issue-picker-query"] input, [data-testid="remote-issue-picker-query"]',
      )
      .first()
      .fill('Match');
    await page.click('[data-testid="remote-issue-picker-submit"]');
    await page.waitForSelector('[data-testid="remote-issue-picker-result-111"]');
    expect(
      requestPaths.some((p) => p.startsWith(`/api/v3/projects/${scopeRootId}/work_packages`)),
    ).toBe(true);

    // Widen: turn the toggle off and submit again — expect the tracker-wide path.
    await toggle.click();
    expect(await toggle.getAttribute('aria-checked')).toBe('false');
    requestPaths.length = 0;
    await page.click('[data-testid="remote-issue-picker-submit"]');
    await page.waitForSelector('[data-testid="remote-issue-picker-result-222"]');
    expect(requestPaths.some((p) => p.startsWith('/api/v3/work_packages?'))).toBe(true);
    expect(
      requestPaths.some((p) => p.startsWith(`/api/v3/projects/${scopeRootId}/work_packages`)),
    ).toBe(false);

    // Re-open (toggle resets on) and look up an id outside the scope.
    await dismissRemoteIssuePicker(page);
    await openRemoteIssuePicker(group);
    await page.waitForSelector('[data-testid="remote-issue-picker-query"]');
    expect(
      await page
        .locator('[data-testid="remote-issue-picker-scope-toggle"]')
        .getAttribute('aria-checked'),
    ).toBe('true');
    await page
      .locator(
        '[data-testid="remote-issue-picker-query"] input, [data-testid="remote-issue-picker-query"]',
      )
      .first()
      .fill('39');
    await page.click('[data-testid="remote-issue-picker-submit"]');
    await page.waitForSelector('[data-testid="remote-issue-picker-result-39"]');
    await page.waitForSelector('[data-testid="remote-issue-picker-out-of-scope-hint"]');

    await page.click('[data-testid="remote-issue-picker-result-39"]');
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid^="timer-group-remote-issue-link-"]')
          ?.textContent?.trim() === '#39',
    );

    await page.close();
  });
});

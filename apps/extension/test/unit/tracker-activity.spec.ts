import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { effectScope } from 'vue';
import { createMemoryActivityStore } from '../../src/activity/activity-store.js';
import type { ActivityRecord } from '../../src/activity/activity-store.js';
import { destinationKey } from '../../src/approvals/approvals.js';
import type { DestinationApproval } from '../../src/approvals/approvals.js';
import { useTrackerActivity } from '../../src/composables/use-tracker-activity.js';

const OPENED_AT = Date.parse('2026-10-05T10:00:00.000Z');
const destination: DestinationApproval = {
  websiteOrigin: 'https://time.example.com',
  provider: 'redmine',
  origin: 'https://rm.example.com',
  basePath: '',
};
const fetched: ActivityRecord = {
  at: '2026-10-05T09:58:00.000Z',
  operation: 'fetchTimeLogs',
  outcome: 'ok',
};
const created: ActivityRecord = {
  at: '2026-10-05T10:00:05.000Z',
  operation: 'createTimeLog',
  outcome: 'permission',
};

// Lets the store's pending load settle; setTimeout itself is not faked.
const settle = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

function openPage(store = createMemoryActivityStore()) {
  const scope = effectScope();
  const page = scope.run(() => useTrackerActivity(store))!;
  return { store, page, close: () => scope.stop() };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(OPENED_AT);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useTrackerActivity', () => {
  it('shows the activity stored before the page opened', async () => {
    const store = createMemoryActivityStore();
    await store.record(destination, fetched);
    const { page } = openPage(store);

    await settle();

    expect(page.activity.value).toEqual({ [destinationKey(destination)]: fetched });
    expect(page.now.value).toBe(OPENED_AT);
  });

  it('shows no activity when the stored activity cannot be read', async () => {
    const { page } = openPage({
      ...createMemoryActivityStore(),
      load: () => Promise.reject(new Error('storage unavailable')),
    });

    await settle();

    expect(page.activity.value).toEqual({});
  });

  it('follows a storage change and moves the clock to the moment it arrived', async () => {
    const { store, page } = openPage();
    await settle();

    vi.setSystemTime(OPENED_AT + 5000);
    await store.record(destination, created);

    expect(page.activity.value).toEqual({ [destinationKey(destination)]: created });
    expect(page.now.value).toBe(OPENED_AT + 5000);
  });

  it('moves the clock on every 30 seconds while the page is open', () => {
    const { page } = openPage();

    vi.advanceTimersByTime(29_999);
    expect(page.now.value).toBe(OPENED_AT);

    vi.advanceTimersByTime(1);
    expect(page.now.value).toBe(OPENED_AT + 30_000);
  });

  it('stops following storage and the clock once the page closes', async () => {
    const { store, page, close } = openPage();
    await settle();

    close();
    await store.record(destination, created);
    vi.advanceTimersByTime(60_000);

    expect(page.activity.value).toEqual({});
    expect(page.now.value).toBe(OPENED_AT);
    expect(vi.getTimerCount()).toBe(0);
  });
});

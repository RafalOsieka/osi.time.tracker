import { describe, expect, it } from 'vitest';
import { RemoteAdapterError } from '@osi/time-tracker-remote-trackers/contracts';
import type { RemoteTimeLogDto } from '@osi/time-tracker-remote-trackers/contracts';
import { createRemoteSyncClient } from '../../app/utils/remote/remote-sync-client';
import { FakeTracker } from '../support/fake-tracker';

function log(overrides: Partial<RemoteTimeLogDto> = {}): RemoteTimeLogDto {
  return {
    remoteLogId: '11',
    remoteIssueId: '42',
    spentOn: '2026-03-15',
    durationSeconds: 3600,
    activityId: '1',
    activityName: 'Dev',
    comment: null,
    remoteUserId: '7',
    remoteIssueTitle: 'Fix rounding',
    ...overrides,
  };
}

const day = { spentOn: '2026-03-15', workPackageIds: ['42'] };
const month = { from: '2026-03-01', to: '2026-03-31' };

describe('createRemoteSyncClient', () => {
  it('fetches Remote logs without resolving the current account', async () => {
    const tracker = new FakeTracker({ logs: [log()] });
    const client = createRemoteSyncClient(tracker);

    await expect(client.fetchTimeLogs(day)).resolves.toEqual([log()]);
    await expect(client.fetchTimeLogsInRange(month)).resolves.toEqual([log()]);
    expect(tracker.calls.map((call) => call.operation)).toEqual([
      'fetchTimeLogs',
      'fetchTimeLogsInRange',
    ]);
  });

  it.each([
    ['same-day', (client: ReturnType<typeof createRemoteSyncClient>) => client.fetchTimeLogs(day)],
    [
      'date-range',
      (client: ReturnType<typeof createRemoteSyncClient>) => client.fetchTimeLogsInRange(month),
    ],
  ])('answers a repeated %s fetch from the cache', async (_kind, fetch) => {
    const tracker = new FakeTracker({ logs: [log()] });
    const client = createRemoteSyncClient(tracker);

    const first = await fetch(client);
    const second = await fetch(client);

    expect(second).toBe(first);
    expect(tracker.calls).toHaveLength(1);
  });

  it('shares one request between fetches of the same day made at the same time', async () => {
    const tracker = new FakeTracker({ logs: [log()] });
    const release = tracker.hold('fetchTimeLogs');
    const client = createRemoteSyncClient(tracker);

    const both = Promise.all([client.fetchTimeLogs(day), client.fetchTimeLogs(day)]);
    release();

    await expect(both).resolves.toEqual([[log()], [log()]]);
    expect(tracker.calls).toHaveLength(1);
  });

  it('fetches again after the caches are invalidated', async () => {
    const tracker = new FakeTracker({ logs: [log()] });
    const client = createRemoteSyncClient(tracker);
    await client.fetchTimeLogs(day);

    client.invalidateCaches();
    await client.fetchTimeLogs(day);

    expect(tracker.callsOf('fetchTimeLogs')).toHaveLength(2);
  });

  it('does not cache a failed fetch', async () => {
    const tracker = new FakeTracker({ logs: [log()] });
    tracker.failNext('fetchTimeLogsInRange', new RemoteAdapterError('error.remoteAuth'));
    const client = createRemoteSyncClient(tracker);

    await expect(client.fetchTimeLogsInRange(month)).rejects.toMatchObject({
      messageKey: 'error.remoteAuth',
    });
    await expect(client.fetchTimeLogsInRange(month)).resolves.toEqual([log()]);
  });
});

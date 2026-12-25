import { describe, expect, it } from 'vitest';
import { ref } from 'vue';
import type { RemoteTimeLogDto } from '@osi/time-tracker-remote-trackers/contracts';
import { useRemoteDayLogs } from '../../app/composables/use-remote-day-logs';
import type { TrackerDto } from '../../shared/types/tracker';
import { FakeTracker, connectionFailures } from '../support/fake-tracker';
import { installFakeTracker } from '../support/install-fake-tracker';

const config: TrackerDto = {
  id: 'cfg-1',
  name: 'Tracker 1',
  systemType: 'openproject',
  baseUrl: 'https://op.example.com',
  directBrowserAccess: true,
  roundingRule: 'none',
  createdAt: '',
  updatedAt: '',
};

function log(remoteLogId: string, remoteIssueId: string, spentOn = '2026-03-15'): RemoteTimeLogDto {
  return {
    remoteLogId,
    remoteIssueId,
    spentOn,
    durationSeconds: 3600,
    activityId: '1',
    activityName: 'Dev',
    comment: null,
    remoteUserId: '7',
    remoteIssueTitle: null,
  };
}

function setup(logs: Array<RemoteTimeLogDto> = []) {
  const tracker = new FakeTracker({ logs });
  installFakeTracker(tracker);
  return { tracker, ...useRemoteDayLogs(ref('2026-03-15')) };
}

describe('useRemoteDayLogs', () => {
  it("loads the day's Remote logs once and filters them by issue", async () => {
    const { tracker, ensureLoaded, logsFor } = setup([
      log('1', '10'),
      log('2', '11'),
      log('3', '10', '2026-03-14'),
    ]);

    await ensureLoaded(config, ['10', '11']);
    await ensureLoaded(config, ['10', '11']);

    expect(logsFor(config.id, '10')).toMatchObject({ loaded: true, errorKey: null });
    expect(logsFor(config.id, '10').logs.map((entry) => entry.remoteLogId)).toEqual(['1']);
    expect(tracker.calls).toEqual([
      {
        operation: 'fetchTimeLogs',
        args: [{ spentOn: '2026-03-15', workPackageIds: ['10', '11'] }],
      },
    ]);
  });

  it('surfaces errors and fetches again on retry', async () => {
    const { tracker, ensureLoaded, retry, logsFor } = setup([log('1', '10')]);
    tracker.failNext('fetchTimeLogs', new Error('network'));

    await ensureLoaded(config, ['10']);
    expect(logsFor(config.id, '10').errorKey).toBe('error.remoteTimeLogsFetchFailed');

    await retry(config, ['10']);
    expect(logsFor(config.id, '10')).toMatchObject({ errorKey: null, loaded: true });
    expect(logsFor(config.id, '10').logs).toHaveLength(1);
  });

  it('fetches fresh Remote logs on retry after a successful load', async () => {
    const { tracker, ensureLoaded, retry, logsFor } = setup();
    await ensureLoaded(config, ['10']);

    tracker.logs.push(log('2', '10'));
    await retry(config, ['10']);

    expect(logsFor(config.id, '10').logs.map((entry) => entry.remoteLogId)).toEqual(['2']);
  });

  it.each(connectionFailures)(
    'reports $name with the connection error',
    async ({ arrange, messageKey }) => {
      const { tracker, ensureLoaded, logsFor } = setup();
      arrange(tracker);

      await ensureLoaded({ ...config, directBrowserAccess: false }, ['10']);

      expect(logsFor(config.id, '10').errorKey).toBe(messageKey);
      expect(tracker.calls).toEqual([]);
    },
  );
});

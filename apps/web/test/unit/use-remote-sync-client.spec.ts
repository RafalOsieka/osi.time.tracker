import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RemoteAdapterError,
  type RemoteTimeLogDto,
} from '@osi/time-tracker-remote-trackers/contracts';
import type { TrackerDto } from '../../shared/types/tracker';

const getCurrentAccount = vi.fn();
const fetchTimeLogs = vi.fn();
const fetchTimeLogsInRange = vi.fn();
const createTimeEntry = vi.fn();
const getSecret = vi.fn(() => 'secret');

// oxlint-disable-next-line anti-slop/no-module-mocking -- remote client factory is not injectable here
vi.mock('../../app/utils/remote/create-remote-adapter', () => ({
  createRemoteAdapter: () => ({
    getCurrentAccount,
    fetchTimeLogs,
    fetchTimeLogsInRange,
    createTimeEntry,
  }),
}));

// oxlint-disable-next-line anti-slop/no-module-mocking -- cookie secret composable has no test seam
vi.mock('../../app/composables/use-tracker-secret', () => ({
  useTrackerSecret: () => ({
    get: getSecret,
    set: vi.fn(),
    clear: vi.fn(),
  }),
}));

const { mapRemoteSyncClientError, useRemoteSyncClient } =
  await import('../../app/composables/use-remote-sync-client');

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

describe('useRemoteSyncClient', () => {
  beforeEach(() => {
    getCurrentAccount.mockReset();
    fetchTimeLogs.mockReset();
    fetchTimeLogsInRange.mockReset();
    createTimeEntry.mockReset();
    getSecret.mockClear();
    fetchTimeLogs.mockResolvedValue([log()]);
    fetchTimeLogsInRange.mockResolvedValue([log()]);
    createTimeEntry.mockResolvedValue({ remoteLogId: '99' });
  });

  it('never resolves the current account to fetch logs', async () => {
    const client = useRemoteSyncClient(config);
    await client.fetchTimeLogs({ spentOn: '2026-03-15', workPackageIds: ['42'] });
    await client.fetchTimeLogsInRange({ from: '2026-08-01', to: '2026-08-31' });
    expect(getCurrentAccount).not.toHaveBeenCalled();
    expect(fetchTimeLogs).toHaveBeenCalledWith({
      spentOn: '2026-03-15',
      workPackageIds: ['42'],
    });
    expect(fetchTimeLogsInRange).toHaveBeenCalledWith({ from: '2026-08-01', to: '2026-08-31' });
  });

  it.each([
    {
      name: 'time logs',
      fetch: (client: ReturnType<typeof useRemoteSyncClient>) =>
        client.fetchTimeLogs({ spentOn: '2026-03-15', workPackageIds: ['42'] }),
      adapterFetch: fetchTimeLogs,
    },
    {
      name: 'range time logs',
      fetch: (client: ReturnType<typeof useRemoteSyncClient>) =>
        client.fetchTimeLogsInRange({ from: '2026-08-01', to: '2026-08-31' }),
      adapterFetch: fetchTimeLogsInRange,
    },
  ])(
    'returns cached $name on a second fetch with the same key',
    async ({ fetch, adapterFetch }) => {
      const client = useRemoteSyncClient(config);
      const first = await fetch(client);
      const second = await fetch(client);
      expect(first).toEqual([log()]);
      expect(second).toBe(first);
      expect(adapterFetch).toHaveBeenCalledTimes(1);
    },
  );

  it('invalidates caches so the next fetch hits the adapter again', async () => {
    const client = useRemoteSyncClient(config);
    await client.fetchTimeLogs({ spentOn: '2026-03-15', workPackageIds: ['42'] });
    client.invalidateCaches();
    await client.fetchTimeLogs({ spentOn: '2026-03-15', workPackageIds: ['42'] });
    expect(fetchTimeLogs).toHaveBeenCalledTimes(2);
  });

  it('maps range-fetch adapter errors to translation keys', async () => {
    fetchTimeLogsInRange.mockRejectedValueOnce(
      new RemoteAdapterError('error.remoteTimeLogsFetchFailed'),
    );
    const client = useRemoteSyncClient(config);
    await expect(
      client.fetchTimeLogsInRange({ from: '2026-08-01', to: '2026-08-31' }),
    ).rejects.toMatchObject({ messageKey: 'error.remoteTimeLogsFetchFailed' });
  });

  it('validates an existing log using fresh remote data without creating anything', async () => {
    const client = useRemoteSyncClient(config);
    await client.fetchTimeLogs({ spentOn: '2026-03-15', workPackageIds: ['42'] });
    await expect(
      client.validateExistingTimeLog({
        remoteLogId: '11',
        remoteIssueId: '42',
        spentOn: '2026-03-15',
        durationSeconds: 3600,
        activityId: '1',
        comment: '',
      }),
    ).resolves.toBeUndefined();
    expect(fetchTimeLogs).toHaveBeenCalledTimes(2);
    expect(getCurrentAccount).not.toHaveBeenCalled();
    expect(createTimeEntry).not.toHaveBeenCalled();
  });

  it.each([
    { remoteLogId: 'different' },
    { remoteIssueId: 'other' },
    { spentOn: '2026-03-16' },
    { durationSeconds: 1800 },
    { activityId: '2' },
    { comment: 'different' },
  ])('rejects a mismatching existing log: %j', async (overrides) => {
    fetchTimeLogs.mockResolvedValue([log(overrides)]);
    const client = useRemoteSyncClient(config);
    await expect(
      client.validateExistingTimeLog({
        remoteLogId: '11',
        remoteIssueId: '42',
        spentOn: '2026-03-15',
        durationSeconds: 3600,
        activityId: '1',
        comment: '',
      }),
    ).rejects.toMatchObject({ messageKey: 'error.remoteExportExistingLogMismatch' });
    expect(createTimeEntry).not.toHaveBeenCalled();
  });

  it('maps adapter errors to translation keys', () => {
    expect(mapRemoteSyncClientError(new RemoteAdapterError('error.remoteAuth'), 'fallback')).toBe(
      'error.remoteAuth',
    );
    expect(mapRemoteSyncClientError(new Error('nope'), 'fallback')).toBe('fallback');
  });
});

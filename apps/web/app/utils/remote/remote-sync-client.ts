import type {
  RemoteTimeEntryDeleteOutcome,
  RemoteTimeLogDto,
  RemoteTrackerAdapter,
} from '@osi/time-tracker-remote-trackers/contracts';

export type RemoteSyncClient = ReturnType<typeof createRemoteSyncClient>;

/**
 * Remote Sync's view of one connected Tracker: same-day and date-range Remote logs, cached per
 * key with in-flight requests shared, plus Remote log create and delete. Log fetches rely on the
 * provider's own current-user filter rather than a preceding account lookup.
 */
export function createRemoteSyncClient(remote: RemoteTrackerAdapter) {
  const logsCache = new Map<string, Array<RemoteTimeLogDto>>();
  const inFlightLogs = new Map<string, Promise<Array<RemoteTimeLogDto>>>();

  /** Answers `key` from the cache or a request already running, else runs `load` once. */
  async function cached(
    key: string,
    load: () => Promise<Array<RemoteTimeLogDto>>,
  ): Promise<Array<RemoteTimeLogDto>> {
    const hit = logsCache.get(key);
    if (hit) {
      return hit;
    }

    const existing = inFlightLogs.get(key);
    if (existing) {
      return existing;
    }

    const promise = load().then((logs) => {
      logsCache.set(key, logs);
      return logs;
    });
    inFlightLogs.set(key, promise);
    try {
      return await promise;
    } finally {
      inFlightLogs.delete(key);
    }
  }

  function fetchTimeLogs(input: {
    spentOn: string;
    workPackageIds: Array<string>;
  }): Promise<Array<RemoteTimeLogDto>> {
    const key = `day:${input.spentOn}:${[...input.workPackageIds].sort().join(',')}`;
    return cached(key, () =>
      remote.fetchTimeLogs({ spentOn: input.spentOn, workPackageIds: input.workPackageIds }),
    );
  }

  function fetchTimeLogsInRange(input: {
    from: string;
    to: string;
  }): Promise<Array<RemoteTimeLogDto>> {
    return cached(`range:${input.from}:${input.to}`, () =>
      remote.fetchTimeLogsInRange({ from: input.from, to: input.to }),
    );
  }

  function createTimeEntry(input: {
    remoteIssueId: string;
    spentOn: string;
    durationSeconds: number;
    activityId: string;
    comment?: string;
  }): Promise<{ remoteLogId: string }> {
    return remote.createTimeEntry(input);
  }

  function deleteTimeEntry(remoteLogId: string): Promise<RemoteTimeEntryDeleteOutcome> {
    return remote.deleteTimeEntry(remoteLogId);
  }

  function invalidateCaches(): void {
    logsCache.clear();
  }

  return {
    fetchTimeLogs,
    fetchTimeLogsInRange,
    createTimeEntry,
    deleteTimeEntry,
    invalidateCaches,
  };
}

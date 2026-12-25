import { ref } from 'vue';
import type { Ref } from 'vue';
import type { RemoteTimeLogDto } from '@osi/time-tracker-remote-trackers/contracts';
import type { TrackerDto } from '../../shared/types/tracker';
import { extractCaughtMessageKey } from '../utils/extract-message-key';
import { createRemoteSyncClient } from '../utils/remote/remote-sync-client';
import type { RemoteSyncClient } from '../utils/remote/remote-sync-client';
import { useTrackerConnection } from './use-tracker-connection';

export interface RemoteDayLogsState {
  logs: Array<RemoteTimeLogDto>;
  loading: boolean;
  errorKey: string | null;
  loaded: boolean;
}

const EMPTY_LOGS_STATE: RemoteDayLogsState = {
  logs: [],
  loading: false,
  errorKey: null,
  loaded: false,
};

function remoteLogsKey(configId: string, spentOn: string, workPackageIds: Array<string>): string {
  return `${configId}:${spentOn}:${[...workPackageIds].sort().join(',')}`;
}

/**
 * Config-keyed same-day remote time-log loader with per-issue filtering, over one Remote Sync
 * client per Tracker from the Tracker connection.
 */
export function useRemoteDayLogs(date: Ref<string>) {
  const connection = useTrackerConnection();
  const remoteLogsByConfig = ref<Record<string, RemoteDayLogsState>>({});
  const clientByConfigId = new Map<string, RemoteSyncClient>();

  function clientFor(config: TrackerDto) {
    let client = clientByConfigId.get(config.id);
    if (!client) {
      client = createRemoteSyncClient(connection.connect(config));
      clientByConfigId.set(config.id, client);
    }
    return client;
  }

  async function ensureLoaded(
    config: TrackerDto,
    workPackageIds: Array<string>,
    force = false,
  ): Promise<void> {
    const key = remoteLogsKey(config.id, date.value, workPackageIds);
    if (!force && remoteLogsByConfig.value[key]?.loaded) {
      return;
    }
    remoteLogsByConfig.value = {
      ...remoteLogsByConfig.value,
      [key]: { logs: [], loading: true, errorKey: null, loaded: false },
    };
    try {
      const logs = await clientFor(config).fetchTimeLogs({
        spentOn: date.value,
        workPackageIds,
      });
      remoteLogsByConfig.value = {
        ...remoteLogsByConfig.value,
        [key]: { logs, loading: false, errorKey: null, loaded: true },
      };
    } catch (err) {
      remoteLogsByConfig.value = {
        ...remoteLogsByConfig.value,
        [key]: {
          logs: [],
          loading: false,
          errorKey: extractCaughtMessageKey(err, 'error.remoteTimeLogsFetchFailed'),
          loaded: true,
        },
      };
    }
  }

  async function retry(config: TrackerDto, workPackageIds: Array<string>): Promise<void> {
    clientFor(config).invalidateCaches();
    await ensureLoaded(config, workPackageIds, true);
  }

  function logsFor(
    configId: string | null | undefined,
    remoteIssueId: string | null | undefined,
  ): RemoteDayLogsState {
    if (!configId || !remoteIssueId) {
      return EMPTY_LOGS_STATE;
    }

    const matchingKeys = Object.keys(remoteLogsByConfig.value).filter((key) =>
      key.startsWith(`${configId}:${date.value}:`),
    );
    const states = matchingKeys.map((key) => remoteLogsByConfig.value[key]!);
    if (states.some((state) => state.loading)) {
      return { logs: [], loading: true, errorKey: null, loaded: false };
    }
    const errorState = states.find((state) => state.errorKey);
    if (errorState) {
      return {
        logs: [],
        loading: false,
        errorKey: errorState.errorKey,
        loaded: true,
      };
    }
    const logs = states
      .flatMap((state) => state.logs)
      .filter((log) => log.remoteIssueId === remoteIssueId);
    return { logs, loading: false, errorKey: null, loaded: states.length > 0 };
  }

  return {
    ensureLoaded,
    retry,
    logsFor,
    clientFor,
    remoteLogsByConfig,
  };
}

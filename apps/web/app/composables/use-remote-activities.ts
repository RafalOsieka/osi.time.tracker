import { ref } from 'vue';
import type {
  RemoteFieldOption,
  TrackerSystemType,
} from '@osi/time-tracker-remote-trackers/contracts';
import { resolveActivityScope } from '@osi/time-tracker-remote-trackers/contracts';
import type { TrackerDto } from '../../shared/types/tracker';
import { extractCaughtMessageKey } from '../utils/extract-message-key';
import { useTrackerConnection } from './use-tracker-connection';

export interface RemoteActivitiesState {
  options: Array<RemoteFieldOption>;
  loading: boolean;
  errorKey: string | null;
  loaded: boolean;
}

/** The slice of a tracker config needed to resolve an activity scope. */
export interface ActivityScopeConfig {
  id: string;
  systemType: TrackerSystemType;
}

const EMPTY_ACTIVITIES_STATE: RemoteActivitiesState = {
  options: [],
  loading: false,
  errorKey: null,
  loaded: false,
};

function scopeKeyFor(config: ActivityScopeConfig, remoteIssueId: string): string {
  return `${config.id}:${resolveActivityScope(config.systemType, remoteIssueId)}`;
}

/**
 * Scope-keyed remote activity options loader. The cache key is
 * `configId:<provider-defined scope>`: a tracker whose activities
 * are a global enumeration (Redmine) shares one entry across every issue, and
 * one whose activities depend on the work package (OpenProject) keeps a
 * distinct entry per issue. Owns cache, in-flight dedupe, ensureLoaded/retry,
 * and selectors; Trackers are reached through the Tracker connection.
 */
export function useRemoteActivities() {
  const connection = useTrackerConnection();
  const activitiesByScopeKey = ref<Record<string, RemoteActivitiesState>>({});
  const activitiesInFlight = new Map<string, Promise<void>>();

  async function ensureLoaded(
    config: TrackerDto,
    remoteIssueId: string,
    force = false,
  ): Promise<void> {
    const scopeKey = scopeKeyFor(config, remoteIssueId);
    if (!force && activitiesByScopeKey.value[scopeKey]?.loaded) {
      return;
    }
    if (!force) {
      const inflight = activitiesInFlight.get(scopeKey);
      if (inflight) {
        await inflight;
        return;
      }
    }

    const run = (async () => {
      activitiesByScopeKey.value = {
        ...activitiesByScopeKey.value,
        [scopeKey]: { options: [], loading: true, errorKey: null, loaded: false },
      };

      try {
        const options = await connection.connect(config).getActivityOptions(remoteIssueId);
        activitiesByScopeKey.value = {
          ...activitiesByScopeKey.value,
          [scopeKey]: {
            options,
            loading: false,
            errorKey: null,
            loaded: true,
          },
        };
      } catch (err) {
        activitiesByScopeKey.value = {
          ...activitiesByScopeKey.value,
          [scopeKey]: {
            options: [],
            loading: false,
            errorKey: extractCaughtMessageKey(err, 'error.remoteActivitiesFetchFailed'),
            loaded: true,
          },
        };
      }
    })();

    activitiesInFlight.set(scopeKey, run);
    try {
      await run;
    } finally {
      activitiesInFlight.delete(scopeKey);
    }
  }

  async function retry(config: TrackerDto, remoteIssueId: string): Promise<void> {
    await ensureLoaded(config, remoteIssueId, true);
  }

  function stateFor(
    config: ActivityScopeConfig | null | undefined,
    remoteIssueId: string | null | undefined,
  ) {
    if (!config || !remoteIssueId) {
      return EMPTY_ACTIVITIES_STATE;
    }
    return activitiesByScopeKey.value[scopeKeyFor(config, remoteIssueId)] ?? EMPTY_ACTIVITIES_STATE;
  }

  return {
    ensureLoaded,
    retry,
    stateFor,
    activitiesByScopeKey,
  };
}

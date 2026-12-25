import { RemoteAdapterError } from '@osi/time-tracker-remote-trackers/contracts';
import type { RemoteTrackerAdapter } from '@osi/time-tracker-remote-trackers/contracts';
import type { TrackerDto } from '../../../shared/types/tracker';

/** Where a Tracker connection finds the API key and how it reaches a Tracker on each route. */
export interface TrackerRoutes {
  /** The API key this browser holds for the Tracker, or null when none was entered. */
  apiKey(trackerId: string): string | null;
  /** Direct browser access: the provider adapter called straight from the page. */
  direct(tracker: TrackerDto, apiKey: string): RemoteTrackerAdapter;
  /** The Browser extension, which refuses an operation its handshake does not advertise. */
  extension(tracker: TrackerDto, apiKey: string): RemoteTrackerAdapter;
}

/** Turns a Tracker into a connected Remote adapter. Get it with `useTrackerConnection()`. */
export interface TrackerConnection {
  connect: (tracker: TrackerDto) => RemoteTrackerAdapter;
}

/**
 * Builds the Tracker connection over `routes`. Each operation looks up the API key first and
 * rejects with `error.remoteTrackerSecretRequired` when there is none, before anything reaches a
 * route. The route follows the Tracker's stored Direct browser access setting, with no fallback
 * to the other route (ADR-0003). Looking the key up per operation lets a connected adapter be
 * kept for a page's lifetime and still use a key entered later.
 */
export function createTrackerConnection(routes: TrackerRoutes): TrackerConnection {
  function route(tracker: TrackerDto): RemoteTrackerAdapter {
    const apiKey = routes.apiKey(tracker.id);
    if (!apiKey) {
      throw new RemoteAdapterError('error.remoteTrackerSecretRequired');
    }
    return tracker.directBrowserAccess
      ? routes.direct(tracker, apiKey)
      : routes.extension(tracker, apiKey);
  }

  return {
    connect: (tracker) => ({
      searchIssues: async (query, scope) => route(tracker).searchIssues(query, scope),
      getIssueById: async (remoteIssueId, scope) =>
        route(tracker).getIssueById(remoteIssueId, scope),
      listProjects: async () => route(tracker).listProjects(),
      getActivityOptions: async (remoteIssueId) => route(tracker).getActivityOptions(remoteIssueId),
      getCurrentAccount: async () => route(tracker).getCurrentAccount(),
      fetchTimeLogs: async (input) => route(tracker).fetchTimeLogs(input),
      fetchTimeLogsInRange: async (input) => route(tracker).fetchTimeLogsInRange(input),
      createTimeEntry: async (input) => route(tracker).createTimeEntry(input),
      deleteTimeEntry: async (remoteLogId) => route(tracker).deleteTimeEntry(remoteLogId),
    }),
  };
}

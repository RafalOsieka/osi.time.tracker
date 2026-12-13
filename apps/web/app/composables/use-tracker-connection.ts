import type { TrackerConnection } from '~/utils/remote/tracker-connection';

/**
 * The Tracker connection: `connect(tracker)` returns the Remote adapter every Tracker call goes
 * through. Call it in `setup`; the adapter it returns can be kept and used later.
 */
export function useTrackerConnection(): TrackerConnection {
  return useNuxtApp().$trackerConnection;
}

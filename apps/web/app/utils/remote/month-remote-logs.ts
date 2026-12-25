import type { RemoteTimeLogDto } from '@osi/time-tracker-remote-trackers/contracts';
import type { TrackerDto } from '../../../shared/types/tracker';
import { monthDateRange } from '../../../shared/utils/report-month';
import { extractCaughtMessageKey } from '../extract-message-key';
import type { TrackerConnection } from './tracker-connection';

/** One Tracker's Remote logs for a month, or the message key of why they could not be loaded. */
export type MonthRemoteLogs =
  | { status: 'ok'; logs: Array<RemoteTimeLogDto> }
  | { status: 'error'; errorKey: string };

const FETCH_FAILED = 'error.remoteTimeLogsFetchFailed';

/**
 * Loads the Remote logs of `month` (`YYYY-MM`) for each Tracker in `trackerIds`, keyed by id: one
 * range fetch per Tracker through the connection, all in parallel, each settling on its own so a
 * failure stays with its Tracker. An id missing from `trackers` (a Tracker deleted since the page
 * loaded) fails without a call. Used by the Monthly timesheet and the Client report.
 */
export async function loadMonthRemoteLogs(
  connection: TrackerConnection,
  month: string,
  trackerIds: ReadonlyArray<string>,
  trackers: ReadonlyArray<TrackerDto>,
): Promise<Record<string, MonthRemoteLogs>> {
  const range = monthDateRange(month);
  const byId = new Map(trackers.map((tracker) => [tracker.id, tracker]));

  const entries = await Promise.all(
    trackerIds.map(async (id): Promise<[string, MonthRemoteLogs]> => {
      const tracker = byId.get(id);
      if (!tracker) {
        return [id, { status: 'error', errorKey: FETCH_FAILED }];
      }
      try {
        const logs = await connection.connect(tracker).fetchTimeLogsInRange(range);
        return [id, { status: 'ok', logs }];
      } catch (err) {
        return [id, { status: 'error', errorKey: extractCaughtMessageKey(err, FETCH_FAILED) }];
      }
    }),
  );
  return Object.fromEntries(entries);
}

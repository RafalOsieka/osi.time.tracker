import { TRACKER_SYSTEM_TYPE_ORDER } from '@osi/time-tracker-remote-trackers/contracts';
import type { TrackerSystemType } from '@osi/time-tracker-remote-trackers/contracts';
import type { RemoteSyncRowState, RemoteSyncRowStateInput } from '../types/remote-sync-day';

/** System types with a registered adapter. */
export const IMPLEMENTED_SYSTEM_TYPES = new Set<TrackerSystemType>(TRACKER_SYSTEM_TYPE_ORDER);

/** True when `systemType` has a registered remote adapter. */
export function isImplementedTrackerSystemType(
  systemType: string | null | undefined,
): systemType is TrackerSystemType {
  if (systemType === null || systemType === undefined) {
    return false;
  }
  for (const implemented of TRACKER_SYSTEM_TYPE_ORDER) {
    if (implemented === systemType) {
      return true;
    }
  }
  return false;
}

/**
 * Pure, precedence-ordered mapping from a Task's resolvable Project/tracker
 * state to its explicit Remote Sync row state:
 * `no_project` → `no_tracker` → `system_not_implemented` → `unlinked` →
 * `issue_in_other_tracker` → `sent` → optional activity outcome (`activity_loading` / `activity_error` /
 * `no_activity`) → `manageable`.
 */
export function deriveRemoteSyncRowState(input: RemoteSyncRowStateInput): RemoteSyncRowState {
  if (!input.hasProject) {
    return 'no_project';
  }
  if (!input.hasTracker || !input.config) {
    return 'no_tracker';
  }
  if (!IMPLEMENTED_SYSTEM_TYPES.has(input.config.systemType)) {
    return 'system_not_implemented';
  }
  if (input.issueTrackerId === null) {
    return 'unlinked';
  }
  if (input.issueTrackerId !== input.config.id) {
    return 'issue_in_other_tracker';
  }
  if (input.hasExports) {
    return 'sent';
  }

  switch (input.activityStatus) {
    case 'loading':
      return 'activity_loading';
    case 'error':
      return 'activity_error';
    case 'empty':
      return 'no_activity';
    case 'available':
    default:
      return 'manageable';
  }
}

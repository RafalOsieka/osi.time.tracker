import { z } from 'zod';
import type { TrackerSystemType } from '@osi/time-tracker-remote-trackers/contracts';
import type { TrackerRoundingRule } from './tracker';

/**
 * Explicit per-row state on the Remote Sync page, derived by a pure shared
 * function (`deriveRemoteSyncRowState`). `no_project`/`no_tracker`/
 * `system_not_implemented`/`issue_in_other_tracker` render read-only with a
 * stated reason; `unlinked` is read-only but linkable; `sent` has finalized provenance for
 * the date; `manageable` (Ready) exposes in-place export editors. Activity
 * load outcomes (`activity_loading` / `activity_error` / `no_activity`) are
 * applied by the client after the static prerequisites resolve to manageable.
 */
export const remoteSyncRowStateSchema = z.enum([
  'no_project',
  'no_tracker',
  'system_not_implemented',
  'unlinked',
  'issue_in_other_tracker',
  'activity_loading',
  'activity_error',
  'no_activity',
  'sent',
  'manageable',
]);

export type RemoteSyncRowState = z.infer<typeof remoteSyncRowStateSchema>;

/**
 * Minimal config surface needed for row-state derivation and, on
 * manageable rows, for rounding. Never carries credential material.
 */
export interface RemoteSyncConfigSurfaceDto {
  id: string;
  systemType: TrackerSystemType;
  baseUrl: string;
  directBrowserAccess: boolean;
  roundingRule: TrackerRoundingRule;
}

/** A `RemoteIssueRefDto` shorn down to the fields the Remote Sync page needs. */
export interface RemoteSyncIssueRefDto {
  /** The Tracker the Remote issue lives in; it can differ from the Project's Tracker. */
  trackerId: string;
  remoteIssueId: string;
  cachedTitle: string;
}

/** One completed local time entry under a day-review task row. */
export interface RemoteSyncDayEntryDto {
  id: string;
  startedAt: string;
  stoppedAt: string;
  durationSeconds: number;
  /** True when at least one prior finalized export included this entry. */
  previouslyExported: boolean;
}

/**
 * Provenance for one successfully finalized or linked remote log on this
 * task/day. Identity is tracker-scoped.
 */
export interface RemoteSyncExportProvenanceDto {
  exportId: string;
  trackerId: string;
  remoteLogId: string;
  remoteIssueId: string;
  exportDurationSeconds: number;
  requiredFieldValues: Record<string, string>;
  entryIds: string[];
  createdAt: string;
}

export interface RemoteSyncDayRowDto {
  taskId: string;
  taskName: string;
  projectName: string | null;
  trackerName: string | null;
  totalSeconds: number;
  config: RemoteSyncConfigSurfaceDto | null;
  issueRef: RemoteSyncIssueRefDto | null;
  /** The owning project's remote project scope, or null when unset. */
  remoteProjectId: string | null;
  remoteProjectTitle: string | null;
  /** Completed entries attributed to this task on the requested local day. */
  entries: RemoteSyncDayEntryDto[];
  /** Prior finalized exports for this task on the requested local day. */
  exports: RemoteSyncExportProvenanceDto[];
}

/** The day-review aggregate returned by `GET /api/sync/day`. */
export interface RemoteSyncDayDto {
  date: string;
  rows: RemoteSyncDayRowDto[];
  untitledTotalSeconds: number;
}

export const remoteSyncDayQuerySchema = z.object({
  date: z
    .string({ error: 'error.remoteSyncDateRequired' })
    .regex(/^\d{4}-\d{2}-\d{2}$/, { error: 'error.remoteSyncDateInvalid' })
    .refine((value) => !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime()), {
      error: 'error.remoteSyncDateInvalid',
    }),
});

export type RemoteSyncDayQuery = z.infer<typeof remoteSyncDayQuerySchema>;

/** Input to `deriveRemoteSyncRowState`, the pure precedence-ordered state mapping. */
export interface RemoteSyncRowStateInput {
  hasProject: boolean;
  hasTracker: boolean;
  /** The Project's Tracker, when active. */
  config: { id: string; systemType: TrackerSystemType } | null;
  /** The Tracker of the Task's Remote issue; null when the Task is unlinked. */
  issueTrackerId: string | null;
  /** True when at least one finalized export exists for this task/date. */
  hasExports?: boolean;
  /**
   * Optional activity-fetch outcome applied only after static prerequisites
   * resolve to a linked, implemented tracker. Omitted/undefined leaves
   * the static mapping unchanged (typically `manageable`).
   */
  activityStatus?: 'loading' | 'error' | 'empty' | 'available';
}

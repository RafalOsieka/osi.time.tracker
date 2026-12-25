import { and, eq, inArray } from 'drizzle-orm';
import { getDb } from '../db/index';
import { tasks, trackers } from '../db/schema';
import { deriveIssueUrl } from '@osi/time-tracker-remote-trackers/contracts';
import type { RemoteIssueRefDto } from '../../shared/types/remote-issue-ref';
import { isImplementedTrackerSystemType } from '../../shared/utils/remote-sync-row-state';

export type TaskRefRow = {
  id: string;
  userId: string;
  trackerId: string | null;
  remoteIssueId: string | null;
  remoteIssueCachedTitle: string | null;
  remoteIssueCachedProjectTitle: string | null;
  remoteIssueCreatedAt: Date | null;
  remoteIssueUpdatedAt: Date | null;
};

/** The Tracker a Remote issue lives in, as far as its address needs it. */
export interface IssueTrackerRef {
  baseUrl: string | null;
  systemType: string | null;
  deletedAt: Date | null;
}

/** The issue's address in its Tracker; none while that Tracker is deleted or unknown. */
export function activeIssueUrl(
  tracker: IssueTrackerRef | null | undefined,
  remoteIssueId: string,
): string | undefined {
  return tracker &&
    tracker.deletedAt === null &&
    tracker.baseUrl !== null &&
    tracker.baseUrl !== undefined &&
    isImplementedTrackerSystemType(tracker.systemType)
    ? deriveIssueUrl(tracker.systemType, tracker.baseUrl, remoteIssueId)
    : undefined;
}

/**
 * Builds a `RemoteIssueRefDto` from an inline task-row reference, or `null`
 * when the task is unlinked. `url` is included only when the reference's
 * tracker is currently active (non-soft-deleted).
 */
export function taskRowToRemoteIssueRefDto(
  row: TaskRefRow,
  tracker?: IssueTrackerRef | null,
): RemoteIssueRefDto | null {
  if (
    !row.remoteIssueId ||
    !row.trackerId ||
    !row.remoteIssueCachedTitle ||
    !row.remoteIssueCreatedAt ||
    !row.remoteIssueUpdatedAt
  ) {
    return null;
  }

  const url = activeIssueUrl(tracker, row.remoteIssueId);

  return {
    id: row.id,
    taskId: row.id,
    userId: row.userId,
    trackerId: row.trackerId,
    remoteIssueId: row.remoteIssueId,
    cachedTitle: row.remoteIssueCachedTitle,
    cachedRemoteProjectTitle: row.remoteIssueCachedProjectTitle?.trim() || undefined,
    url,
    createdAt: row.remoteIssueCreatedAt.toISOString(),
    updatedAt: row.remoteIssueUpdatedAt.toISOString(),
  };
}

/**
 * Returns the cached remote issue reference for a single Task, scoped to
 * `userId`, or `null` when none exists.
 */
export async function getRemoteIssueRefForTask(
  userId: string,
  taskId: string,
): Promise<RemoteIssueRefDto | null> {
  const refs = await getRemoteIssueRefsForTasks(userId, [taskId]);
  return refs.get(taskId) ?? null;
}

/**
 * Returns cached remote issue references for many Tasks at once, scoped to
 * `userId`, keyed by `taskId`.
 */
export async function getRemoteIssueRefsForTasks(
  userId: string,
  taskIds: Array<string>,
): Promise<Map<string, RemoteIssueRefDto>> {
  const db = getDb();
  const result = new Map<string, RemoteIssueRefDto>();
  if (taskIds.length === 0) {
    return result;
  }

  const rows = await db
    .select({
      id: tasks.id,
      userId: tasks.userId,
      trackerId: tasks.trackerId,
      remoteIssueId: tasks.remoteIssueId,
      remoteIssueCachedTitle: tasks.remoteIssueCachedTitle,
      remoteIssueCachedProjectTitle: tasks.remoteIssueCachedProjectTitle,
      remoteIssueCreatedAt: tasks.remoteIssueCreatedAt,
      remoteIssueUpdatedAt: tasks.remoteIssueUpdatedAt,
      trackerBaseUrl: trackers.baseUrl,
      trackerSystemType: trackers.systemType,
      trackerDeletedAt: trackers.deletedAt,
    })
    .from(tasks)
    .leftJoin(trackers, eq(tasks.trackerId, trackers.id))
    .where(and(eq(tasks.userId, userId), inArray(tasks.id, taskIds)));

  for (const row of rows) {
    const dto = taskRowToRemoteIssueRefDto(row, {
      baseUrl: row.trackerBaseUrl,
      systemType: row.trackerSystemType,
      deletedAt: row.trackerDeletedAt,
    });
    if (dto) {
      result.set(row.id, dto);
    }
  }

  return result;
}

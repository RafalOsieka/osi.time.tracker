import { and, eq } from 'drizzle-orm';
import { getDb } from '../db/index';
import { tasks, projects, trackers } from '../db/schema';
import type { TimeEntryDto } from '../../shared/types/time-entry';
import { taskRowToRemoteIssueRefDto } from './remote-issue-refs';
import type { IssueTrackerRef, TaskRefRow } from './remote-issue-refs';

/**
 * The columns a Time entry DTO needs beyond the entry itself. Select them next to the entry,
 * left-joining `tasks` (scoped to the user), `projects` on the Task and `trackers` on the
 * Task's Remote issue, then map each row with `timeEntryRowToDto`.
 */
export const timeEntryTaskColumns = {
  task: {
    id: tasks.id,
    userId: tasks.userId,
    name: tasks.name,
    projectId: tasks.projectId,
    trackerId: tasks.trackerId,
    remoteIssueId: tasks.remoteIssueId,
    remoteIssueCachedTitle: tasks.remoteIssueCachedTitle,
    remoteIssueCachedProjectTitle: tasks.remoteIssueCachedProjectTitle,
    remoteIssueCreatedAt: tasks.remoteIssueCreatedAt,
    remoteIssueUpdatedAt: tasks.remoteIssueUpdatedAt,
  },
  projectName: projects.name,
  tracker: {
    baseUrl: trackers.baseUrl,
    systemType: trackers.systemType,
    deletedAt: trackers.deletedAt,
  },
};

/** A Time entry with its Task (none when untitled), the Task's Project name and its Tracker. */
export interface TimeEntryRow {
  id: string;
  startedAt: Date;
  stoppedAt: Date | null;
  task: (TaskRefRow & { name: string; projectId: string | null }) | null;
  projectName: string | null;
  tracker: IssueTrackerRef | null;
}

export function timeEntryRowToDto({
  id,
  startedAt,
  stoppedAt,
  task,
  projectName,
  tracker,
}: TimeEntryRow): TimeEntryDto {
  return {
    id,
    taskId: task?.id ?? null,
    taskName: task?.name ?? null,
    projectId: task?.projectId ?? null,
    projectName,
    startedAt: startedAt.toISOString(),
    stoppedAt: stoppedAt?.toISOString() ?? null,
    remoteIssueRef: (task && taskRowToRemoteIssueRefDto(task, tracker)) ?? undefined,
  };
}

/** Reads what a just-written `time_entries` row's DTO needs and maps it. */
export async function toTimeEntryDto(entry: {
  id: string;
  userId: string;
  taskId: string | null;
  startedAt: Date;
  stoppedAt: Date | null;
}): Promise<TimeEntryDto> {
  const [joined] = entry.taskId
    ? await getDb()
        .select(timeEntryTaskColumns)
        .from(tasks)
        .leftJoin(projects, eq(projects.id, tasks.projectId))
        .leftJoin(trackers, eq(trackers.id, tasks.trackerId))
        .where(and(eq(tasks.id, entry.taskId), eq(tasks.userId, entry.userId)))
        .limit(1)
    : [];

  return timeEntryRowToDto({
    ...entry,
    task: joined?.task ?? null,
    projectName: joined?.projectName ?? null,
    tracker: joined?.tracker ?? null,
  });
}

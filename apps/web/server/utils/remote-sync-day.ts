import { and, eq, gte, inArray, lt } from 'drizzle-orm';
import type { Db } from '../db/index';
import {
  projects,
  remoteExportEntries,
  remoteExports,
  tasks,
  timeEntries,
  trackers,
} from '../db/schema';
import type {
  RemoteSyncDayDto,
  RemoteSyncDayQuery,
  RemoteSyncDayRowDto,
  RemoteSyncExportProvenanceDto,
} from '../../shared/types/remote-sync-day';
import { computeDayBoundary } from './day-boundary';
import { taskRowToRemoteIssueRefDto } from './remote-issue-refs';
import type { TimezonedUser } from '../types/timezoned-user';

/**
 * Reads one local day of the user's Remote Sync review: a row per Task with time that day
 * (entries attributed by start, in the user's timezone), the untitled total, and per row the
 * Project's Tracker, the Task's Remote issue, its completed entries and the day's Export records.
 * A running entry counts toward totals up to `now` but is not listed, since it cannot be exported.
 * Rows are ordered longest first, then by Task name and id.
 */
export async function readRemoteSyncDay(
  db: Db,
  user: TimezonedUser,
  { date }: RemoteSyncDayQuery,
  now: Date,
): Promise<RemoteSyncDayDto> {
  const { from, to } = computeDayBoundary(date, user.timezone);

  const entryRows = await db
    .select({
      entryId: timeEntries.id,
      startedAt: timeEntries.startedAt,
      stoppedAt: timeEntries.stoppedAt,
      task: {
        id: tasks.id,
        userId: tasks.userId,
        name: tasks.name,
        trackerId: tasks.trackerId,
        remoteIssueId: tasks.remoteIssueId,
        remoteIssueCachedTitle: tasks.remoteIssueCachedTitle,
        remoteIssueCachedProjectTitle: tasks.remoteIssueCachedProjectTitle,
        remoteIssueCreatedAt: tasks.remoteIssueCreatedAt,
        remoteIssueUpdatedAt: tasks.remoteIssueUpdatedAt,
      },
      project: {
        name: projects.name,
        remoteProjectId: projects.remoteProjectId,
        remoteProjectTitle: projects.remoteProjectTitle,
      },
      tracker: {
        id: trackers.id,
        name: trackers.name,
        systemType: trackers.systemType,
        baseUrl: trackers.baseUrl,
        directBrowserAccess: trackers.directBrowserAccess,
        roundingRule: trackers.roundingRule,
        deletedAt: trackers.deletedAt,
      },
    })
    .from(timeEntries)
    .leftJoin(tasks, eq(tasks.id, timeEntries.taskId))
    .leftJoin(projects, eq(projects.id, tasks.projectId))
    .leftJoin(trackers, and(eq(trackers.id, projects.trackerId), eq(trackers.userId, user.id)))
    .where(
      and(
        eq(timeEntries.userId, user.id),
        gte(timeEntries.startedAt, from),
        lt(timeEntries.startedAt, to),
      ),
    );

  const taskIds = [...new Set(entryRows.flatMap((row) => (row.task ? [row.task.id] : [])))];
  const { exportsByTaskId, exportedEntryIds } = await readExportRecords(
    db,
    user.id,
    date,
    taskIds,
    entryRows.flatMap((row) => (row.task && row.stoppedAt ? [row.entryId] : [])),
  );

  const rowsByTaskId = new Map<string, RemoteSyncDayRowDto>();
  let untitledTotalSeconds = 0;

  for (const row of entryRows) {
    const seconds = elapsedSeconds(row.startedAt, row.stoppedAt ?? now);
    const { task, project, tracker } = row;
    if (!task) {
      untitledTotalSeconds += seconds;
      continue;
    }
    let dayRow = rowsByTaskId.get(task.id);
    if (!dayRow) {
      const issueRef = taskRowToRemoteIssueRefDto(task);
      dayRow = {
        taskId: task.id,
        taskName: task.name,
        projectName: project?.name ?? null,
        trackerName: tracker?.name ?? null,
        remoteProjectId: project?.remoteProjectId ?? null,
        remoteProjectTitle: project?.remoteProjectTitle ?? null,
        totalSeconds: 0,
        config:
          tracker && tracker.deletedAt === null
            ? {
                id: tracker.id,
                systemType: tracker.systemType,
                baseUrl: tracker.baseUrl,
                directBrowserAccess: tracker.directBrowserAccess,
                roundingRule: tracker.roundingRule,
              }
            : null,
        issueRef: issueRef && {
          trackerId: issueRef.trackerId,
          remoteIssueId: issueRef.remoteIssueId,
          cachedTitle: issueRef.cachedTitle,
        },
        entries: [],
        exports: exportsByTaskId.get(task.id) ?? [],
      };
      rowsByTaskId.set(task.id, dayRow);
    }
    dayRow.totalSeconds += seconds;
    if (row.stoppedAt) {
      dayRow.entries.push({
        id: row.entryId,
        startedAt: row.startedAt.toISOString(),
        stoppedAt: row.stoppedAt.toISOString(),
        durationSeconds: seconds,
        previouslyExported: exportedEntryIds.has(row.entryId),
      });
    }
  }

  const rows = [...rowsByTaskId.values()];
  for (const row of rows) {
    row.entries.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  }
  // Ties by Task name under one fixed collation, then id, so the order never depends on query
  // order or the server's locale.
  rows.sort(
    (a, b) =>
      b.totalSeconds - a.totalSeconds ||
      a.taskName.localeCompare(b.taskName, 'en') ||
      a.taskId.localeCompare(b.taskId, 'en'),
  );

  return { date, rows, untitledTotalSeconds };
}

/**
 * The day's Export records per Task, newest first, and which of the given entries any Export
 * record includes, on any day.
 */
async function readExportRecords(
  db: Db,
  userId: string,
  date: string,
  taskIds: Array<string>,
  completedEntryIds: Array<string>,
): Promise<{
  exportsByTaskId: Map<string, Array<RemoteSyncExportProvenanceDto>>;
  exportedEntryIds: Set<string>;
}> {
  const exportsByTaskId = new Map<string, Array<RemoteSyncExportProvenanceDto>>();
  const exportedEntryIds = new Set<string>();

  if (taskIds.length > 0) {
    const recordRows = await db
      .select({
        exportId: remoteExports.id,
        taskId: remoteExports.taskId,
        trackerId: remoteExports.trackerId,
        remoteLogId: remoteExports.remoteLogId,
        remoteIssueId: remoteExports.remoteIssueId,
        exportDurationSeconds: remoteExports.exportDurationSeconds,
        requiredFieldValues: remoteExports.requiredFieldValues,
        createdAt: remoteExports.createdAt,
        entryId: remoteExportEntries.entryId,
      })
      .from(remoteExports)
      .leftJoin(remoteExportEntries, eq(remoteExportEntries.exportId, remoteExports.id))
      .where(
        and(
          eq(remoteExports.userId, userId),
          eq(remoteExports.localDate, date),
          inArray(remoteExports.taskId, taskIds),
        ),
      );

    const recordsById = new Map<string, RemoteSyncExportProvenanceDto>();
    for (const row of recordRows) {
      if (!row.taskId) {
        continue;
      }
      let record = recordsById.get(row.exportId);
      if (!record) {
        record = {
          exportId: row.exportId,
          trackerId: row.trackerId,
          remoteLogId: row.remoteLogId,
          remoteIssueId: row.remoteIssueId,
          exportDurationSeconds: row.exportDurationSeconds,
          requiredFieldValues: row.requiredFieldValues,
          entryIds: [],
          createdAt: row.createdAt.toISOString(),
        };
        recordsById.set(row.exportId, record);
        const list = exportsByTaskId.get(row.taskId) ?? [];
        list.push(record);
        exportsByTaskId.set(row.taskId, list);
      }
      if (row.entryId) {
        record.entryIds.push(row.entryId);
        exportedEntryIds.add(row.entryId);
      }
    }
    for (const list of exportsByTaskId.values()) {
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
  }

  if (completedEntryIds.length > 0) {
    const links = await db
      .select({ entryId: remoteExportEntries.entryId })
      .from(remoteExportEntries)
      .where(
        and(
          eq(remoteExportEntries.userId, userId),
          inArray(remoteExportEntries.entryId, completedEntryIds),
        ),
      );
    for (const link of links) {
      exportedEntryIds.add(link.entryId);
    }
  }

  return { exportsByTaskId, exportedEntryIds };
}

function elapsedSeconds(startedAt: Date, endedAt: Date): number {
  return Math.max(0, Math.floor((endedAt.getTime() - startedAt.getTime()) / 1000));
}

import { and, eq, gte, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { consola } from 'consola';
import { defineEventHandler, getRouterParam } from 'nuxt/server';
import { importRemoteLogsSchema } from '../../../../shared/types/remote-log-import';
import type {
  ImportRemoteLogDto,
  ImportRemoteLogsResultDto,
  ImportRemoteLogsProjectResultDto,
} from '../../../../shared/types/remote-log-import';
import { getDb } from '../../../db/index';
import { projects, trackers, timeEntries } from '../../../db/schema';
import { computeDayBoundary } from '../../../utils/day-boundary';
import { recordImportedLog, recordedRemoteLogIds } from '../../../utils/export-records';
import { placeImportedEntries } from '../../../utils/import-placement';
import type { PlaceableLog } from '../../../utils/import-placement';
import { taskNameFromComment } from '../../../utils/task-name-from-comment';
import { assignTask } from '../../../utils/task-assignment';
import { readZodBody } from '../../../utils/zod-input';
import { reject } from '../../../utils/reject';

const log = consola.withTag('import');

/** Logs the outcome of an import request: counts only, never a title or comment. */
function logImportSummary(result: ImportRemoteLogsResultDto): void {
  log.info(
    `dryRun=${result.dryRun} projects=${result.projects.length} imported=${result.totalImported} wouldImport=${result.totalWouldImport} skippedExisting=${result.totalSkippedExisting}`,
  );
}

interface PendingLog extends PlaceableLog {
  projectId: string;
  dto: ImportRemoteLogDto;
}

/**
 * Imports historical remote logs into local history: each
 * log becomes a linked Task, a stopped time entry placed after the day's last entry, and
 * export provenance identical in shape to an app-exported entry.
 * Logs already covered by export provenance for this tracker are skipped.
 * Never writes to the tracker itself.
 */
export default defineEventHandler(async (event): Promise<ImportRemoteLogsResultDto> => {
  const db = getDb();
  const { user } = await requireAuth(event);
  const trackerId = getRouterParam(event, 'id');
  const parsed = await readZodBody(event, importRemoteLogsSchema);

  const [tracker] = await db
    .select({ id: trackers.id })
    .from(trackers)
    .where(
      and(eq(trackers.id, trackerId!), eq(trackers.userId, user.id), isNull(trackers.deletedAt)),
    )
    .limit(1);
  if (!tracker) {
    reject(404, 'error.notFound');
  }

  const projectIds = [...new Set(parsed.groups.map((group) => group.projectId))];
  const projectRows = await db
    .select({ id: projects.id, trackerId: projects.trackerId })
    .from(projects)
    .where(
      and(
        eq(projects.userId, user.id),
        inArray(projects.id, projectIds),
        isNull(projects.deletedAt),
      ),
    );
  const projectById = new Map(projectRows.map((row) => [row.id, row]));

  // A named Project must be the user's live one (404), and bound to this Tracker (422).
  for (const projectId of projectIds) {
    const project = projectById.get(projectId);
    if (!project) {
      reject(404, 'error.notFound');
    }
    if (project.trackerId !== trackerId) {
      reject(422, 'error.remoteLogImportProjectNotBound');
    }
  }

  const allRemoteLogIds = parsed.groups.flatMap((group) => group.logs.map((l) => l.remoteLogId));
  const existingIds = await recordedRemoteLogIds(db, user.id, trackerId!, allRemoteLogIds);

  const projectResults = new Map<string, ImportRemoteLogsProjectResultDto>();
  for (const group of parsed.groups) {
    const skippedExisting = group.logs.filter((l) => existingIds.has(l.remoteLogId)).length;
    const wouldImport = group.logs.length - skippedExisting;
    projectResults.set(group.projectId, {
      projectId: group.projectId,
      imported: 0,
      wouldImport,
      skippedExisting,
    });
  }

  if (parsed.dryRun) {
    const projectsResult = [...projectResults.values()];
    const result: ImportRemoteLogsResultDto = {
      dryRun: true,
      projects: projectsResult,
      totalImported: 0,
      totalWouldImport: projectsResult.reduce((sum, p) => sum + p.wouldImport, 0),
      totalSkippedExisting: projectsResult.reduce((sum, p) => sum + p.skippedExisting, 0),
    };
    logImportSummary(result);
    return result;
  }

  const timezone = user.timezone;

  const byDay = new Map<string, Array<PendingLog>>();
  for (const group of parsed.groups) {
    for (const log of group.logs) {
      if (existingIds.has(log.remoteLogId)) {
        continue;
      }
      const bucket = byDay.get(log.spentOn) ?? [];
      bucket.push({
        projectId: group.projectId,
        dto: log,
        remoteLogId: log.remoteLogId,
        durationSeconds: log.durationSeconds,
      });
      byDay.set(log.spentOn, bucket);
    }
  }

  await db.transaction(async (tx) => {
    for (const [spentOn, pendingLogs] of byDay) {
      const { from: dayStart, to: dayEnd } = computeDayBoundary(spentOn, timezone);

      const [maxStopRow] = await tx
        .select({ maxStoppedAt: sql<Date | null>`max(${timeEntries.stoppedAt})` })
        .from(timeEntries)
        .where(
          and(
            eq(timeEntries.userId, user.id),
            isNotNull(timeEntries.stoppedAt),
            gte(timeEntries.startedAt, dayStart),
            lt(timeEntries.startedAt, dayEnd),
          ),
        );
      // The `sql<Date | null>` annotation is compile-time only: postgres.js
      // does not deserialize a raw aggregate expression's result into a Date
      // the way it does a typed column, so this comes back as an ISO string
      // whenever a row matches. Normalize explicitly rather than trusting it.
      const existingMaxStop = maxStopRow?.maxStoppedAt ? new Date(maxStopRow.maxStoppedAt) : null;

      const placed = placeImportedEntries(dayStart, dayEnd, existingMaxStop, pendingLogs);

      for (const { log: pendingLog, startedAt, stoppedAt } of placed) {
        const { dto: log, projectId } = pendingLog;
        const projectResult = projectResults.get(projectId)!;

        const recorded = await recordImportedLog(
          tx,
          user.id,
          {
            trackerId: trackerId!,
            localDate: spentOn,
            remoteIssueId: log.remoteIssueId,
            remoteLogId: log.remoteLogId,
            durationSeconds: log.durationSeconds,
            activityId: log.activityId,
          },
          async (savepoint) => {
            // The Project is bound to this Tracker (checked above), so the link lands in it.
            const taskId = await assignTask(savepoint, user.id, 'new-entry', {
              title: taskNameFromComment(log.comment),
              projectId,
              remoteIssueId: log.remoteIssueId,
              cachedTitle: log.remoteIssueTitle,
              cachedRemoteProjectTitle: log.remoteProjectTitle,
            });
            if (!taskId) {
              reject(500, 'error.unknown');
            }

            const [entry] = await savepoint
              .insert(timeEntries)
              .values({ userId: user.id, taskId, startedAt, stoppedAt })
              .returning({ id: timeEntries.id });
            if (!entry) {
              reject(500, 'error.unknown');
            }
            return { taskId, entryId: entry.id };
          },
        );
        // A concurrent Import or match recorded the Remote log first. `wouldImport` is
        // recomputed from `imported` below, so no adjustment is needed here.
        if (recorded) {
          projectResult.imported += 1;
        } else {
          projectResult.skippedExisting += 1;
        }
      }
    }
  });

  const projectsResult = [...projectResults.values()].map((p) => ({
    ...p,
    wouldImport: p.imported,
  }));
  const result: ImportRemoteLogsResultDto = {
    dryRun: false,
    projects: projectsResult,
    totalImported: projectsResult.reduce((sum, p) => sum + p.imported, 0),
    totalWouldImport: projectsResult.reduce((sum, p) => sum + p.wouldImport, 0),
    totalSkippedExisting: projectsResult.reduce((sum, p) => sum + p.skippedExisting, 0),
  };
  logImportSummary(result);
  return result;
});

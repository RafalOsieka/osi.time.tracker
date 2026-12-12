import { and, eq, gte, inArray, isNotNull, lt } from 'drizzle-orm';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import type { PostgresJsQueryResultHKT } from 'drizzle-orm/postgres-js';
import { createError } from 'nuxt/server';
import type {
  FinalizeRemoteExportDto,
  FinalizeRemoteExportResultDto,
  LinkRemoteEntryDto,
} from '../../shared/types/remote-export';
import type { Db } from '../db/index';
import type * as schema from '../db/schema';
import {
  projects,
  remoteExportEntries,
  remoteExports,
  tasks,
  timeEntries,
  trackers,
} from '../db/schema';
import type { ApiMessage } from '../types/api-message';
import { computeDayBoundary } from './day-boundary';
import { isUniqueViolation } from './is-unique-violation';

/**
 * Export records: the only writer of `remote_exports` rows for Export, matching a Remote log and
 * Import. Repeat safety rests on identity (ADR-0005): a request key per Export attempt and the
 * Tracker plus Remote log id per Remote log, both unique per user. Every write names a linked
 * Task whose Remote issue is in its Project's Tracker.
 */

/** The pool or a transaction on it. */
type Executor = PgDatabase<PostgresJsQueryResultHKT, typeof schema>;
type Savepoint = Parameters<Parameters<Executor['transaction']>[0]>[0];
type ExportRecordRow = typeof remoteExports.$inferSelect;

/** The user a write is for; their timezone decides which Time entries a day covers. */
export interface ExportRecordOwner {
  id: string;
  timezone: string;
}

/** One Remote log of a Tracker, as Import received it. */
export interface ImportedRemoteLog {
  trackerId: string;
  localDate: string;
  remoteIssueId: string;
  remoteLogId: string;
  durationSeconds: number;
  activityId?: string | null;
}

/** What Import created for a Remote log before its Export record is written. */
export interface PlacedImportEntry {
  taskId: string;
  entryId: string;
}

interface RecordValues {
  taskId: string;
  trackerId: string;
  localDate: string;
  remoteIssueId: string;
  remoteLogId: string;
  exportDurationSeconds: number;
  requiredFieldValues: Record<string, string>;
  exportRequestKey?: string;
}

function reject(status: number, messageKey: string): never {
  throw createError({ status, data: { messageKey } satisfies ApiMessage });
}

/**
 * The user's Task with its Remote issue: 404 when it is not the user's own, `unlinkedKey` when it
 * has no Remote issue, and a Tracker mismatch when its Remote issue is not in its Project's
 * Tracker.
 */
async function requireLinkedTask(
  db: Executor,
  userId: string,
  taskId: string,
  unlinkedKey: string,
): Promise<{ trackerId: string; remoteIssueId: string }> {
  const [task] = await db
    .select({
      trackerId: tasks.trackerId,
      remoteIssueId: tasks.remoteIssueId,
      projectTrackerId: projects.trackerId,
    })
    .from(tasks)
    .leftJoin(projects, and(eq(projects.id, tasks.projectId), eq(projects.userId, tasks.userId)))
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
    .limit(1);
  if (!task) reject(404, 'error.notFound');
  if (!task.trackerId || !task.remoteIssueId) reject(422, unlinkedKey);
  if (task.trackerId !== task.projectTrackerId) reject(422, 'error.remoteExportTrackerMismatch');
  return { trackerId: task.trackerId, remoteIssueId: task.remoteIssueId };
}

async function findByRequestKey(
  db: Executor,
  userId: string,
  exportRequestKey: string,
): Promise<ExportRecordRow | undefined> {
  const [row] = await db
    .select()
    .from(remoteExports)
    .where(
      and(eq(remoteExports.userId, userId), eq(remoteExports.exportRequestKey, exportRequestKey)),
    )
    .limit(1);
  return row;
}

async function findByRemoteLog(
  db: Executor,
  userId: string,
  trackerId: string,
  remoteLogId: string,
): Promise<ExportRecordRow | undefined> {
  const [row] = await db
    .select()
    .from(remoteExports)
    .where(
      and(
        eq(remoteExports.userId, userId),
        eq(remoteExports.trackerId, trackerId),
        eq(remoteExports.remoteLogId, remoteLogId),
      ),
    )
    .limit(1);
  return row;
}

/** Writes the record and the Time entries it covers; call it inside a transaction. */
async function insertRecord(
  tx: Executor,
  userId: string,
  values: RecordValues,
  entryIds: string[],
): Promise<ExportRecordRow> {
  const [row] = await tx
    .insert(remoteExports)
    .values({ ...values, userId })
    .returning();
  if (!row) reject(500, 'error.unknown');
  await tx
    .insert(remoteExportEntries)
    .values(entryIds.map((entryId) => ({ exportId: row.id, entryId, userId })));
  return row;
}

async function toResult(
  db: Executor,
  record: ExportRecordRow,
  replayed: boolean,
  entryIds?: string[],
): Promise<FinalizeRemoteExportResultDto> {
  const covered =
    entryIds ??
    (
      await db
        .select({ entryId: remoteExportEntries.entryId })
        .from(remoteExportEntries)
        .where(eq(remoteExportEntries.exportId, record.id))
    ).map((link) => link.entryId);

  return {
    exportId: record.id,
    taskId: record.taskId,
    trackerId: record.trackerId,
    localDate: String(record.localDate),
    remoteIssueId: record.remoteIssueId,
    remoteLogId: record.remoteLogId,
    exportDurationSeconds: record.exportDurationSeconds,
    requiredFieldValues: record.requiredFieldValues ?? {},
    entryIds: covered,
    exportRequestKey: record.exportRequestKey ?? null,
    createdAt: record.createdAt.toISOString(),
    replayed,
  };
}

/**
 * Records an Export the browser made: the Remote log it created covers the given completed Time
 * entries of the Task's day. A request key or a Remote log that already has a record returns that
 * record as `replayed`, also when a concurrent finalization stored it first. The Task's day may
 * already be Sent: the Remote log exists either way, so it is recorded.
 */
export async function finalizeExport(
  db: Db,
  user: ExportRecordOwner,
  input: FinalizeRemoteExportDto,
): Promise<FinalizeRemoteExportResultDto> {
  const entryIds = [...new Set(input.entryIds)];
  if (entryIds.length !== input.entryIds.length) {
    reject(422, 'error.remoteExportEntryIdsInvalid');
  }

  const byKey = await findByRequestKey(db, user.id, input.exportRequestKey);
  if (byKey) return toResult(db, byKey, true);

  const task = await requireLinkedTask(
    db,
    user.id,
    input.taskId,
    'error.remoteExportIssueMismatch',
  );
  if (task.remoteIssueId !== input.remoteIssueId) {
    reject(422, 'error.remoteExportIssueMismatch');
  }

  const known = await findByRemoteLog(db, user.id, task.trackerId, input.remoteLogId);
  if (known) return toResult(db, known, true);

  const { from, to } = computeDayBoundary(input.localDate, user.timezone);
  const entryRows = await db
    .select({ taskId: timeEntries.taskId, startedAt: timeEntries.startedAt })
    .from(timeEntries)
    .where(
      and(
        eq(timeEntries.userId, user.id),
        inArray(timeEntries.id, entryIds),
        isNotNull(timeEntries.stoppedAt),
      ),
    );
  const coversTaskDay = entryRows.every(
    (entry) =>
      entry.taskId === input.taskId &&
      entry.startedAt.getTime() >= from.getTime() &&
      entry.startedAt.getTime() < to.getTime(),
  );
  if (entryRows.length !== entryIds.length || !coversTaskDay) {
    reject(422, 'error.remoteExportEntriesInvalid');
  }

  try {
    const inserted = await db.transaction((tx) =>
      insertRecord(
        tx,
        user.id,
        {
          taskId: input.taskId,
          trackerId: task.trackerId,
          localDate: input.localDate,
          remoteIssueId: input.remoteIssueId,
          remoteLogId: input.remoteLogId,
          exportDurationSeconds: input.exportDurationSeconds,
          requiredFieldValues: input.requiredFieldValues,
          exportRequestKey: input.exportRequestKey,
        },
        entryIds,
      ),
    );
    return toResult(db, inserted, false, entryIds);
  } catch (err) {
    if (!(err instanceof Error && isUniqueViolation(err))) throw err;
    const stored =
      (await findByRequestKey(db, user.id, input.exportRequestKey)) ??
      (await findByRemoteLog(db, user.id, task.trackerId, input.remoteLogId));
    if (!stored) throw err;
    return toResult(db, stored, true);
  }
}

/**
 * Matches an Unmatched remote log to the Task's day: the record covers every completed Time entry
 * of that day and keeps the Remote log's own duration. Refused when the Remote log already has a
 * record or the Task's day is already Sent.
 */
export async function matchRemoteLog(
  db: Db,
  user: ExportRecordOwner,
  input: LinkRemoteEntryDto,
): Promise<FinalizeRemoteExportResultDto> {
  if (input.spentOn !== input.localDate) reject(422, 'error.remoteExportLinkMismatch');

  const task = await requireLinkedTask(db, user.id, input.taskId, 'error.remoteExportLinkMismatch');
  if (task.trackerId !== input.trackerId) {
    const [tracker] = await db
      .select({ id: trackers.id })
      .from(trackers)
      .where(and(eq(trackers.id, input.trackerId), eq(trackers.userId, user.id)))
      .limit(1);
    reject(tracker ? 422 : 404, tracker ? 'error.remoteExportLinkMismatch' : 'error.notFound');
  }
  if (task.remoteIssueId !== input.remoteIssueId) reject(422, 'error.remoteExportLinkMismatch');

  if (await findByRemoteLog(db, user.id, input.trackerId, input.remoteLogId)) {
    reject(422, 'error.remoteExportAlreadyLinked');
  }

  const [sent] = await db
    .select({ id: remoteExports.id })
    .from(remoteExports)
    .where(
      and(
        eq(remoteExports.userId, user.id),
        eq(remoteExports.taskId, input.taskId),
        eq(remoteExports.localDate, input.localDate),
      ),
    )
    .limit(1);
  if (sent) reject(422, 'error.remoteExportAlreadyFinalized');

  const { from, to } = computeDayBoundary(input.localDate, user.timezone);
  const entryRows = await db
    .select({ id: timeEntries.id })
    .from(timeEntries)
    .where(
      and(
        eq(timeEntries.userId, user.id),
        eq(timeEntries.taskId, input.taskId),
        isNotNull(timeEntries.stoppedAt),
        gte(timeEntries.startedAt, from),
        lt(timeEntries.startedAt, to),
      ),
    );
  if (entryRows.length === 0) reject(422, 'error.remoteExportEntriesInvalid');
  const entryIds = entryRows.map((row) => row.id);

  try {
    const inserted = await db.transaction((tx) =>
      insertRecord(
        tx,
        user.id,
        {
          taskId: input.taskId,
          trackerId: input.trackerId,
          localDate: input.localDate,
          remoteIssueId: input.remoteIssueId,
          remoteLogId: input.remoteLogId,
          exportDurationSeconds: input.exportDurationSeconds,
          requiredFieldValues: input.requiredFieldValues,
        },
        entryIds,
      ),
    );
    return toResult(db, inserted, false, entryIds);
  } catch (err) {
    if (err instanceof Error && isUniqueViolation(err)) {
      reject(422, 'error.remoteExportAlreadyLinked');
    }
    throw err;
  }
}

/** The ids among `remoteLogIds` of the Tracker's Remote logs that already have a record. */
export async function recordedRemoteLogIds(
  db: Executor,
  userId: string,
  trackerId: string,
  remoteLogIds: string[],
): Promise<Set<string>> {
  if (remoteLogIds.length === 0) return new Set();
  const rows = await db
    .select({ remoteLogId: remoteExports.remoteLogId })
    .from(remoteExports)
    .where(
      and(
        eq(remoteExports.userId, userId),
        eq(remoteExports.trackerId, trackerId),
        inArray(remoteExports.remoteLogId, remoteLogIds),
      ),
    );
  return new Set(rows.map((row) => row.remoteLogId));
}

/**
 * Records an imported Remote log in one savepoint of `tx`, together with the Task and Time entry
 * `placeEntry` creates for it. Returns false, with the savepoint rolled back, when the Remote log
 * already has a record (a concurrent Import or match stored it first).
 */
export async function recordImportedLog(
  tx: Executor,
  userId: string,
  log: ImportedRemoteLog,
  placeEntry: (savepoint: Savepoint) => Promise<PlacedImportEntry>,
): Promise<boolean> {
  try {
    await tx.transaction(async (savepoint) => {
      const { taskId, entryId } = await placeEntry(savepoint);
      const task = await requireLinkedTask(
        savepoint,
        userId,
        taskId,
        'error.remoteExportIssueMismatch',
      );
      if (task.trackerId !== log.trackerId) reject(422, 'error.remoteExportTrackerMismatch');
      await insertRecord(
        savepoint,
        userId,
        {
          taskId,
          trackerId: log.trackerId,
          localDate: log.localDate,
          remoteIssueId: log.remoteIssueId,
          remoteLogId: log.remoteLogId,
          exportDurationSeconds: log.durationSeconds,
          requiredFieldValues: log.activityId ? { activity: log.activityId } : {},
        },
        [entryId],
      );
    });
    return true;
  } catch (err) {
    if (err instanceof Error && isUniqueViolation(err)) return false;
    throw err;
  }
}

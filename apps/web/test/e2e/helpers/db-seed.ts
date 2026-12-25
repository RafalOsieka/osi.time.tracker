import { randomUUID } from 'node:crypto';
import type { DatabaseClientPair } from '../../../server/db/client';
import {
  projects,
  remoteExportEntries,
  remoteExports,
  tasks,
  timeEntries,
  trackers,
  users,
} from '../../../server/db/schema';

/*
 * Row seeding for e2e-db specs: each helper inserts one row straight through Drizzle and returns
 * it. Users get no usable password, so HTTP and UI specs seed through `seed.ts` instead.
 */

type Db = DatabaseClientPair['db'];

/** The instant seeded Remote issue links are made at, so rows are the same on every run. */
const LINKED_AT = new Date('2026-01-01T00:00:00.000Z');

function inserted<Row>(row: Row | undefined, what: string): Row {
  if (!row) {
    throw new Error(`${what} not inserted`);
  }
  return row;
}

export async function insertUser(db: Db, { timezone = 'UTC' }: { timezone?: string } = {}) {
  const [user] = await db
    .insert(users)
    .values({
      email: `db-seed-${randomUUID()}@example.com`,
      passwordHash: 'hash',
      displayName: 'Seeded user',
      timezone,
    })
    .returning();
  return inserted(user, 'user');
}

/** An active OpenProject Tracker with direct browser access and no rounding. */
export async function insertTracker(
  db: Db,
  userId: string,
  values: Partial<typeof trackers.$inferInsert> = {},
) {
  const [tracker] = await db
    .insert(trackers)
    .values({
      userId,
      name: `Tracker ${randomUUID()}`,
      systemType: 'openproject',
      baseUrl: 'https://op.example.com',
      directBrowserAccess: true,
      roundingRule: 'none',
      ...values,
    })
    .returning();
  return inserted(tracker, 'tracker');
}

/** A local Project unless `values` names a Tracker. */
export async function insertProject(
  db: Db,
  userId: string,
  values: Partial<typeof projects.$inferInsert> = {},
) {
  const [project] = await db
    .insert(projects)
    .values({ userId, name: `Project ${randomUUID()}`, ...values })
    .returning();
  return inserted(project, 'project');
}

/** A Task, linked to a Remote issue of `trackerId` when `remoteIssueId` is given. */
export async function insertTask(
  db: Db,
  userId: string,
  {
    remoteIssueId,
    cachedTitle,
    ...values
  }: {
    name: string;
    projectId?: string | null;
    trackerId?: string;
    remoteIssueId?: string;
    /** Defaults to `Issue <id>`. */
    cachedTitle?: string;
  },
) {
  const linked = remoteIssueId !== undefined;
  const [task] = await db
    .insert(tasks)
    .values({
      userId,
      ...values,
      remoteIssueId,
      remoteIssueCachedTitle: linked ? (cachedTitle ?? `Issue ${remoteIssueId}`) : null,
      remoteIssueCreatedAt: linked ? LINKED_AT : null,
      remoteIssueUpdatedAt: linked ? LINKED_AT : null,
    })
    .returning();
  return inserted(task, 'task');
}

/**
 * A Time entry, by default untitled, on 2026-03-15 at 10:00 UTC and stopped 30 minutes after it
 * started (`stoppedAt: null`: running).
 */
export async function insertEntry(
  db: Pick<Db, 'insert'>,
  userId: string,
  {
    taskId = null,
    startedAt = '2026-03-15T10:00:00.000Z',
    stoppedAt,
  }: { taskId?: string | null; startedAt?: string | Date; stoppedAt?: string | Date | null } = {},
) {
  const start = new Date(startedAt);
  const stop =
    stoppedAt === undefined
      ? new Date(start.getTime() + 30 * 60_000)
      : stoppedAt === null
        ? null
        : new Date(stoppedAt);
  const [entry] = await db
    .insert(timeEntries)
    .values({ userId, taskId, startedAt: start, stoppedAt: stop })
    .returning();
  return inserted(entry, 'entry');
}

/**
 * An Export record of a linked Task's day, covering `entryIds` (none for a matched Remote log),
 * with a fresh Remote log id.
 */
export async function insertExportRecord(
  db: Db,
  userId: string,
  task: { id: string; trackerId: string | null; remoteIssueId: string | null },
  {
    localDate,
    entryIds = [],
    ...values
  }: { localDate: string; entryIds?: ReadonlyArray<string> } & Partial<
    Pick<
      typeof remoteExports.$inferInsert,
      'exportDurationSeconds' | 'requiredFieldValues' | 'createdAt'
    >
  >,
) {
  if (!task.trackerId || !task.remoteIssueId) {
    throw new Error('an Export record needs a linked Task');
  }
  const [record] = await db
    .insert(remoteExports)
    .values({
      userId,
      taskId: task.id,
      trackerId: task.trackerId,
      localDate,
      remoteIssueId: task.remoteIssueId,
      remoteLogId: randomUUID(),
      exportDurationSeconds: 3600,
      ...values,
    })
    .returning();
  const exportRecord = inserted(record, 'Export record');
  if (entryIds.length > 0) {
    await db
      .insert(remoteExportEntries)
      .values(entryIds.map((entryId) => ({ exportId: exportRecord.id, entryId, userId })));
  }
  return exportRecord;
}

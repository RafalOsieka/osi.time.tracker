import { afterAll, beforeAll, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { createDatabaseClient, type DatabaseClientPair } from '../../../server/db/client';
import {
  projects,
  remoteExportEntries,
  remoteExports,
  tasks,
  timeEntries,
  trackers,
  users,
} from '../../../server/db/schema';
import {
  finalizeExport,
  matchRemoteLog,
  recordImportedLog,
  recordedRemoteLogIds,
} from '../../../server/utils/export-records';
import type {
  FinalizeRemoteExportDto,
  LinkRemoteEntryDto,
} from '../../../shared/types/remote-export';
import { requireDocker } from '../harness/guards';
import { provisionDatabase } from '../harness/database';
import { UNKNOWN_ID } from '../helpers/fixtures';

const describeDb = requireDocker();

type Db = DatabaseClientPair['db'];

const DAY = '2026-04-01';

let seeded = 0;

async function insertTracker(db: Db, userId: string) {
  const [tracker] = await db
    .insert(trackers)
    .values({
      userId,
      name: `Tracker ${++seeded}`,
      systemType: 'openproject',
      baseUrl: 'https://op.example.com',
      directBrowserAccess: true,
      roundingRule: 'none',
    })
    .returning();
  if (!tracker) throw new Error('tracker not inserted');
  return tracker;
}

/**
 * A user with a Project on a Tracker and a Task linked to Remote issue 42 there, with two
 * completed Time entries on `DAY`.
 */
async function seedLinkedTask(db: Db) {
  const label = ++seeded;
  const [user] = await db
    .insert(users)
    .values({
      email: `export-records-${label}@example.com`,
      passwordHash: 'hash',
      displayName: `User ${label}`,
      timezone: 'UTC',
    })
    .returning();
  if (!user) throw new Error('user not inserted');
  const tracker = await insertTracker(db, user.id);
  const [project] = await db
    .insert(projects)
    .values({ userId: user.id, trackerId: tracker.id, name: `Project ${label}` })
    .returning();
  if (!project) throw new Error('project not inserted');
  const task = await insertLinkedTask(db, user.id, project.id, tracker.id, `Task ${label}`);
  const entries = [
    await insertEntry(db, user.id, task.id, `${DAY}T09:00:00.000Z`),
    await insertEntry(db, user.id, task.id, `${DAY}T11:00:00.000Z`),
  ];
  return { user, tracker, project, task, entries };
}

type Workspace = Awaited<ReturnType<typeof seedLinkedTask>>;

async function insertLinkedTask(
  db: Db,
  userId: string,
  projectId: string,
  trackerId: string,
  name: string,
) {
  const now = new Date();
  const [task] = await db
    .insert(tasks)
    .values({
      userId,
      projectId,
      name,
      trackerId,
      remoteIssueId: '42',
      remoteIssueCachedTitle: 'Issue 42',
      remoteIssueCreatedAt: now,
      remoteIssueUpdatedAt: now,
    })
    .returning();
  if (!task) throw new Error('task not inserted');
  return task;
}

async function insertEntry(
  db: Pick<Db, 'insert'>,
  userId: string,
  taskId: string | null,
  startedAt: string,
) {
  const start = new Date(startedAt);
  const [entry] = await db
    .insert(timeEntries)
    .values({ userId, taskId, startedAt: start, stoppedAt: new Date(start.getTime() + 1_800_000) })
    .returning();
  if (!entry) throw new Error('entry not inserted');
  return entry;
}

function exportOf(
  ws: Workspace,
  overrides: Partial<FinalizeRemoteExportDto> = {},
): FinalizeRemoteExportDto {
  const label = ++seeded;
  return {
    taskId: ws.task.id,
    localDate: DAY,
    remoteIssueId: '42',
    remoteLogId: `log-${label}`,
    exportDurationSeconds: 3600,
    requiredFieldValues: { activity: '1' },
    entryIds: ws.entries.map((entry) => entry.id),
    exportRequestKey: `key-${label}`,
    ...overrides,
  };
}

function matchOf(ws: Workspace, overrides: Partial<LinkRemoteEntryDto> = {}): LinkRemoteEntryDto {
  return {
    taskId: ws.task.id,
    trackerId: ws.tracker.id,
    localDate: DAY,
    spentOn: DAY,
    remoteIssueId: '42',
    remoteLogId: `log-${++seeded}`,
    exportDurationSeconds: 999,
    requiredFieldValues: { activity: '1' },
    ...overrides,
  };
}

/** Moves the Project to another Tracker, leaving the Task's link in the old one. */
async function moveProjectToNewTracker(db: Db, ws: Workspace) {
  const other = await insertTracker(db, ws.user.id);
  await db.update(projects).set({ trackerId: other.id }).where(eq(projects.id, ws.project.id));
  return other;
}

function rejection(status: number, messageKey: string) {
  return { status, data: { messageKey } };
}

describeDb('Export record module', () => {
  let client: DatabaseClientPair;
  let db: Db;

  beforeAll(async () => {
    client = createDatabaseClient(await provisionDatabase(), { max: 4 });
    db = client.db;
  });

  afterAll(async () => {
    await client.sql.end({ timeout: 5 });
  });

  async function recordsOfTask(taskId: string) {
    return db.select().from(remoteExports).where(eq(remoteExports.taskId, taskId));
  }

  it('finalizes an Export with its Remote log, values, request key and covered Time entries', async () => {
    const ws = await seedLinkedTask(db);
    const input = exportOf(ws);

    const result = await finalizeExport(db, ws.user, input);

    expect(result).toMatchObject({
      taskId: ws.task.id,
      trackerId: ws.tracker.id,
      localDate: DAY,
      remoteIssueId: '42',
      remoteLogId: input.remoteLogId,
      exportDurationSeconds: 3600,
      requiredFieldValues: { activity: '1' },
      entryIds: input.entryIds,
      exportRequestKey: input.exportRequestKey,
      replayed: false,
    });
    const covered = await db
      .select({ entryId: remoteExportEntries.entryId })
      .from(remoteExportEntries)
      .where(eq(remoteExportEntries.exportId, result.exportId));
    expect(covered.map((row) => row.entryId).toSorted()).toEqual(input.entryIds.toSorted());
  });

  it('returns the stored record for a repeated request key, whatever else the repeat says', async () => {
    const ws = await seedLinkedTask(db);
    const first = await finalizeExport(db, ws.user, exportOf(ws, { exportRequestKey: 'same' }));

    const repeat = await finalizeExport(
      db,
      ws.user,
      exportOf(ws, { exportRequestKey: 'same', exportDurationSeconds: 9999 }),
    );

    expect(repeat).toMatchObject({
      exportId: first.exportId,
      remoteLogId: first.remoteLogId,
      exportDurationSeconds: 3600,
      entryIds: first.entryIds,
      replayed: true,
    });
    expect(await recordsOfTask(ws.task.id)).toHaveLength(1);
  });

  it('returns the stored record for a Remote log that already has one under another key', async () => {
    const ws = await seedLinkedTask(db);
    const first = await finalizeExport(db, ws.user, exportOf(ws, { remoteLogId: 'known' }));

    const repeat = await finalizeExport(db, ws.user, exportOf(ws, { remoteLogId: 'known' }));

    expect(repeat).toMatchObject({ exportId: first.exportId, replayed: true });
    expect(await recordsOfTask(ws.task.id)).toHaveLength(1);
  });

  it('records a second Export of a day that is already Sent', async () => {
    const ws = await seedLinkedTask(db);
    await finalizeExport(db, ws.user, exportOf(ws));

    const repeat = await finalizeExport(db, ws.user, exportOf(ws));

    expect(repeat.replayed).toBe(false);
    expect(await recordsOfTask(ws.task.id)).toHaveLength(2);
  });

  it('resolves a concurrent finalization of the same attempt to the stored record', async () => {
    const ws = await seedLinkedTask(db);
    const input = exportOf(ws);
    let commitFirst!: () => void;
    const firstMayCommit = new Promise<void>((resolve) => (commitFirst = resolve));
    let firstExportId = '';

    // The first finalization holds its record uncommitted until the second one waits on it.
    const first = db.transaction(async (tx) => {
      const [row] = await tx
        .insert(remoteExports)
        .values({
          userId: ws.user.id,
          taskId: ws.task.id,
          trackerId: ws.tracker.id,
          localDate: DAY,
          remoteIssueId: '42',
          remoteLogId: input.remoteLogId,
          exportDurationSeconds: input.exportDurationSeconds,
          exportRequestKey: input.exportRequestKey,
        })
        .returning();
      firstExportId = row!.id;
      await firstMayCommit;
    });
    const second = finalizeExport(db, ws.user, input);
    await waitForLockWait(client);
    commitFirst();
    await first;

    expect(await second).toMatchObject({ exportId: firstExportId, replayed: true });
    expect(await recordsOfTask(ws.task.id)).toHaveLength(1);
  });

  it('refuses an Export of a Task whose Remote issue is not in its Project Tracker', async () => {
    const ws = await seedLinkedTask(db);
    await moveProjectToNewTracker(db, ws);

    await expect(finalizeExport(db, ws.user, exportOf(ws))).rejects.toMatchObject(
      rejection(422, 'error.remoteExportTrackerMismatch'),
    );
    expect(await recordsOfTask(ws.task.id)).toHaveLength(0);
  });

  it('refuses an Export that does not match the Task day, without storing anything', async () => {
    const ws = await seedLinkedTask(db);
    const other = await seedLinkedTask(db);
    const nextDay = await insertEntry(db, ws.user.id, ws.task.id, '2026-04-02T09:00:00.000Z');
    const untitled = await insertEntry(db, ws.user.id, null, `${DAY}T13:00:00.000Z`);
    const [first] = ws.entries;
    const cases: [Partial<FinalizeRemoteExportDto>, number, string][] = [
      [{ taskId: UNKNOWN_ID }, 404, 'error.notFound'],
      [{ taskId: other.task.id }, 404, 'error.notFound'],
      [{ remoteIssueId: '99' }, 422, 'error.remoteExportIssueMismatch'],
      [{ entryIds: [first!.id, first!.id] }, 422, 'error.remoteExportEntryIdsInvalid'],
      [{ entryIds: [nextDay.id] }, 422, 'error.remoteExportEntriesInvalid'],
      [{ entryIds: [first!.id, untitled.id] }, 422, 'error.remoteExportEntriesInvalid'],
      [{ entryIds: [other.entries[0]!.id] }, 422, 'error.remoteExportEntriesInvalid'],
    ];

    for (const [overrides, status, messageKey] of cases) {
      await expect(
        finalizeExport(db, ws.user, exportOf(ws, overrides)),
        JSON.stringify(overrides),
      ).rejects.toMatchObject(rejection(status, messageKey));
    }
    expect(await recordsOfTask(ws.task.id)).toHaveLength(0);
  });

  it('matches a Remote log to every completed Time entry of the Task day, keeping its duration', async () => {
    const ws = await seedLinkedTask(db);
    await db.insert(timeEntries).values({
      userId: ws.user.id,
      taskId: ws.task.id,
      startedAt: new Date(`${DAY}T15:00:00.000Z`),
    });

    const result = await matchRemoteLog(db, ws.user, matchOf(ws));

    expect(result).toMatchObject({
      trackerId: ws.tracker.id,
      exportDurationSeconds: 999,
      exportRequestKey: null,
      replayed: false,
    });
    expect(result.entryIds.toSorted()).toEqual(ws.entries.map((entry) => entry.id).toSorted());
  });

  it('refuses a match onto a day that is already Sent', async () => {
    const ws = await seedLinkedTask(db);
    await finalizeExport(db, ws.user, exportOf(ws));

    await expect(matchRemoteLog(db, ws.user, matchOf(ws))).rejects.toMatchObject(
      rejection(422, 'error.remoteExportAlreadyFinalized'),
    );
    expect(await recordsOfTask(ws.task.id)).toHaveLength(1);
  });

  it('refuses a match of a Remote log that already has a record', async () => {
    const ws = await seedLinkedTask(db);
    const other = await insertLinkedTask(db, ws.user.id, ws.project.id, ws.tracker.id, 'Other');
    await insertEntry(db, ws.user.id, other.id, `${DAY}T14:00:00.000Z`);
    await matchRemoteLog(db, ws.user, matchOf(ws, { remoteLogId: 'taken' }));

    await expect(
      matchRemoteLog(db, ws.user, matchOf(ws, { taskId: other.id, remoteLogId: 'taken' })),
    ).rejects.toMatchObject(rejection(422, 'error.remoteExportAlreadyLinked'));
    expect(await recordsOfTask(other.id)).toHaveLength(0);
  });

  it('refuses a match for a Task whose Remote issue is not in its Project Tracker', async () => {
    const ws = await seedLinkedTask(db);
    await moveProjectToNewTracker(db, ws);

    await expect(matchRemoteLog(db, ws.user, matchOf(ws))).rejects.toMatchObject(
      rejection(422, 'error.remoteExportTrackerMismatch'),
    );
  });

  it('refuses a match that does not fit the Task day, without storing anything', async () => {
    const ws = await seedLinkedTask(db);
    const other = await seedLinkedTask(db);
    const otherTracker = await insertTracker(db, ws.user.id);
    const cases: [Partial<LinkRemoteEntryDto>, number, string][] = [
      [{ taskId: other.task.id }, 404, 'error.notFound'],
      [{ trackerId: other.tracker.id }, 404, 'error.notFound'],
      [{ spentOn: '2026-04-02' }, 422, 'error.remoteExportLinkMismatch'],
      [{ remoteIssueId: '99' }, 422, 'error.remoteExportLinkMismatch'],
      [{ trackerId: otherTracker.id }, 422, 'error.remoteExportLinkMismatch'],
      [{ localDate: '2026-04-03', spentOn: '2026-04-03' }, 422, 'error.remoteExportEntriesInvalid'],
    ];

    for (const [overrides, status, messageKey] of cases) {
      await expect(
        matchRemoteLog(db, ws.user, matchOf(ws, overrides)),
        JSON.stringify(overrides),
      ).rejects.toMatchObject(rejection(status, messageKey));
    }
    expect(await recordsOfTask(ws.task.id)).toHaveLength(0);
  });

  it('records an imported Remote log with the Time entry placed for it', async () => {
    const ws = await seedLinkedTask(db);
    const log = {
      trackerId: ws.tracker.id,
      localDate: DAY,
      remoteIssueId: '42',
      remoteLogId: 'imported',
      durationSeconds: 600,
      activityId: '3',
    };

    const recorded = await db.transaction((tx) =>
      recordImportedLog(tx, ws.user.id, log, async (savepoint) => {
        const entry = await insertEntry(savepoint, ws.user.id, ws.task.id, `${DAY}T16:00:00.000Z`);
        return { taskId: ws.task.id, entryId: entry.id };
      }),
    );

    expect(recorded).toBe(true);
    const [record] = await db
      .select()
      .from(remoteExports)
      .where(and(eq(remoteExports.taskId, ws.task.id), eq(remoteExports.remoteLogId, 'imported')));
    expect(record).toMatchObject({
      exportDurationSeconds: 600,
      requiredFieldValues: { activity: '3' },
      exportRequestKey: null,
    });
    expect(
      await recordedRemoteLogIds(db, ws.user.id, ws.tracker.id, ['imported', 'other']),
    ).toEqual(new Set(['imported']));
  });

  it('skips an imported Remote log that already has a record and drops its placed Time entry', async () => {
    const ws = await seedLinkedTask(db);
    const finalized = await finalizeExport(db, ws.user, exportOf(ws));
    const log = {
      trackerId: ws.tracker.id,
      localDate: DAY,
      remoteIssueId: '42',
      remoteLogId: finalized.remoteLogId,
      durationSeconds: 600,
    };
    let placedId = '';

    const recorded = await db.transaction((tx) =>
      recordImportedLog(tx, ws.user.id, log, async (savepoint) => {
        const entry = await insertEntry(savepoint, ws.user.id, ws.task.id, `${DAY}T16:00:00.000Z`);
        placedId = entry.id;
        return { taskId: ws.task.id, entryId: entry.id };
      }),
    );

    expect(recorded).toBe(false);
    expect(await db.select().from(timeEntries).where(eq(timeEntries.id, placedId))).toHaveLength(0);
    expect(await recordsOfTask(ws.task.id)).toHaveLength(1);
  });

  it('identifies a Remote log by its Tracker and id together', async () => {
    const ws = await seedLinkedTask(db);
    const other = await insertTracker(db, ws.user.id);
    await finalizeExport(db, ws.user, exportOf(ws, { remoteLogId: 'shared-id' }));

    expect(await recordedRemoteLogIds(db, ws.user.id, ws.tracker.id, ['shared-id'])).toEqual(
      new Set(['shared-id']),
    );
    expect(await recordedRemoteLogIds(db, ws.user.id, other.id, ['shared-id'])).toEqual(new Set());
  });

  it('refuses an imported Remote log placed on a Task linked in another Tracker', async () => {
    const ws = await seedLinkedTask(db);
    const newTracker = await moveProjectToNewTracker(db, ws);
    const log = {
      trackerId: newTracker.id,
      localDate: DAY,
      remoteIssueId: '42',
      remoteLogId: 'moved',
      durationSeconds: 600,
    };

    await expect(
      db.transaction((tx) =>
        recordImportedLog(tx, ws.user.id, log, async (savepoint) => {
          const entry = await insertEntry(
            savepoint,
            ws.user.id,
            ws.task.id,
            `${DAY}T16:00:00.000Z`,
          );
          return { taskId: ws.task.id, entryId: entry.id };
        }),
      ),
    ).rejects.toMatchObject(rejection(422, 'error.remoteExportTrackerMismatch'));
    expect(await recordsOfTask(ws.task.id)).toHaveLength(0);
  });
});

/** Resolves once another connection of the test database waits on a row lock. */
async function waitForLockWait({ sql }: DatabaseClientPair): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const waiting = await sql`
      select 1 from pg_stat_activity
      where datname = current_database() and wait_event_type = 'Lock'
    `;
    if (waiting.length > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('the second finalization never waited on the first');
}

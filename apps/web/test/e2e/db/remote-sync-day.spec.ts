import { randomUUID } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { requireDocker } from '../harness/guards';
import { provisionDatabase } from '../harness/database';
import { seedUsers } from '../helpers/seed';
import { createDatabaseClient } from '../../../server/db/client';
import {
  projects,
  remoteExportEntries,
  remoteExports,
  tasks,
  timeEntries,
  trackers,
} from '../../../server/db/schema';
import { readRemoteSyncDay } from '../../../server/utils/remote-sync-day';

const describeRemoteSyncDay = requireDocker();

describeRemoteSyncDay('Remote Sync day read module', async () => {
  const dbUrl = await provisionDatabase();
  const { db, sql } = createDatabaseClient(dbUrl);

  afterAll(async () => {
    await sql.end({ timeout: 5 });
  });

  async function seedUser(timezone = 'UTC') {
    const [user] = await seedUsers(dbUrl, [{ email: `${randomUUID()}@example.com`, timezone }]);
    return { id: user!.id, timezone: user!.timezone };
  }

  async function seedTracker(userId: string, name = 'Client') {
    const [tracker] = await db
      .insert(trackers)
      .values({
        userId,
        name,
        systemType: 'openproject',
        baseUrl: 'https://op.example.com',
        directBrowserAccess: true,
        roundingRule: 'none',
      })
      .returning();
    return tracker!;
  }

  async function seedProject(userId: string, trackerId: string | null, name = 'Project') {
    const [project] = await db
      .insert(projects)
      .values({ userId, trackerId, name, remoteProjectId: trackerId ? '7' : null })
      .returning();
    return project!;
  }

  async function seedTask(
    userId: string,
    name: string,
    projectId: string | null,
    link?: { trackerId: string; remoteIssueId: string },
  ) {
    const linkedAt = new Date('2026-01-01T00:00:00.000Z');
    const [task] = await db
      .insert(tasks)
      .values({
        userId,
        name,
        projectId,
        ...(link && {
          trackerId: link.trackerId,
          remoteIssueId: link.remoteIssueId,
          remoteIssueCachedTitle: `Issue ${link.remoteIssueId}`,
          remoteIssueCreatedAt: linkedAt,
          remoteIssueUpdatedAt: linkedAt,
        }),
      })
      .returning();
    return task!;
  }

  async function seedEntry(
    userId: string,
    taskId: string | null,
    startedAt: string,
    stoppedAt: string | null,
  ) {
    const [entry] = await db
      .insert(timeEntries)
      .values({
        userId,
        taskId,
        startedAt: new Date(startedAt),
        stoppedAt: stoppedAt ? new Date(stoppedAt) : null,
      })
      .returning();
    return entry!;
  }

  async function seedExport(
    userId: string,
    task: { id: string; trackerId: string | null; remoteIssueId: string | null },
    localDate: string,
    entryIds: string[],
    createdAt: string,
  ) {
    const [record] = await db
      .insert(remoteExports)
      .values({
        userId,
        taskId: task.id,
        trackerId: task.trackerId!,
        localDate,
        remoteIssueId: task.remoteIssueId!,
        remoteLogId: randomUUID(),
        exportDurationSeconds: 1800,
        requiredFieldValues: { activity: '3' },
        createdAt: new Date(createdAt),
      })
      .returning();
    if (entryIds.length > 0) {
      await db
        .insert(remoteExportEntries)
        .values(entryIds.map((entryId) => ({ exportId: record!.id, entryId, userId })));
    }
    return record!;
  }

  const date = '2026-03-15';
  const now = new Date('2026-03-15T15:00:00.000Z');

  it('returns one row per Task with its Tracker, issue, completed entries and the untitled total', async () => {
    const user = await seedUser();
    const tracker = await seedTracker(user.id);
    const project = await seedProject(user.id, tracker.id);
    const task = await seedTask(user.id, 'Review', project.id, {
      trackerId: tracker.id,
      remoteIssueId: '42',
    });
    const entry = await seedEntry(
      user.id,
      task.id,
      '2026-03-15T10:00:00.000Z',
      '2026-03-15T10:30:00.000Z',
    );
    await seedEntry(user.id, null, '2026-03-15T11:00:00.000Z', '2026-03-15T11:20:00.000Z');

    expect(await readRemoteSyncDay(db, user, { date }, now)).toEqual({
      date,
      untitledTotalSeconds: 20 * 60,
      rows: [
        {
          taskId: task.id,
          taskName: 'Review',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: '7',
          remoteProjectTitle: null,
          totalSeconds: 30 * 60,
          config: {
            id: tracker.id,
            systemType: 'openproject',
            baseUrl: 'https://op.example.com',
            directBrowserAccess: true,
            roundingRule: 'none',
          },
          issueRef: { trackerId: tracker.id, remoteIssueId: '42', cachedTitle: 'Issue 42' },
          entries: [
            {
              id: entry.id,
              startedAt: '2026-03-15T10:00:00.000Z',
              stoppedAt: '2026-03-15T10:30:00.000Z',
              durationSeconds: 30 * 60,
              previouslyExported: false,
            },
          ],
          exports: [],
        },
      ],
    });
  });

  it('counts a running entry up to now without listing it for Export', async () => {
    const user = await seedUser();
    const task = await seedTask(user.id, 'Running', null);
    await seedEntry(user.id, task.id, '2026-03-15T09:00:00.000Z', '2026-03-15T09:10:00.000Z');
    await seedEntry(user.id, task.id, '2026-03-15T14:00:00.000Z', null);

    const day = await readRemoteSyncDay(db, user, { date }, now);

    expect(day.rows).toHaveLength(1);
    expect(day.rows[0]!.totalSeconds).toBe(10 * 60 + 60 * 60);
    expect(day.rows[0]!.entries.map((entry) => entry.durationSeconds)).toEqual([10 * 60]);
  });

  it('keeps an entry that crosses midnight whole on the day it started, in the user timezone', async () => {
    // Pacific/Auckland is UTC+13 in March: 23:30 local on the 16th is 10:30 UTC.
    const user = await seedUser('Pacific/Auckland');
    const task = await seedTask(user.id, 'Late night', null);
    await seedEntry(user.id, task.id, '2026-03-16T10:30:00.000Z', '2026-03-16T11:30:00.000Z');
    // 23:30 UTC on the 16th is already the 17th in Auckland.
    const early = await seedTask(user.id, 'Early morning', null);
    await seedEntry(user.id, early.id, '2026-03-16T23:30:00.000Z', '2026-03-16T23:45:00.000Z');
    const later = new Date('2026-03-18T00:00:00.000Z');

    const day16 = await readRemoteSyncDay(db, user, { date: '2026-03-16' }, later);
    const day17 = await readRemoteSyncDay(db, user, { date: '2026-03-17' }, later);

    expect(day16.rows.map((row) => [row.taskName, row.totalSeconds])).toEqual([
      ['Late night', 60 * 60],
    ]);
    expect(day17.rows.map((row) => [row.taskName, row.totalSeconds])).toEqual([
      ['Early morning', 15 * 60],
    ]);
  });

  it('gives no Tracker to a local Project, and keeps a deleted Tracker named without its settings', async () => {
    const user = await seedUser();
    const local = await seedTask(user.id, 'Local', (await seedProject(user.id, null)).id);
    const deletedTracker = await seedTracker(user.id, 'Former client');
    await db
      .update(trackers)
      .set({ deletedAt: new Date('2026-03-01T00:00:00.000Z') })
      .where(eq(trackers.id, deletedTracker.id));
    const orphaned = await seedTask(
      user.id,
      'Orphaned',
      (await seedProject(user.id, deletedTracker.id)).id,
    );
    await seedEntry(user.id, local.id, '2026-03-15T08:00:00.000Z', '2026-03-15T09:00:00.000Z');
    await seedEntry(user.id, orphaned.id, '2026-03-15T09:00:00.000Z', '2026-03-15T09:30:00.000Z');

    const day = await readRemoteSyncDay(db, user, { date }, now);

    expect(
      day.rows.map(({ taskName, trackerName, config }) => [taskName, trackerName, config]),
    ).toEqual([
      ['Local', null, null],
      ['Orphaned', 'Former client', null],
    ]);
  });

  it('names the Tracker a linked Task points at, so a Task linked in another Tracker than its Project’s shows', async () => {
    const user = await seedUser();
    const previous = await seedTracker(user.id, 'Previous');
    const current = await seedTracker(user.id, 'Current');
    const project = await seedProject(user.id, current.id);
    const task = await seedTask(user.id, 'Moved', project.id, {
      trackerId: previous.id,
      remoteIssueId: '42',
    });
    await seedEntry(user.id, task.id, '2026-03-15T08:00:00.000Z', '2026-03-15T09:00:00.000Z');

    const [row] = (await readRemoteSyncDay(db, user, { date }, now)).rows;

    expect(row!.config?.id).toBe(current.id);
    expect(row!.issueRef).toEqual({
      trackerId: previous.id,
      remoteIssueId: '42',
      cachedTitle: 'Issue 42',
    });
  });

  it('lists the day’s Export records newest first and marks entries exported on any day', async () => {
    const user = await seedUser();
    const tracker = await seedTracker(user.id);
    const task = await seedTask(user.id, 'Exported', (await seedProject(user.id, tracker.id)).id, {
      trackerId: tracker.id,
      remoteIssueId: '42',
    });
    const first = await seedEntry(
      user.id,
      task.id,
      '2026-03-15T08:00:00.000Z',
      '2026-03-15T08:30:00.000Z',
    );
    const second = await seedEntry(
      user.id,
      task.id,
      '2026-03-15T09:00:00.000Z',
      '2026-03-15T09:30:00.000Z',
    );
    const fresh = await seedEntry(
      user.id,
      task.id,
      '2026-03-15T10:00:00.000Z',
      '2026-03-15T10:30:00.000Z',
    );
    const older = await seedExport(user.id, task, date, [first.id], '2026-03-15T12:00:00.000Z');
    const newer = await seedExport(user.id, task, date, [], '2026-03-15T13:00:00.000Z');
    // A record filed under another day still marks its entry as exported, but is not this day's.
    await seedExport(user.id, task, '2026-03-14', [second.id], '2026-03-15T14:00:00.000Z');

    const [row] = (await readRemoteSyncDay(db, user, { date }, now)).rows;

    expect(row!.exports).toEqual([
      {
        exportId: newer.id,
        trackerId: tracker.id,
        remoteLogId: newer.remoteLogId,
        remoteIssueId: '42',
        exportDurationSeconds: 1800,
        requiredFieldValues: { activity: '3' },
        entryIds: [],
        createdAt: '2026-03-15T13:00:00.000Z',
      },
      expect.objectContaining({ exportId: older.id, entryIds: [first.id] }),
    ]);
    expect(row!.entries.map((entry) => [entry.id, entry.previouslyExported])).toEqual([
      [first.id, true],
      [second.id, true],
      [fresh.id, false],
    ]);
  });

  it('orders rows longest first, then by Task name and id', async () => {
    const user = await seedUser();
    for (const [name, start, stop] of [
      ['Zeta review', '09:00', '09:45'],
      ['Alpha export', '10:00', '10:45'],
      ['Mid planning', '11:00', '12:30'],
    ] as const) {
      const task = await seedTask(user.id, name, null);
      await seedEntry(user.id, task.id, `${date}T${start}:00.000Z`, `${date}T${stop}:00.000Z`);
    }

    const day = await readRemoteSyncDay(db, user, { date }, now);

    expect(day.rows.map((row) => row.taskName)).toEqual([
      'Mid planning',
      'Alpha export',
      'Zeta review',
    ]);
  });

  it('reads only the user’s own time', async () => {
    const user = await seedUser();
    const other = await seedUser();
    const task = await seedTask(other.id, 'Not mine', null);
    await seedEntry(other.id, task.id, '2026-03-15T08:00:00.000Z', '2026-03-15T09:00:00.000Z');
    await seedEntry(other.id, null, '2026-03-15T09:00:00.000Z', '2026-03-15T09:30:00.000Z');

    expect(await readRemoteSyncDay(db, user, { date }, now)).toEqual({
      date,
      rows: [],
      untitledTotalSeconds: 0,
    });
  });
});

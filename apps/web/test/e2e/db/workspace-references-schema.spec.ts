import { afterAll, beforeAll, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createDatabaseClient, type DatabaseClientPair } from '../../../server/db/client';
import { users } from '../../../server/db/schema/users';
import { trackers } from '../../../server/db/schema/trackers';
import { projects } from '../../../server/db/schema/projects';
import { tasks } from '../../../server/db/schema/tasks';
import { timeEntries } from '../../../server/db/schema/time-entries';
import { remoteExports, remoteExportEntries } from '../../../server/db/schema/remote-exports';
import { requireDocker } from '../harness/guards';
import { provisionDatabase } from '../harness/database';

const describeDb = requireDocker();

type Db = DatabaseClientPair['db'];

/** One user's Tracker, Project, Task, Time entry and Export record. */
async function seedWorkspace(db: Db, label: string) {
  const [user] = await db
    .insert(users)
    .values({
      email: `workspace-references-${label}@example.com`,
      passwordHash: 'hash',
      displayName: `User ${label}`,
      timezone: 'UTC',
    })
    .returning();
  if (!user) throw new Error('user not inserted');
  const [tracker] = await db
    .insert(trackers)
    .values({
      userId: user.id,
      name: `Tracker ${label}`,
      systemType: 'openproject',
      baseUrl: 'https://op.example.com',
      directBrowserAccess: true,
      roundingRule: 'none',
    })
    .returning();
  if (!tracker) throw new Error('tracker not inserted');
  const [project] = await db
    .insert(projects)
    .values({ userId: user.id, trackerId: tracker.id, name: `Project ${label}` })
    .returning();
  if (!project) throw new Error('project not inserted');
  const [task] = await db
    .insert(tasks)
    .values({ userId: user.id, projectId: project.id, name: `Task ${label}` })
    .returning();
  if (!task) throw new Error('task not inserted');
  const [entry] = await db
    .insert(timeEntries)
    .values({
      userId: user.id,
      taskId: task.id,
      startedAt: new Date('2026-03-15T10:00:00.000Z'),
      stoppedAt: new Date('2026-03-15T10:30:00.000Z'),
    })
    .returning();
  if (!entry) throw new Error('entry not inserted');
  const [exportRecord] = await db
    .insert(remoteExports)
    .values({
      userId: user.id,
      taskId: task.id,
      trackerId: tracker.id,
      localDate: '2026-03-15',
      remoteIssueId: '42',
      remoteLogId: `log-${label}`,
      exportDurationSeconds: 1800,
    })
    .returning();
  if (!exportRecord) throw new Error('export record not inserted');

  return { user, tracker, project, task, entry, exportRecord };
}

type Workspace = Awaited<ReturnType<typeof seedWorkspace>>;

describeDb('workspace references schema', () => {
  let client: DatabaseClientPair;
  let own: Workspace;
  let other: Workspace;

  beforeAll(async () => {
    client = createDatabaseClient(await provisionDatabase(), { max: 2 });
    own = await seedWorkspace(client.db, 'own');
    other = await seedWorkspace(client.db, 'other');
  });

  afterAll(async () => {
    await client.sql.end({ timeout: 5 });
  });

  // Each reference must name a row of the same user; the rejection comes from the named
  // composite foreign key, not from a missing row.
  it.each([
    {
      reference: 'Task -> Project',
      constraint: 'tasks_userId_projectId_projects_fk',
      insert: () =>
        client.db
          .insert(tasks)
          .values({ userId: own.user.id, projectId: other.project.id, name: 'Task' }),
    },
    {
      reference: 'Time entry -> Task',
      constraint: 'time_entries_userId_taskId_tasks_fk',
      insert: () =>
        client.db.insert(timeEntries).values({
          userId: own.user.id,
          taskId: other.task.id,
          startedAt: new Date('2026-03-16T10:00:00.000Z'),
          stoppedAt: new Date('2026-03-16T10:30:00.000Z'),
        }),
    },
    {
      reference: 'Export record -> Task',
      constraint: 'remote_exports_userId_taskId_tasks_fk',
      insert: () =>
        client.db.insert(remoteExports).values({
          userId: own.user.id,
          taskId: other.task.id,
          trackerId: own.tracker.id,
          localDate: '2026-03-16',
          remoteIssueId: '42',
          remoteLogId: 'log-task',
          exportDurationSeconds: 1800,
        }),
    },
    {
      reference: 'Export record -> Tracker',
      constraint: 'remote_exports_userId_trackerId_trackers_fk',
      insert: () =>
        client.db.insert(remoteExports).values({
          userId: own.user.id,
          taskId: own.task.id,
          trackerId: other.tracker.id,
          localDate: '2026-03-16',
          remoteIssueId: '42',
          remoteLogId: 'log-tracker',
          exportDurationSeconds: 1800,
        }),
    },
    {
      reference: 'Export record entry -> Time entry',
      constraint: 'remote_export_entries_userId_entryId_time_entries_fk',
      insert: () =>
        client.db.insert(remoteExportEntries).values({
          userId: own.user.id,
          exportId: own.exportRecord.id,
          entryId: other.entry.id,
        }),
    },
  ])("rejects $reference naming another user's row", async ({ constraint, insert }) => {
    await expect(insert()).rejects.toMatchObject({
      cause: { code: '23503', constraint_name: constraint },
    });
  });

  // Task garbage collection deletes Tasks; their Export records stay, owned by the same user.
  it('keeps an Export record and its user when its Task is deleted', async () => {
    const { db } = client;
    const [task] = await db
      .insert(tasks)
      .values({ userId: own.user.id, name: 'Collected Task' })
      .returning();
    if (!task) throw new Error('task not inserted');
    const [exportRecord] = await db
      .insert(remoteExports)
      .values({
        userId: own.user.id,
        taskId: task.id,
        trackerId: own.tracker.id,
        localDate: '2026-03-17',
        remoteIssueId: '42',
        remoteLogId: 'log-collected',
        exportDurationSeconds: 900,
      })
      .returning();
    if (!exportRecord) throw new Error('export record not inserted');

    await db.delete(tasks).where(eq(tasks.id, task.id));

    const [kept] = await db
      .select()
      .from(remoteExports)
      .where(eq(remoteExports.id, exportRecord.id));
    expect(kept).toMatchObject({ taskId: null, userId: own.user.id });
  });
});

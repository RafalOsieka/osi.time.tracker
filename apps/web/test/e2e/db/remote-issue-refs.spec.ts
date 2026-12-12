import { expect, it, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { requireDocker } from '../harness/guards';
import { provisionDatabase } from '../harness/database';
import { seedUsers } from '../helpers/seed';
import { createDatabaseClient } from '../../../server/db/client';
import { users, trackers, projects, tasks } from '../../../server/db/schema';
import { getRemoteIssueRefForTask } from '../../../server/utils/remote-issue-refs';

const describeRemoteIssueRefs = requireDocker();

describeRemoteIssueRefs('remote issue reference helpers (inline on tasks)', async () => {
  const dbUrl = await provisionDatabase();
  await seedUsers(dbUrl, [
    { email: 'alice@example.com', displayName: 'Alice' },
    { email: 'bob@example.com', displayName: 'Bob' },
  ]);
  process.env.DATABASE_URL = dbUrl;
  const { db, sql } = createDatabaseClient(dbUrl);

  afterAll(async () => {
    await sql.end({ timeout: 5 });
  });

  async function getUserId(email: string): Promise<string> {
    const [user] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    return user!.id;
  }

  async function makeLinkedTask(
    userId: string,
    label: string,
    issue: { id: string; title: string },
  ): Promise<string> {
    const [tracker] = await db
      .insert(trackers)
      .values({
        userId,
        name: `${label} Tracker`,
        systemType: 'openproject',
        baseUrl: 'https://op.example.com',
        directBrowserAccess: true,
        roundingRule: 'none',
      })
      .returning({ id: trackers.id });
    const [project] = await db
      .insert(projects)
      .values({ userId, trackerId: tracker!.id, name: `${label} Project` })
      .returning({ id: projects.id });
    const now = new Date();
    const [task] = await db
      .insert(tasks)
      .values({
        userId,
        projectId: project!.id,
        name: `${label} Task`,
        trackerId: tracker!.id,
        remoteIssueId: issue.id,
        remoteIssueCachedTitle: issue.title,
        remoteIssueCreatedAt: now,
        remoteIssueUpdatedAt: now,
      })
      .returning({ id: tasks.id });
    return task!.id;
  }

  it('isolates references across users', async () => {
    const aliceId = await getUserId('alice@example.com');
    const bobId = await getUserId('bob@example.com');
    const taskId = await makeLinkedTask(aliceId, 'Isolation', {
      id: '55',
      title: "Alice's issue",
    });

    expect(await getRemoteIssueRefForTask(aliceId, taskId)).toMatchObject({ remoteIssueId: '55' });
    expect(await getRemoteIssueRefForTask(bobId, taskId)).toBeNull();
  });
});

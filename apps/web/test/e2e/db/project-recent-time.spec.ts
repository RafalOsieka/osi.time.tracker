import { randomUUID } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { requireDocker } from '../harness/guards';
import { provisionDatabase } from '../harness/database';
import { seedUsers } from '../helpers/seed';
import { createDatabaseClient } from '../../../server/db/client';
import { projects, tasks, timeEntries } from '../../../server/db/schema';
import {
  getRecentTrackedSeconds,
  recentTrackedSecondsSubquery,
} from '../../../server/utils/project-recent-time';

const describeRecentTime = requireDocker();

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** An instant `ms` before now. The window follows the database clock, so edges keep an hour's margin. */
function ago(ms: number) {
  return new Date(Date.now() - ms);
}

describeRecentTime("A Project's recent time", async () => {
  const dbUrl = await provisionDatabase();
  const { db, sql } = createDatabaseClient(dbUrl);

  afterAll(async () => {
    await sql.end({ timeout: 5 });
  });

  async function seedUser() {
    const [user] = await seedUsers(dbUrl, [{ email: `${randomUUID()}@example.com` }]);
    return user!.id;
  }

  async function seedProject(userId: string, name: string) {
    const [project] = await db.insert(projects).values({ userId, name }).returning();
    return project!.id;
  }

  async function seedTask(userId: string, projectId: string | null, name = 'Work') {
    const [task] = await db.insert(tasks).values({ userId, name, projectId }).returning();
    return task!.id;
  }

  async function logTime(
    userId: string,
    taskId: string | null,
    startedAt: Date,
    stoppedAt: Date | null,
  ) {
    await db.insert(timeEntries).values({ userId, taskId, startedAt, stoppedAt });
  }

  /** Each of the user's Projects by name with its recent seconds, joined as the Project list does. */
  async function recentByProject(userId: string) {
    const recent = recentTrackedSecondsSubquery(db, userId);
    const rows = await db
      .select({ name: projects.name, seconds: recent.seconds })
      .from(projects)
      .leftJoin(recent, eq(recent.projectId, projects.id))
      .where(eq(projects.userId, userId))
      .orderBy(asc(projects.name));
    return Object.fromEntries(rows.map((row) => [row.name, Number(row.seconds ?? 0)]));
  }

  it('sums the completed time of each Project started within the last 30 days', async () => {
    const userId = await seedUser();
    const helios = await seedProject(userId, 'Helios');
    await seedProject(userId, 'Idle');
    const nordwind = await seedProject(userId, 'Nordwind');
    const heliosTask = await seedTask(userId, helios);
    await logTime(userId, heliosTask, ago(5 * HOUR), ago(4 * HOUR));
    await logTime(
      userId,
      await seedTask(userId, helios, 'Review'),
      ago(3 * HOUR),
      ago(150 * MINUTE),
    );
    // Started just inside the window: counts whole.
    await logTime(userId, heliosTask, ago(30 * DAY - HOUR), ago(30 * DAY - 3 * HOUR));
    // Started just before the window: left out whole, though it ends inside it.
    const nordwindTask = await seedTask(userId, nordwind);
    await logTime(userId, nordwindTask, ago(30 * DAY + HOUR), ago(30 * DAY - HOUR));

    expect(await recentByProject(userId)).toEqual({ Helios: 12_600, Idle: 0, Nordwind: 0 });
    expect(await getRecentTrackedSeconds(db, userId, helios)).toBe(12_600);
    expect(await getRecentTrackedSeconds(db, userId, nordwind)).toBe(0);
  });

  it('counts a running Time entry up to now', async () => {
    const userId = await seedUser();
    const helios = await seedProject(userId, 'Helios');
    const task = await seedTask(userId, helios);
    await logTime(userId, task, ago(HOUR), ago(30 * MINUTE));
    await logTime(userId, task, ago(10 * MINUTE), null);

    const seconds = await getRecentTrackedSeconds(db, userId, helios);

    expect(seconds).toBeGreaterThanOrEqual(1800 + 600);
    expect(seconds).toBeLessThan(1800 + 660);
  });

  it('leaves untitled time and time of Tasks without a Project out', async () => {
    const userId = await seedUser();
    const helios = await seedProject(userId, 'Helios');
    await logTime(userId, await seedTask(userId, helios), ago(2 * HOUR), ago(HOUR));
    await logTime(userId, null, ago(4 * HOUR), ago(3 * HOUR));
    await logTime(userId, await seedTask(userId, null), ago(6 * HOUR), ago(5 * HOUR));

    expect(await recentByProject(userId)).toEqual({ Helios: 3600 });
  });

  it("never counts another user's time", async () => {
    const alice = await seedUser();
    const bob = await seedUser();
    const aliceHelios = await seedProject(alice, 'Helios');
    const bobHelios = await seedProject(bob, 'Helios');
    await logTime(alice, await seedTask(alice, aliceHelios), ago(2 * HOUR), ago(HOUR));
    await logTime(bob, await seedTask(bob, bobHelios), ago(4 * HOUR), ago(2 * HOUR));

    expect(await recentByProject(alice)).toEqual({ Helios: 3600 });
    expect(await getRecentTrackedSeconds(db, alice, aliceHelios)).toBe(3600);
    expect(await getRecentTrackedSeconds(db, alice, bobHelios)).toBe(0);
    expect(await getRecentTrackedSeconds(db, bob, bobHelios)).toBe(7200);
  });
});

import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { Temporal } from 'temporal-polyfill';
import { afterAll, expect, it } from 'vitest';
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
import type {
  DashboardDto,
  DashboardGroupDto,
  DashboardQuery,
} from '../../../shared/types/dashboard';
import { readDashboard } from '../../../server/utils/dashboard';

const describeDashboard = requireDocker();

const NO_TIME = { totalSeconds: 0, daysWithEntries: 0, averageSeconds: 0 };

/** A group with its total, without the split over buckets and its color. */
function withoutBuckets({
  bucketSeconds: _bucketSeconds,
  colorSlot: _colorSlot,
  ...group
}: DashboardGroupDto) {
  return group;
}

/** Each group's color slot, by id or kind. */
function colorSlots(groups: readonly DashboardGroupDto[]) {
  return Object.fromEntries(
    groups.map((group) => ['id' in group ? group.id : group.kind, group.colorSlot]),
  );
}

/** The buckets of a group that hold time. */
function timeByBucket({ buckets }: DashboardDto, group: DashboardGroupDto | undefined) {
  const seconds = buckets.map((bucket, index) => [bucket, group?.bucketSeconds[index]] as const);
  return Object.fromEntries(seconds.filter(([, value]) => value !== 0));
}

describeDashboard('Dashboard read module', async () => {
  const dbUrl = await provisionDatabase();
  const { db, sql } = createDatabaseClient(dbUrl);

  afterAll(async () => {
    await sql.end({ timeout: 5 });
  });

  type User = { id: string; timezone: string };

  async function seedUser(timezone = 'UTC'): Promise<User> {
    const [user] = await seedUsers(dbUrl, [{ email: `${randomUUID()}@example.com`, timezone }]);
    return { id: user!.id, timezone: user!.timezone };
  }

  async function seedTracker(user: User, name: string) {
    const [tracker] = await db
      .insert(trackers)
      .values({
        userId: user.id,
        name,
        systemType: 'openproject',
        baseUrl: 'https://op.example.com',
        directBrowserAccess: true,
        roundingRule: 'none',
      })
      .returning();
    return tracker!;
  }

  /** A Project, local unless a Tracker is given. */
  async function seedProject(user: User, name: string, trackerId: string | null = null) {
    const [project] = await db
      .insert(projects)
      .values({ userId: user.id, name, trackerId, remoteProjectId: trackerId ? '7' : null })
      .returning();
    return project!;
  }

  const deletedAt = new Date('2026-01-01T00:00:00.000Z');

  async function deleteProject(id: string) {
    await db.update(projects).set({ deletedAt }).where(eq(projects.id, id));
  }

  async function deleteTracker(id: string) {
    await db.update(trackers).set({ deletedAt }).where(eq(trackers.id, id));
  }

  const taskIds = new Map<string, string>();

  /** The user's Task of that name in that Project (none by default), created on first use. */
  async function taskOf(user: User, name: string, projectId: string | null = null) {
    const key = `${user.id} ${projectId} ${name}`;
    const known = taskIds.get(key);
    if (known) return known;
    const [task] = await db.insert(tasks).values({ userId: user.id, name, projectId }).returning();
    taskIds.set(key, task!.id);
    return task!.id;
  }

  /** A Task linked to a Remote issue of the Tracker. */
  async function linkedTask(
    user: User,
    name: string,
    projectId: string,
    trackerId: string,
    remoteIssueId: string,
  ) {
    const linkedAt = new Date('2026-01-01T00:00:00.000Z');
    const [task] = await db
      .insert(tasks)
      .values({
        userId: user.id,
        name,
        projectId,
        trackerId,
        remoteIssueId,
        remoteIssueCachedTitle: `Issue ${remoteIssueId}`,
        remoteIssueCreatedAt: linkedAt,
        remoteIssueUpdatedAt: linkedAt,
      })
      .returning();
    return task!;
  }

  /** Logs time on the Task `Work` without a Project, or on the given Task, or untitled with `null`. */
  async function logTime(
    user: User,
    startedAt: string,
    stoppedAt: string | null,
    taskId?: string | null,
  ) {
    const [entry] = await db
      .insert(timeEntries)
      .values({
        userId: user.id,
        taskId: taskId === undefined ? await taskOf(user, 'Work') : taskId,
        startedAt: new Date(startedAt),
        stoppedAt: stoppedAt ? new Date(stoppedAt) : null,
      })
      .returning();
    return entry!;
  }

  /** An Export record of the Task's day, with the entries it covers (none for a matched one). */
  async function seedExport(
    user: User,
    task: { id: string; trackerId: string | null; remoteIssueId: string | null },
    localDate: string,
    entryIds: string[] = [],
  ) {
    const [record] = await db
      .insert(remoteExports)
      .values({
        userId: user.id,
        taskId: task.id,
        trackerId: task.trackerId!,
        localDate,
        remoteIssueId: task.remoteIssueId!,
        remoteLogId: randomUUID(),
        exportDurationSeconds: 3600,
        requiredFieldValues: {},
      })
      .returning();
    if (entryIds.length > 0) {
      await db
        .insert(remoteExportEntries)
        .values(entryIds.map((entryId) => ({ exportId: record!.id, entryId, userId: user.id })));
    }
  }

  /** The Dashboard as the user sees it at `now`. */
  function dashboardAt(user: User, now: string, query: DashboardQuery = {}) {
    return readDashboard(db, user, query, new Date(now));
  }

  /** Mid-August 2026: the default period is August. */
  const AUGUST = '2026-08-20T12:00:00.000Z';

  it.each(['0002-01-01', '9998-12-31'])('answers for the outermost date %s', async (date) => {
    const user = await seedUser('Pacific/Kiritimati');
    for (const period of ['week', 'month', 'year'] as const) {
      const body = await dashboardAt(user, AUGUST, { period, date });
      expect(body.summary).toEqual(NO_TIME);
    }
  });

  it('sums completed entries on the local day of their start', async () => {
    const user = await seedUser('Europe/Warsaw');
    // Aug 3: 1:30 + 0:30; Aug 31: 2:00 crossing midnight into September.
    await logTime(user, '2026-08-03T08:00:00.000Z', '2026-08-03T09:30:00.000Z');
    await logTime(user, '2026-08-03T12:00:00.000Z', '2026-08-03T12:30:00.000Z');
    await logTime(user, '2026-08-31T21:30:00.000Z', '2026-08-31T23:30:00.000Z');
    // 00:30 on September 1 in Warsaw, still August in UTC.
    await logTime(user, '2026-08-31T22:30:00.000Z', '2026-08-31T22:45:00.000Z');

    expect((await dashboardAt(user, '2026-08-15T12:00:00.000Z')).summary).toEqual({
      totalSeconds: 4 * 3600,
      daysWithEntries: 2,
      averageSeconds: 2 * 3600,
    });
    expect((await dashboardAt(user, '2026-09-15T12:00:00.000Z')).summary).toEqual({
      totalSeconds: 15 * 60,
      daysWithEntries: 1,
      averageSeconds: 15 * 60,
    });
  });

  it("starts the default month and today at the user's midnight", async () => {
    const user = await seedUser('Europe/Warsaw');
    const tracker = await seedTracker(user, 'Client');
    const site = await seedProject(user, 'Site', tracker.id);
    const work = await taskOf(user, 'Work', site.id);
    // 23:00-23:30 on August 31 in Warsaw.
    await logTime(user, '2026-08-31T21:00:00.000Z', '2026-08-31T21:30:00.000Z', work);
    // 00:10-00:20 on September 1 in Warsaw.
    await logTime(user, '2026-08-31T22:10:00.000Z', '2026-08-31T22:20:00.000Z', work);

    // 23:50 on August 31 in Warsaw.
    const before = await dashboardAt(user, '2026-08-31T21:50:00.000Z');
    expect(before.today).toBe('2026-08-31');
    expect(before.period).toEqual({ kind: 'month', firstDay: '2026-08-01', lastDay: '2026-08-31' });
    expect(before.summary.totalSeconds).toBe(1800);
    expect(before.exportBacklog).toEqual([]);
    expect(before.pastYear.lastDay).toBe('2026-08-31');
    expect(before.weekdayHours.lastDay).toBe('2026-08-30');

    // 00:30 on September 1 in Warsaw, still August in UTC.
    const after = await dashboardAt(user, '2026-08-31T22:30:00.000Z');
    expect(after.today).toBe('2026-09-01');
    expect(after.period).toEqual({ kind: 'month', firstDay: '2026-09-01', lastDay: '2026-09-30' });
    expect(after.summary.totalSeconds).toBe(600);
    expect(after.exportBacklog).toEqual(['2026-08-31']);
    expect(after.pastYear.lastDay).toBe('2026-09-01');
    expect(after.weekdayHours.lastDay).toBe('2026-08-31');
  });

  it("turns the week at the user's midnight before the first day of their week", async () => {
    const user = await seedUser('America/New_York');
    // 22:00-23:00 on Saturday, August 8, in New York, the last day of a week there.
    await logTime(user, '2026-08-09T02:00:00.000Z', '2026-08-09T03:00:00.000Z');

    // 23:30 on Saturday in New York.
    const saturday = await dashboardAt(user, '2026-08-09T03:30:00.000Z', { period: 'week' });
    expect(saturday.timezone).toBe('America/New_York');
    expect(saturday.firstDayOfWeek).toBe(7);
    expect(saturday.period).toEqual({
      kind: 'week',
      firstDay: '2026-08-02',
      lastDay: '2026-08-08',
    });
    expect(saturday.summary.totalSeconds).toBe(3600);

    // 00:30 on Sunday in New York.
    const sunday = await dashboardAt(user, '2026-08-09T04:30:00.000Z', { period: 'week' });
    expect(sunday.period).toEqual({ kind: 'week', firstDay: '2026-08-09', lastDay: '2026-08-15' });
    expect(sunday.summary).toEqual(NO_TIME);
  });

  it('ends the period at midnight when its last day starts at 01:00', async () => {
    // Clocks in Cairo skip midnight on April 24, 2026, the last day of a week there.
    const user = await seedUser('Africa/Cairo');
    await logTime(user, '2026-04-24T20:30:00.000Z', '2026-04-24T20:45:00.000Z');
    await logTime(user, '2026-04-24T21:30:00.000Z', '2026-04-24T22:30:00.000Z');
    const week = await dashboardAt(user, AUGUST, { period: 'week', date: '2026-04-24' });
    expect(week.period.lastDay).toBe('2026-04-24');
    expect(week.summary).toEqual({ totalSeconds: 900, daysWithEntries: 1, averageSeconds: 900 });
  });

  it('does not count a day whose only entry is shorter than a second', async () => {
    const user = await seedUser();
    await logTime(user, '2026-08-03T08:00:00.000Z', '2026-08-03T09:00:00.000Z');
    await logTime(user, '2026-08-04T08:00:00.000Z', '2026-08-04T08:00:00.500Z');
    const { summary } = await dashboardAt(user, AUGUST);
    expect(summary).toEqual({ totalSeconds: 3600, daysWithEntries: 1, averageSeconds: 3600 });
  });

  it('rounds the average to whole seconds', async () => {
    const user = await seedUser();
    await logTime(user, '2026-08-03T08:00:00.000Z', '2026-08-03T08:00:01.000Z');
    await logTime(user, '2026-08-04T08:00:00.000Z', '2026-08-04T08:00:01.000Z');
    await logTime(user, '2026-08-05T08:00:00.000Z', '2026-08-05T08:00:03.000Z');
    const { summary } = await dashboardAt(user, AUGUST);
    expect(summary).toEqual({ totalSeconds: 5, daysWithEntries: 3, averageSeconds: 2 });
  });

  it('leaves the running entry out', async () => {
    const user = await seedUser();
    await logTime(user, '2026-08-20T08:00:00.000Z', null, await taskOf(user, 'Running'));
    const body = await dashboardAt(user, AUGUST, { period: 'year' });
    expect(body.summary).toEqual(NO_TIME);
    expect(body.groups).toEqual({ project: [], tracker: [] });
    expect(body.topTasks).toEqual([]);
    expect(body.hasEntries).toBe(true);
  });

  it('tells an empty account from an empty period', async () => {
    const user = await seedUser();
    const emptyAccount = await dashboardAt(user, AUGUST);
    expect(emptyAccount.hasEntries).toBe(false);
    expect(emptyAccount.summary).toEqual(NO_TIME);

    await logTime(user, '2026-08-03T08:00:00.000Z', '2026-08-03T09:00:00.000Z');
    const emptyPeriod = await dashboardAt(user, AUGUST, { date: '2026-07-01' });
    expect(emptyPeriod.hasEntries).toBe(true);
    expect(emptyPeriod.summary).toEqual(NO_TIME);
  });

  it('groups the time by Project and by Tracker, largest first', async () => {
    const user = await seedUser();
    const tracker = await seedTracker(user, 'Redmine');
    const site = await seedProject(user, 'Site', tracker.id);
    const shop = await seedProject(user, 'Shop', tracker.id);
    const books = await seedProject(user, 'Books');
    const house = await seedProject(user, 'House');
    const work = (projectId: string) => taskOf(user, 'Work', projectId);
    await logTime(user, '2026-08-03T08:00:00Z', '2026-08-03T09:00:00Z', await work(shop.id));
    await logTime(user, '2026-08-03T09:00:00Z', '2026-08-03T11:00:00Z', await work(site.id));
    await logTime(
      user,
      '2026-08-04T08:00:00Z',
      '2026-08-04T09:00:00Z',
      await taskOf(user, 'Other work', site.id),
    );
    await logTime(user, '2026-08-05T08:00:00Z', '2026-08-05T09:30:00Z', await work(books.id));
    await logTime(user, '2026-08-05T10:00:00Z', '2026-08-05T12:00:00Z', await work(house.id));
    // A Task without a Project and an entry without a Task.
    await logTime(user, '2026-08-06T08:00:00Z', '2026-08-06T10:00:00Z');
    await logTime(user, '2026-08-06T10:00:00Z', '2026-08-06T10:15:00Z', null);

    const { groups, summary } = await dashboardAt(user, AUGUST);
    expect(groups.project.map(withoutBuckets)).toEqual([
      { kind: 'project', id: site.id, name: 'Site', deleted: false, totalSeconds: 10_800 },
      { kind: 'noProject', totalSeconds: 8100 },
      { kind: 'project', id: house.id, name: 'House', deleted: false, totalSeconds: 7200 },
      { kind: 'project', id: books.id, name: 'Books', deleted: false, totalSeconds: 5400 },
      { kind: 'project', id: shop.id, name: 'Shop', deleted: false, totalSeconds: 3600 },
    ]);
    expect(groups.tracker.map(withoutBuckets)).toEqual([
      { kind: 'tracker', id: tracker.id, name: 'Redmine', deleted: false, totalSeconds: 14_400 },
      { kind: 'local', totalSeconds: 12_600 },
      { kind: 'noProject', totalSeconds: 8100 },
    ]);
    expect(summary.totalSeconds).toBe(35_100);
  });

  it('keeps deleted Projects and Trackers under their name', async () => {
    const user = await seedUser();
    const kept = await seedTracker(user, 'Kept');
    const gone = await seedTracker(user, 'Gone');
    const oldSite = await seedProject(user, 'Site', kept.id);
    const orphan = await seedProject(user, 'Orphan', gone.id);
    await logTime(
      user,
      '2026-08-03T08:00:00Z',
      '2026-08-03T11:00:00Z',
      await taskOf(user, 'Work', oldSite.id),
    );
    await logTime(
      user,
      '2026-08-03T12:00:00Z',
      '2026-08-03T14:00:00Z',
      await taskOf(user, 'Work', orphan.id),
    );
    await deleteProject(oldSite.id);
    await deleteTracker(gone.id);
    const newSite = await seedProject(user, 'Site', kept.id);
    await logTime(
      user,
      '2026-08-03T15:00:00Z',
      '2026-08-03T16:00:00Z',
      await taskOf(user, 'Work', newSite.id),
    );

    const { groups } = await dashboardAt(user, AUGUST);
    expect(groups.project.map(withoutBuckets)).toEqual([
      { kind: 'project', id: oldSite.id, name: 'Site', deleted: true, totalSeconds: 10_800 },
      { kind: 'project', id: orphan.id, name: 'Orphan', deleted: false, totalSeconds: 7200 },
      { kind: 'project', id: newSite.id, name: 'Site', deleted: false, totalSeconds: 3600 },
    ]);
    expect(groups.tracker.map(withoutBuckets)).toEqual([
      { kind: 'tracker', id: kept.id, name: 'Kept', deleted: false, totalSeconds: 14_400 },
      { kind: 'tracker', id: gone.id, name: 'Gone', deleted: true, totalSeconds: 7200 },
    ]);
  });

  it('splits each group per day of a week or month and per month of a year', async () => {
    const user = await seedUser('Europe/Warsaw');
    const books = await seedProject(user, 'Books');
    const work = await taskOf(user, 'Work', books.id);
    await logTime(user, '2026-08-03T08:00:00Z', '2026-08-03T09:00:00Z', work);
    await logTime(user, '2026-08-03T10:00:00Z', '2026-08-03T10:30:00Z', work);
    // Crosses local midnight, so it stays in August.
    await logTime(user, '2026-08-31T21:30:00Z', '2026-08-31T23:30:00Z', work);
    // 00:30 on September 1 in Warsaw.
    await logTime(user, '2026-08-31T22:30:00Z', '2026-08-31T22:45:00Z', work);

    const date = '2026-08-31';
    const week = await dashboardAt(user, AUGUST, { period: 'week', date });
    expect(week.buckets).toEqual([
      '2026-08-31',
      '2026-09-01',
      '2026-09-02',
      '2026-09-03',
      '2026-09-04',
      '2026-09-05',
      '2026-09-06',
    ]);
    const month = await dashboardAt(user, AUGUST, { date });
    expect(month.buckets).toHaveLength(31);
    const year = await dashboardAt(user, AUGUST, { period: 'year', date });
    expect(year.buckets).toHaveLength(12);
    expect(year.buckets.slice(0, 2)).toEqual(['2026-01-01', '2026-02-01']);
    for (const grouping of ['project', 'tracker'] as const) {
      expect(timeByBucket(week, week.groups[grouping][0])).toEqual({
        '2026-08-31': 7200,
        '2026-09-01': 900,
      });
      expect(timeByBucket(month, month.groups[grouping][0])).toEqual({
        '2026-08-03': 5400,
        '2026-08-31': 7200,
      });
      expect(timeByBucket(year, year.groups[grouping][0])).toEqual({
        '2026-08-01': 12_600,
        '2026-09-01': 900,
      });
    }
  });

  it('lists equal groups in creation order, time without a Project last', async () => {
    const user = await seedUser();
    await logTime(user, '2026-08-03T08:00:00Z', '2026-08-03T09:00:00Z');
    const first = await seedProject(user, 'Second by name');
    const second = await seedProject(user, 'First by name');
    for (const projectId of [second.id, first.id]) {
      const work = await taskOf(user, 'Work', projectId);
      await logTime(user, '2026-08-04T08:00:00Z', '2026-08-04T09:00:00Z', work);
    }
    const { groups } = await dashboardAt(user, AUGUST);
    expect(groups.project.map((group) => ('id' in group ? group.id : group.kind))).toEqual([
      first.id,
      second.id,
      'noProject',
    ]);
  });

  it('has no group for a Project whose only entry is shorter than a second', async () => {
    const user = await seedUser();
    const books = await seedProject(user, 'Books');
    const work = await taskOf(user, 'Work', books.id);
    await logTime(user, '2026-08-03T08:00:00.000Z', '2026-08-03T08:00:00.500Z', work);
    const { groups } = await dashboardAt(user, AUGUST);
    expect(groups).toEqual({ project: [], tracker: [] });
  });

  it('colors the six largest Projects by creation order, deleted ones included', async () => {
    const user = await seedUser();
    const ghost = await seedProject(user, 'Ghost');
    await deleteProject(ghost.id);
    // Hours per Project in creation order; P1 is deleted after its time.
    const hours = { P0: 1, P1: 8, P2: 2, P3: 7, P4: 3, P5: 6, P6: 5, P7: 4 };
    const ids: string[] = [];
    for (const [index, [name, hour]] of Object.entries(hours).entries()) {
      const project = await seedProject(user, name);
      ids.push(project.id);
      const day = `2026-08-${String(index + 3).padStart(2, '0')}`;
      const work = await taskOf(user, 'Work', project.id);
      await logTime(user, `${day}T00:00:00Z`, `${day}T0${hour}:00:00Z`, work);
      if (name === 'P1') await deleteProject(project.id);
    }
    await logTime(user, '2026-08-20T00:00:00Z', '2026-08-20T10:00:00Z');

    const { groups } = await dashboardAt(user, AUGUST);
    // Places 1 to 8 after the deleted Ghost. P0 and P2 are the smallest; P7 wants the slot of P1
    // and takes the next free one.
    const slots = [null, 2, null, 4, 5, 0, 1, 3];
    expect(colorSlots(groups.project)).toEqual({
      noProject: null,
      ...Object.fromEntries(ids.map((id, index) => [id, slots[index]])),
    });
  });

  it('colors Local after every Tracker, deleted ones included', async () => {
    const user = await seedUser();
    await seedTracker(user, 'First');
    const second = await seedTracker(user, 'Second');
    const gone = await seedTracker(user, 'Gone');
    await deleteTracker(gone.id);
    const site = await seedProject(user, 'Site', second.id);
    const books = await seedProject(user, 'Books');
    await logTime(
      user,
      '2026-08-03T08:00:00Z',
      '2026-08-03T10:00:00Z',
      await taskOf(user, 'Work', site.id),
    );
    await logTime(
      user,
      '2026-08-03T10:00:00Z',
      '2026-08-03T11:00:00Z',
      await taskOf(user, 'Work', books.id),
    );

    const { groups } = await dashboardAt(user, AUGUST);
    expect(colorSlots(groups.tracker)).toEqual({ [second.id]: 1, local: 3 });
  });

  it('lists one row per Task identity, merging its days and leaving untitled time out', async () => {
    const user = await seedUser();
    const tracker = await seedTracker(user, 'Redmine');
    const site = await seedProject(user, 'Site', tracker.id);
    const shop = await seedProject(user, 'Shop', tracker.id);
    const review = await taskOf(user, 'Review', site.id);
    const linked = await linkedTask(user, 'Review', site.id, tracker.id, '42');
    await logTime(user, '2026-08-03T08:00:00Z', '2026-08-03T09:00:00Z', review);
    await logTime(user, '2026-08-04T08:00:00Z', '2026-08-04T10:00:00Z', review);
    await logTime(user, '2026-08-05T08:00:00Z', '2026-08-05T08:30:00Z', linked.id);
    await logTime(
      user,
      '2026-08-05T09:00:00Z',
      '2026-08-05T09:45:00Z',
      await taskOf(user, 'Review', shop.id),
    );
    await logTime(
      user,
      '2026-08-06T08:00:00Z',
      '2026-08-06T10:30:00Z',
      await taskOf(user, 'Admin'),
    );
    // Untitled: no Task, so not listed, though it is the most time.
    await logTime(user, '2026-08-07T08:00:00Z', '2026-08-07T13:00:00Z', null);
    // Outside the period, and running.
    await logTime(user, '2026-07-31T08:00:00Z', '2026-07-31T18:00:00Z', review);
    await logTime(user, '2026-08-20T08:00:00Z', null, await taskOf(user, 'Running'));

    const { topTasks } = await dashboardAt(user, AUGUST);
    expect(topTasks.map(({ id: _id, ...task }) => task)).toEqual([
      {
        name: 'Review',
        project: { id: site.id, name: 'Site', deleted: false },
        remoteIssue: null,
        totalSeconds: 10_800,
      },
      { name: 'Admin', project: null, remoteIssue: null, totalSeconds: 9000 },
      {
        name: 'Review',
        project: { id: shop.id, name: 'Shop', deleted: false },
        remoteIssue: null,
        totalSeconds: 2700,
      },
      {
        name: 'Review',
        project: { id: site.id, name: 'Site', deleted: false },
        remoteIssue: {
          id: '42',
          title: 'Issue 42',
          url: 'https://op.example.com/work_packages/42',
        },
        totalSeconds: 1800,
      },
    ]);
    expect(new Set(topTasks.map((task) => task.id)).size).toBe(4);
  });

  it('lists the ten Tasks with the most time, equal ones in creation order', async () => {
    const user = await seedUser();
    const minutes = [5, 30, 10, 45, 20, 50, 15, 40, 25, 35, 30, 55];
    for (const [index, minute] of minutes.entries()) {
      const day = `2026-08-${String(index + 3).padStart(2, '0')}`;
      const task = await taskOf(user, `Task ${index}`);
      await logTime(
        user,
        `${day}T08:00:00Z`,
        `${day}T08:${String(minute).padStart(2, '0')}:00Z`,
        task,
      );
    }
    const { topTasks } = await dashboardAt(user, AUGUST);
    expect(topTasks.map((task) => [task.name, task.totalSeconds / 60])).toEqual([
      ['Task 11', 55],
      ['Task 5', 50],
      ['Task 3', 45],
      ['Task 7', 40],
      ['Task 9', 35],
      ['Task 1', 30],
      ['Task 10', 30],
      ['Task 8', 25],
      ['Task 4', 20],
      ['Task 6', 15],
    ]);
  });

  it('links a Remote issue only while its Tracker is active', async () => {
    const user = await seedUser();
    const tracker = await seedTracker(user, 'Gone');
    const site = await seedProject(user, 'Site', tracker.id);
    const review = await linkedTask(user, 'Review', site.id, tracker.id, '7');
    await logTime(user, '2026-08-03T08:00:00Z', '2026-08-03T09:00:00Z', review.id);
    await deleteProject(site.id);
    await deleteTracker(tracker.id);

    const { topTasks } = await dashboardAt(user, AUGUST);
    expect(topTasks).toMatchObject([
      {
        name: 'Review',
        project: { id: site.id, name: 'Site', deleted: true },
        remoteIssue: { id: '7', title: 'Issue 7', url: null },
      },
    ]);
  });

  /** A user in UTC at `AUGUST`, with a Project of an active Tracker. */
  async function backlogUser() {
    const user = await seedUser();
    const tracker = await seedTracker(user, 'Redmine');
    const site = await seedProject(user, 'Site', tracker.id);
    const daysAgo = (days: number) =>
      Temporal.PlainDate.from(AUGUST.slice(0, 10)).subtract({ days }).toString();
    /** Logs an hour from 01:00 on the day `days` before today, on `Work` in Site by default. */
    const logDay = async (days: number, taskId?: string | null) => {
      const day = daysAgo(days);
      const task = taskId === undefined ? await taskOf(user, 'Work', site.id) : taskId;
      return logTime(user, `${day}T01:00:00Z`, `${day}T02:00:00Z`, task);
    };
    return { user, tracker, site, daysAgo, logDay };
  }

  it('lists the 30 days before today in the Export backlog, oldest first', async () => {
    const { user, daysAgo, logDay } = await backlogUser();
    for (const days of [1, 12, 30, 31, 0]) await logDay(days);
    const expected = [daysAgo(30), daysAgo(12), daysAgo(1)];
    expect((await dashboardAt(user, AUGUST)).exportBacklog).toEqual(expected);
    // The period does not change it.
    const past = await dashboardAt(user, AUGUST, { period: 'week', date: '2020-06-01' });
    expect(past.exportBacklog).toEqual(expected);
  });

  it('keeps a day in the Export backlog until each of its Tasks is Sent', async () => {
    const { user, tracker, site, daysAgo, logDay } = await backlogUser();
    const day = daysAgo(5);
    const review = await linkedTask(user, 'Review', site.id, tracker.id, '42');
    const deploy = await linkedTask(user, 'Deploy', site.id, tracker.id, '43');
    const reviewEntry = await logDay(5, review.id);
    await logDay(4, review.id);
    await logDay(5, deploy.id);
    expect((await dashboardAt(user, AUGUST)).exportBacklog).toEqual([day, daysAgo(4)]);

    // Exported: Review is Sent on that day only.
    await seedExport(user, review, day, [reviewEntry.id]);
    expect((await dashboardAt(user, AUGUST)).exportBacklog).toEqual([day, daysAgo(4)]);

    // Matched to a Remote log, with no entries: Deploy is Sent too, which clears the day.
    await seedExport(user, deploy, day);
    expect((await dashboardAt(user, AUGUST)).exportBacklog).toEqual([daysAgo(4)]);
  });

  it('leaves time it cannot export out of the Export backlog', async () => {
    const { user, site, daysAgo, logDay } = await backlogUser();
    const books = await seedProject(user, 'Books');
    await logDay(6, await taskOf(user, 'Reading', books.id));
    await logDay(5, await taskOf(user, 'Admin'));
    await logDay(4, null);
    const gone = await seedTracker(user, 'Gone');
    const orphan = await seedProject(user, 'Orphan', gone.id);
    await logDay(3, await taskOf(user, 'Work', orphan.id));
    await deleteTracker(gone.id);
    // Shorter than a second.
    const day = daysAgo(2);
    await logTime(
      user,
      `${day}T12:00:00.000Z`,
      `${day}T12:00:00.500Z`,
      await taskOf(user, 'Work', site.id),
    );
    expect((await dashboardAt(user, AUGUST)).exportBacklog).toEqual([]);

    // A deleted Project's time can still be exported while its Tracker is active.
    const old = await seedProject(user, 'Old', (await seedTracker(user, 'Kept')).id);
    await logDay(1, await taskOf(user, 'Work', old.id));
    await deleteProject(old.id);
    expect((await dashboardAt(user, AUGUST)).exportBacklog).toEqual([daysAgo(1)]);
  });

  it('sums each day of the year up to and including today, whatever the period', async () => {
    const user = await seedUser('Asia/Tokyo');
    // 10:00 on August 20 in Tokyo.
    const now = '2026-08-20T01:00:00.000Z';
    const at = (date: string, time: string) => `${date}T${time}+09:00`;
    await logTime(user, at('2025-08-20', '10:00:00'), at('2025-08-20', '11:00:00'));
    await logTime(user, at('2025-08-21', '10:00:00'), at('2025-08-21', '11:00:00'));
    await logTime(user, at('2025-08-21', '12:00:00'), at('2025-08-21', '12:30:00'));
    // Across midnight: wholly on the day it started.
    await logTime(user, at('2026-08-17', '23:00:00'), at('2026-08-18', '01:00:00'));
    await logTime(user, at('2026-08-20', '00:30:00'), at('2026-08-20', '01:00:00'));
    await logTime(user, at('2026-08-20', '09:00:00'), null, await taskOf(user, 'Running'));

    const firstDay = Temporal.PlainDate.from('2025-08-21');
    for (const query of [{}, { period: 'week', date: '2020-06-01' }] as const) {
      const { pastYear } = await dashboardAt(user, now, query);
      expect(pastYear.firstDay).toBe('2025-08-21');
      expect(pastYear.lastDay).toBe('2026-08-20');
      expect(pastYear.daySeconds).toHaveLength(365);
      const days = pastYear.daySeconds.map((seconds, index) => [
        firstDay.add({ days: index }).toString(),
        seconds,
      ]);
      expect(Object.fromEntries(days.filter(([, seconds]) => seconds !== 0))).toEqual({
        '2025-08-21': 5400,
        '2026-08-17': 7200,
        '2026-08-20': 1800,
      });
    }
  });

  it('averages each weekday and local hour over the 12 weeks before today', async () => {
    const user = await seedUser('Asia/Tokyo');
    // 10:00 on Thursday, August 20, in Tokyo.
    const now = '2026-08-20T01:00:00.000Z';
    const at = (date: string, time: string) => `${date}T${time}+09:00`;
    // Wednesday, the day before.
    await logTime(user, at('2026-08-19', '09:15:00'), at('2026-08-19', '11:45:00'));
    await logTime(user, at('2026-08-12', '09:00:00'), at('2026-08-12', '10:00:00'));
    // Across midnight: cut at it, and only yesterday's side counts.
    await logTime(user, at('2026-08-19', '23:30:00'), at('2026-08-20', '00:30:00'));
    // Across the start of the window on Thursday, May 28: only its side counts.
    await logTime(user, at('2026-05-27', '23:00:00'), at('2026-05-28', '01:00:00'));
    await logTime(user, at('2026-05-22', '10:00:00'), at('2026-05-22', '11:00:00'));
    await logTime(user, at('2026-08-20', '09:00:00'), null, await taskOf(user, 'Running'));

    const wednesday = 2;
    const thursday = 3;
    for (const query of [{}, { period: 'week', date: '2020-06-01' }] as const) {
      const { weekdayHours } = await dashboardAt(user, now, query);
      expect(weekdayHours.firstDay).toBe('2026-05-28');
      expect(weekdayHours.lastDay).toBe('2026-08-19');
      expect(weekdayHours.hourSeconds).toHaveLength(7);
      expect(weekdayHours.hourSeconds.every((hours) => hours.length === 24)).toBe(true);
      const cells = weekdayHours.hourSeconds.flatMap((hours, row) =>
        hours.flatMap((seconds, hour) => (seconds === 0 ? [] : [[`${row}/${hour}`, seconds]])),
      );
      // A twelfth of each hour's time: 45 + 60 minutes at 9, 60 at 10, 45 at 11 and 30 at 23.
      expect(Object.fromEntries(cells)).toEqual({
        [`${wednesday}/9`]: 525,
        [`${wednesday}/10`]: 300,
        [`${wednesday}/11`]: 225,
        [`${wednesday}/23`]: 150,
        [`${thursday}/0`]: 300,
      });
    }
  });

  it("never counts another user's entries", async () => {
    const other = await backlogUser();
    await logTime(other.user, '2026-08-03T08:00:00.000Z', '2026-08-03T09:00:00.000Z');
    await other.logDay(1);
    const user = await seedUser();
    const body = await dashboardAt(user, AUGUST, { date: '2026-08-03' });
    expect(body.summary).toEqual(NO_TIME);
    expect(body.groups).toEqual({ project: [], tracker: [] });
    expect(body.topTasks).toEqual([]);
    expect(body.exportBacklog).toEqual([]);
    expect(body.pastYear.daySeconds.filter((seconds) => seconds !== 0)).toEqual([]);
    expect(body.weekdayHours.hourSeconds.flat().filter((seconds) => seconds !== 0)).toEqual([]);
    expect(body.hasEntries).toBe(false);
  });
});

import { expect, it, afterAll } from 'vitest';
import { drizzle } from 'drizzle-orm/postgres-js';
import { requireDocker } from '../harness/guards';
import { provisionDatabase } from '../harness/database';
import { seedUser } from '../helpers/seed';
import { createDatabaseClient } from '../../../server/db/client';
import * as schema from '../../../server/db/schema';
import { projects, tasks, timeEntries, trackers } from '../../../server/db/schema';
import { readTimerViewFeed } from '../../../server/utils/timer-view-feed';
import type { TimerViewFeedQuery } from '../../../shared/types/time-entry';

const describeFeed = requireDocker();

describeFeed('readTimerViewFeed', async () => {
  const dbUrl = await provisionDatabase();
  const { db, sql } = createDatabaseClient(dbUrl);

  afterAll(async () => {
    await sql.end({ timeout: 5 });
  });

  type User = { id: string; timezone: string };

  async function newUser(timezone = 'UTC'): Promise<User> {
    return seedUser(dbUrl, { timezone });
  }

  /** A stopped 30-minute entry starting at `startedAt`, in a new Task named `name`. */
  async function track(user: User, startedAt: string, name: string) {
    const [task] = await db
      .insert(tasks)
      .values({ userId: user.id, name })
      .returning({ id: tasks.id });
    const start = new Date(startedAt);
    await db.insert(timeEntries).values({
      userId: user.id,
      taskId: task!.id,
      startedAt: start,
      stoppedAt: new Date(start.getTime() + 30 * 60 * 1000),
    });
  }

  /** One entry at 10:00 UTC on each listed calendar day, in a Task named after the day. */
  async function trackDays(user: User, days: string[]) {
    for (const day of days) {
      await track(user, `${day}T10:00:00Z`, day);
    }
  }

  function read(user: User, query: TimerViewFeedQuery = {}) {
    return readTimerViewFeed(db, user, query);
  }

  /** Calendar days counting back from `newest`, one per `stepDays`. */
  function daysBack(newest: string, count: number, stepDays = 1): string[] {
    const start = new Date(`${newest}T00:00:00Z`).getTime();
    return Array.from({ length: count }, (_, index) =>
      new Date(start - index * stepDays * 86_400_000).toISOString().slice(0, 10),
    );
  }

  it('returns an empty page for a user who never tracked', async () => {
    expect(await read(await newUser())).toEqual({ entries: [], hasMore: false, nextBefore: null });
  });

  it('pages by seven activity days, newest first, counting a busy day once', async () => {
    const user = await newUser();
    const days = daysBack('2024-06-10', 10);
    await trackDays(user, days);
    await track(user, '2024-06-10T15:00:00Z', 'Afternoon');

    const first = await read(user);
    expect(first.entries.map((entry) => entry.taskName)).toEqual([
      'Afternoon',
      ...days.slice(0, 7),
    ]);
    expect(first.hasMore).toBe(true);
    expect(first.nextBefore).toBe('2024-06-04T00:00:00Z');

    const second = await read(user, { before: first.nextBefore! });
    expect(second).toMatchObject({ hasMore: false, nextBefore: null });
    expect(second.entries.map((entry) => entry.taskName)).toEqual(days.slice(7));
  });

  it('starts from the newest entry, however old, and skips empty days', async () => {
    const user = await newUser();
    await trackDays(user, ['2023-02-01', '2023-01-20', '2023-01-10']);

    const page = await read(user);
    expect(page.entries.map((entry) => entry.taskName)).toEqual([
      '2023-02-01',
      '2023-01-20',
      '2023-01-10',
    ]);
    expect(page).toMatchObject({ hasMore: false, nextBefore: null });
  });

  it('pages past calendar gaps until history ends', async () => {
    const user = await newUser();
    const days = daysBack('2024-12-01', 16, 10);
    await trackDays(user, days);

    const first = await read(user);
    const second = await read(user, { before: first.nextBefore! });
    expect(second.entries.map((entry) => entry.taskName)).toEqual(days.slice(7, 14));
    expect(second.hasMore).toBe(true);

    const third = await read(user, { before: second.nextBefore! });
    expect(third.entries.map((entry) => entry.taskName)).toEqual(days.slice(14));
    expect(third).toMatchObject({ hasMore: false, nextBefore: null });

    expect(await read(user, { before: '2020-01-01T00:00:00Z' })).toEqual({
      entries: [],
      hasMore: false,
      nextBefore: null,
    });
  });

  it("splits days at the user's local midnight, across a DST change", async () => {
    // Warsaw: CET (+01:00) until 2024-03-31 02:00, CEST (+02:00) after.
    const user = await newUser('Europe/Warsaw');
    // Both on 2024-03-31 in UTC, but on two local days; Apr 1 starts at +02:00.
    await track(user, '2024-03-31T21:30:00Z', 'Mar 31 late'); // 23:30 local
    await track(user, '2024-03-31T22:30:00Z', 'Apr 1 early'); // 00:30 local
    const laterDays = daysBack('2024-04-07', 6);
    await trackDays(user, laterDays);

    const first = await read(user);
    expect(first.entries.map((entry) => entry.taskName)).toEqual([...laterDays, 'Apr 1 early']);
    expect(first.nextBefore).toBe('2024-03-31T22:00:00Z');

    const second = await read(user, { before: first.nextBefore! });
    expect(second.entries.map((entry) => entry.taskName)).toEqual(['Mar 31 late']);
    expect(second).toMatchObject({ hasMore: false, nextBefore: null });
  });

  it('starts a day without a local midnight at its first local instant', async () => {
    // Santiago: clocks jump from 00:00 (-04:00) to 01:00 (-03:00) on 2026-09-06.
    const user = await newUser('America/Santiago');
    await track(user, '2026-09-05T12:00:00Z', 'Sep 5');
    await track(user, '2026-09-06T04:30:00Z', 'Sep 6 early'); // 01:30 local
    const laterDays = daysBack('2026-09-12', 6);
    await trackDays(user, laterDays);

    const first = await read(user);
    expect(first.entries.map((entry) => entry.taskName)).toEqual([...laterDays, 'Sep 6 early']);
    expect(first.nextBefore).toBe('2026-09-06T04:00:00Z');

    const second = await read(user, { before: first.nextBefore! });
    expect(second.entries.map((entry) => entry.taskName)).toEqual(['Sep 5']);
  });

  it('starts a day whose midnight happens twice at the first one', async () => {
    // Azores: clocks fall back from 01:00 (+00:00) to 00:00 (-01:00) on 2026-10-25.
    const user = await newUser('Atlantic/Azores');
    await track(user, '2026-10-24T12:00:00Z', 'Oct 24');
    await track(user, '2026-10-25T00:15:00Z', 'Oct 25 first midnight'); // 00:15 +00:00
    await track(user, '2026-10-25T01:15:00Z', 'Oct 25 second midnight'); // 00:15 -01:00
    const laterDays = daysBack('2026-10-31', 6);
    await trackDays(user, laterDays);

    const first = await read(user);
    expect(first.entries.map((entry) => entry.taskName)).toEqual([
      ...laterDays,
      'Oct 25 second midnight',
      'Oct 25 first midnight',
    ]);
    expect(first.nextBefore).toBe('2026-10-25T00:00:00Z');

    const second = await read(user, { before: first.nextBefore! });
    expect(second.entries.map((entry) => entry.taskName)).toEqual(['Oct 24']);
  });

  it('refreshes a loaded window from its oldest day, with no upper bound', async () => {
    const user = await newUser();
    const days = daysBack('2024-06-12', 12);
    await trackDays(user, days);

    const page = await read(user, { from: '2024-06-03T00:00:00Z' });
    expect(page.entries.map((entry) => entry.taskName)).toEqual(days.slice(0, 10));
    expect(page).toMatchObject({ hasMore: true, nextBefore: '2024-06-03T00:00:00Z' });
  });

  it("refreshes an empty window to from's local day start while older history exists", async () => {
    const user = await newUser('Europe/Warsaw');
    await trackDays(user, ['2024-06-01']);

    expect(await read(user, { from: '2024-06-05T12:00:00+02:00' })).toEqual({
      entries: [],
      hasMore: true,
      nextBefore: '2024-06-04T22:00:00Z',
    });
  });

  it('maps entries with their Task, Project and Remote issue', async () => {
    const user = await newUser();
    const [tracker] = await db
      .insert(trackers)
      .values({
        userId: user.id,
        name: 'OP',
        systemType: 'openproject',
        baseUrl: 'https://op.example.com',
        directBrowserAccess: true,
        roundingRule: 'none',
      })
      .returning({ id: trackers.id });
    const [project] = await db
      .insert(projects)
      .values({ userId: user.id, trackerId: tracker!.id, name: 'Client' })
      .returning({ id: projects.id });
    const linkedAt = new Date('2024-06-01T08:00:00Z');
    const [task] = await db
      .insert(tasks)
      .values({
        userId: user.id,
        projectId: project!.id,
        name: 'Linked',
        trackerId: tracker!.id,
        remoteIssueId: '42',
        remoteIssueCachedTitle: 'Issue 42',
        remoteIssueCreatedAt: linkedAt,
        remoteIssueUpdatedAt: linkedAt,
      })
      .returning({ id: tasks.id });
    const [linked] = await db
      .insert(timeEntries)
      .values({
        userId: user.id,
        taskId: task!.id,
        startedAt: new Date('2024-06-01T09:00:00Z'),
        stoppedAt: new Date('2024-06-01T09:30:00Z'),
      })
      .returning({ id: timeEntries.id });
    const [running] = await db
      .insert(timeEntries)
      .values({ userId: user.id, startedAt: new Date('2024-06-01T10:00:00Z') })
      .returning({ id: timeEntries.id });

    const page = await read(user);
    expect(page.entries).toEqual([
      {
        id: running!.id,
        taskId: null,
        taskName: null,
        projectId: null,
        projectName: null,
        startedAt: '2024-06-01T10:00:00.000Z',
        stoppedAt: null,
        remoteIssueRef: undefined,
      },
      {
        id: linked!.id,
        taskId: task!.id,
        taskName: 'Linked',
        projectId: project!.id,
        projectName: 'Client',
        startedAt: '2024-06-01T09:00:00.000Z',
        stoppedAt: '2024-06-01T09:30:00.000Z',
        remoteIssueRef: expect.objectContaining({
          taskId: task!.id,
          remoteIssueId: '42',
          cachedTitle: 'Issue 42',
          url: 'https://op.example.com/work_packages/42',
        }),
      },
    ]);
  });

  it("neither returns nor counts another user's entries", async () => {
    const owner = await newUser();
    const other = await newUser();
    await trackDays(owner, ['2024-06-01']);
    await trackDays(other, daysBack('2024-06-10', 8));

    expect(await read(owner)).toMatchObject({
      entries: [expect.objectContaining({ taskName: '2024-06-01' })],
      hasMore: false,
      nextBefore: null,
    });
  });

  it('reads a page in one query, whatever the number of days', async () => {
    const user = await newUser();
    await trackDays(user, daysBack('2024-06-10', 12, 3));
    let queries = 0;
    const countingDb = drizzle(sql, {
      schema,
      logger: {
        logQuery() {
          queries++;
        },
      },
    });

    const first = await readTimerViewFeed(countingDb, user, {});
    await readTimerViewFeed(countingDb, user, { before: first.nextBefore! });
    await readTimerViewFeed(countingDb, user, { from: '2024-05-01T00:00:00Z' });
    expect(queries).toBe(3);
  });
});

import { and, desc, eq, exists, gte, lt, min, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { Temporal } from 'temporal-polyfill';
import {
  TIMER_VIEW_FEED_PAGE_ACTIVITY_DAYS,
  type TimerViewFeedDto,
  type TimerViewFeedQuery,
} from '../../shared/types/time-entry';
import type { Db } from '../db/index';
import { projects, tasks, timeEntries, trackers } from '../db/schema';
import { taskRowToRemoteIssueRefDto } from './remote-issue-refs';

export function localDayKey(iso: string, timeZone: string): string {
  return Temporal.Instant.from(iso).toZonedDateTimeISO(timeZone).toPlainDate().toString();
}

export function localDayStartInstant(dayKey: string, timeZone: string): string {
  return Temporal.PlainDate.from(dayKey).toZonedDateTime(timeZone).toInstant().toString();
}

/**
 * Reads one page of the Timer view feed in a single query. Without a cursor the page holds
 * the newest seven local days that have entries; `before` pages to older days, `from`
 * reloads everything started at or after it. Day boundaries follow `user.timezone`.
 */
export async function readTimerViewFeed(
  db: Db,
  user: { id: string; timezone: string },
  query: TimerViewFeedQuery,
): Promise<TimerViewFeedDto> {
  const ownEntry = eq(timeEntries.userId, user.id);
  const dayStart = (instant: SQL | typeof timeEntries.startedAt) =>
    sql`date_trunc('day', ${instant}, ${user.timezone})`;

  // One row: where the page starts (`lower`) and the start of its oldest local day.
  const page = db.$with('page').as(
    query.from
      ? db
          .select({
            lower: sql`${query.from}::timestamptz`.as('lower'),
            oldestDayStart: sql`coalesce(
              ${dayStart(min(timeEntries.startedAt))},
              ${dayStart(sql`${query.from}::timestamptz`)}
            )`.as('oldest_day_start'),
          })
          .from(timeEntries)
          .where(and(ownEntry, gte(timeEntries.startedAt, new Date(query.from))))
      : pageBounds(db, ownEntry, dayStart, query.before),
  );
  const older = alias(timeEntries, 'older');

  const rows = await db
    .with(page)
    .select({
      oldestDayStart: sql<Date | null>`${page.oldestDayStart}`.mapWith(timeEntries.startedAt),
      hasMore: exists(
        db
          .select({ one: sql`1` })
          .from(older)
          .where(and(eq(older.userId, user.id), lt(older.startedAt, page.oldestDayStart))),
      ).mapWith(Boolean),
      id: timeEntries.id,
      startedAt: timeEntries.startedAt,
      stoppedAt: timeEntries.stoppedAt,
      task: {
        id: tasks.id,
        userId: tasks.userId,
        name: tasks.name,
        projectId: tasks.projectId,
        trackerId: tasks.trackerId,
        remoteIssueId: tasks.remoteIssueId,
        remoteIssueCachedTitle: tasks.remoteIssueCachedTitle,
        remoteIssueCachedProjectTitle: tasks.remoteIssueCachedProjectTitle,
        remoteIssueCreatedAt: tasks.remoteIssueCreatedAt,
        remoteIssueUpdatedAt: tasks.remoteIssueUpdatedAt,
      },
      projectName: projects.name,
      tracker: {
        baseUrl: trackers.baseUrl,
        systemType: trackers.systemType,
        deletedAt: trackers.deletedAt,
      },
    })
    .from(page)
    .leftJoin(
      timeEntries,
      and(
        ownEntry,
        gte(timeEntries.startedAt, page.lower),
        query.before ? lt(timeEntries.startedAt, new Date(query.before)) : undefined,
      ),
    )
    .leftJoin(tasks, and(eq(tasks.id, timeEntries.taskId), eq(tasks.userId, user.id)))
    .leftJoin(projects, eq(projects.id, tasks.projectId))
    .leftJoin(trackers, eq(trackers.id, tasks.trackerId))
    .orderBy(desc(timeEntries.startedAt));

  const [first] = rows;
  const hasMore = first?.hasMore === true;
  const entries = rows.flatMap(({ id, startedAt, stoppedAt, task, projectName, tracker }) =>
    id && startedAt
      ? [
          {
            id,
            taskId: task?.id ?? null,
            taskName: task?.name ?? null,
            projectId: task?.projectId ?? null,
            projectName,
            startedAt: startedAt.toISOString(),
            stoppedAt: stoppedAt ? stoppedAt.toISOString() : null,
            remoteIssueRef: task
              ? (taskRowToRemoteIssueRefDto(task, tracker) ?? undefined)
              : undefined,
          },
        ]
      : [],
  );

  return {
    entries,
    hasMore,
    nextBefore:
      hasMore && first?.oldestDayStart
        ? Temporal.Instant.fromEpochMilliseconds(first.oldestDayStart.getTime()).toString()
        : null,
  };
}

/**
 * One row for a cursor page: the start of the seventh-newest local day with entries before
 * `before` (or overall), which is both where the page starts and its oldest day.
 */
function pageBounds(
  db: Db,
  ownEntry: SQL,
  dayStart: (instant: typeof timeEntries.startedAt) => SQL,
  before: string | undefined,
) {
  const pageDays = db
    .selectDistinct({ day: dayStart(timeEntries.startedAt).as('day') })
    .from(timeEntries)
    .where(and(ownEntry, before ? lt(timeEntries.startedAt, new Date(before)) : undefined))
    .orderBy(sql`day desc`)
    .limit(TIMER_VIEW_FEED_PAGE_ACTIVITY_DAYS)
    .as('page_days');

  return db
    .select({
      lower: sql`min(${pageDays.day})`.as('lower'),
      oldestDayStart: sql`min(${pageDays.day})`.as('oldest_day_start'),
    })
    .from(pageDays);
}

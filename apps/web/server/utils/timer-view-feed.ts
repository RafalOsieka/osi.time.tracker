import { and, desc, eq, exists, gte, lt, min, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { Temporal } from 'temporal-polyfill';
import { TIMER_VIEW_FEED_PAGE_ACTIVITY_DAYS } from '../../shared/types/time-entry';
import type { TimerViewFeedDto, TimerViewFeedQuery } from '../../shared/types/time-entry';
import type { Db } from '../db/index';
import { projects, tasks, timeEntries, trackers } from '../db/schema';
import { timeEntryRowToDto, timeEntryTaskColumns } from './time-entries';
import type { TimezonedUser } from '../types/timezoned-user';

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
  user: TimezonedUser,
  query: TimerViewFeedQuery,
): Promise<TimerViewFeedDto> {
  const ownEntry = eq(timeEntries.userId, user.id);
  // A local day starts right after the previous day's last instant. Postgres resolves an ambiguous
  // local midnight to the later instant, so cutting there would disagree with the server day
  // boundary (`computeDayBoundary`, ADR-0006) on days whose midnight happens twice.
  const dayStart = (instant: SQL | typeof timeEntries.startedAt) =>
    sql`(date_trunc('day', ${instant} at time zone ${user.timezone}) - interval '1 microsecond')
      at time zone ${user.timezone} + interval '1 microsecond'`;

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
      ...timeEntryTaskColumns,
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
  const entries = rows.flatMap(({ id, startedAt, ...row }) =>
    id && startedAt ? [timeEntryRowToDto({ ...row, id, startedAt })] : [],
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

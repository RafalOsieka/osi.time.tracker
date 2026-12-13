import { asc, eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { DashboardDto, DashboardQuery } from '../../shared/types/dashboard';
import type { Db } from '../db/index';
import { projects, tasks, timeEntries, trackers } from '../db/schema';
import { loadExportBacklog } from './dashboard-export-backlog';
import { aggregateProjectDays, groupProjectDays } from './dashboard-groups';
import { loadPastYear } from './dashboard-past-year';
import { firstDayOfWeekOf, periodBuckets, resolveDashboardPeriod } from './dashboard-period';
import { completedEntriesStartedOn, withIsoInstants } from './dashboard-rows';
import { topTasks } from './dashboard-tasks';
import { loadWeekdayHours } from './dashboard-weekday-hours';
import type { TimezonedUser } from '../types/timezoned-user';

/** The Tracker a Task's Remote issue lives in, beside the one of the Task's Project. */
const issueTrackers = alias(trackers, 'issueTrackers');

/**
 * Reads the user's Dashboard for the asked period (by default the month of `now` in the user's
 * timezone): the summary, the time grouped by Project and by Tracker, the top Tasks, and the
 * Export backlog, past year and weekday hours, which follow `now` whatever the period. Only
 * completed Time entries count, each on the local day it started.
 */
export async function readDashboard(
  db: Db,
  user: TimezonedUser,
  query: DashboardQuery,
  now: Date,
): Promise<DashboardDto> {
  const { today, period } = resolveDashboardPeriod(query, now, user.timezone);
  const buckets = periodBuckets(period);

  const [entryRows, anyEntryRows, projectRows, trackerRows, exportBacklog, pastYear, weekdayHours] =
    await Promise.all([
      db
        .select({
          startedAt: timeEntries.startedAt,
          stoppedAt: timeEntries.stoppedAt,
          task: {
            id: tasks.id,
            name: tasks.name,
            remoteIssueId: tasks.remoteIssueId,
            remoteIssueCachedTitle: tasks.remoteIssueCachedTitle,
          },
          project: { id: projects.id, name: projects.name, deletedAt: projects.deletedAt },
          tracker: { id: trackers.id, name: trackers.name, deletedAt: trackers.deletedAt },
          issueTracker: {
            baseUrl: issueTrackers.baseUrl,
            systemType: issueTrackers.systemType,
            deletedAt: issueTrackers.deletedAt,
          },
        })
        .from(timeEntries)
        .leftJoin(tasks, eq(tasks.id, timeEntries.taskId))
        .leftJoin(projects, eq(projects.id, tasks.projectId))
        .leftJoin(trackers, eq(trackers.id, projects.trackerId))
        .leftJoin(issueTrackers, eq(issueTrackers.id, tasks.trackerId))
        .where(completedEntriesStartedOn(user.id, period, user.timezone)),
      db
        .select({ id: timeEntries.id })
        .from(timeEntries)
        .where(eq(timeEntries.userId, user.id))
        .limit(1),
      // Every Project and Tracker, deleted ones included: their creation order picks the colors.
      // Ids are time-ordered.
      db
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.userId, user.id))
        .orderBy(asc(projects.id)),
      db
        .select({ id: trackers.id })
        .from(trackers)
        .where(eq(trackers.userId, user.id))
        .orderBy(asc(trackers.id)),
      loadExportBacklog(db, user.id, user.timezone, today),
      loadPastYear(db, user.id, user.timezone, today),
      loadWeekdayHours(db, user.id, user.timezone, today),
    ]);

  const entries = entryRows.map(withIsoInstants);
  const projectDays = aggregateProjectDays(entries, user.timezone);
  const days = projectDays.flatMap((project) => project.days);
  const totalSeconds = days.reduce((sum, day) => sum + day.localSeconds, 0);
  const daysWithEntries = new Set(days.map((day) => day.date)).size;

  return {
    period,
    today,
    timezone: user.timezone,
    firstDayOfWeek: firstDayOfWeekOf(user.timezone),
    hasEntries: anyEntryRows.length > 0,
    summary: {
      totalSeconds,
      daysWithEntries,
      averageSeconds: daysWithEntries === 0 ? 0 : Math.round(totalSeconds / daysWithEntries),
    },
    buckets,
    groups: {
      project: groupProjectDays(
        projectDays,
        'project',
        period,
        buckets,
        projectRows.map((row) => row.id),
      ),
      tracker: groupProjectDays(
        projectDays,
        'tracker',
        period,
        buckets,
        trackerRows.map((row) => row.id),
      ),
    },
    topTasks: topTasks(entries),
    exportBacklog,
    pastYear,
    weekdayHours,
  };
}

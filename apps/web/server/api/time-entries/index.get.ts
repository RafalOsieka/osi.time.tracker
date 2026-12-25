import { and, desc, eq, lt, or, isNull, gte } from 'drizzle-orm';
import { defineEventHandler } from 'nuxt/server';
import { listTimeEntriesQuerySchema } from '../../../shared/types/time-entry';
import type { TimeEntryDto } from '../../../shared/types/time-entry';
import { getDb } from '../../db/index';
import { timeEntries, tasks, projects, trackers } from '../../db/schema';
import { timeEntryRowToDto, timeEntryTaskColumns } from '../../utils/time-entries';
import { getZodQuery } from '../../utils/zod-input';

export default defineEventHandler(async (event): Promise<Array<TimeEntryDto>> => {
  const db = getDb();
  const { user } = await requireAuth(event);
  const parsedQuery = await getZodQuery(event, listTimeEntriesQuerySchema);

  const from = new Date(parsedQuery.from);
  const to = new Date(parsedQuery.to);

  const rows = await db
    .select({
      id: timeEntries.id,
      startedAt: timeEntries.startedAt,
      stoppedAt: timeEntries.stoppedAt,
      ...timeEntryTaskColumns,
    })
    .from(timeEntries)
    .leftJoin(tasks, and(eq(tasks.id, timeEntries.taskId), eq(tasks.userId, user.id)))
    .leftJoin(projects, eq(projects.id, tasks.projectId))
    .leftJoin(trackers, eq(trackers.id, tasks.trackerId))
    .where(
      and(
        eq(timeEntries.userId, user.id),
        lt(timeEntries.startedAt, to),
        or(isNull(timeEntries.stoppedAt), gte(timeEntries.stoppedAt, from)),
      ),
    )
    .orderBy(desc(timeEntries.startedAt));

  return rows.map(timeEntryRowToDto);
});

import { and, eq, inArray } from 'drizzle-orm';
import { createError, defineEventHandler } from 'nuxt/server';
import { reassignTimeEntriesSchema } from '../../../shared/types/time-entry';
import type { TimeEntryDto } from '../../../shared/types/time-entry';
import { getDb } from '../../db/index';
import { timeEntries } from '../../db/schema';
import { assignTask } from '../../utils/task-assignment';
import { toTimeEntryDto } from '../../utils/time-entries';
import { readZodBody } from '../../utils/zod-input';
import type { ApiMessage } from '../../types/api-message';

export default defineEventHandler(async (event): Promise<Array<TimeEntryDto>> => {
  const db = getDb();
  const { user } = await requireAuth(event);
  const { ids, name, ...target } = await readZodBody(event, reassignTimeEntriesSchema);

  const updatedRows = await db.transaction(async (tx) => {
    const taskId = await assignTask(tx, user.id, { entryIds: ids }, { ...target, title: name });
    // Reassignment always lands on a Task: entries without one need a name.
    if (!taskId) {
      throw createError({
        status: 422,
        data: { messageKey: 'error.timeEntryTitleInvalid' } satisfies ApiMessage,
      });
    }

    return tx
      .select()
      .from(timeEntries)
      .where(and(inArray(timeEntries.id, ids), eq(timeEntries.userId, user.id)));
  });

  return Promise.all(updatedRows.map((row) => toTimeEntryDto(row)));
});
